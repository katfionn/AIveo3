"""OpenAI provider adapter supporting Official API, Azure OpenAI, and OpenAI-Compatible relays."""

import base64
import re
import time
from typing import Any, Callable, Dict, Optional

import requests

import provider_registry
from adapters.base import (
    BaseProviderAdapter,
    GenerationRequest,
    GenerationResult,
    download_binary,
    read_file_as_data_uri,
)

ASPECT_TO_OPENAI_SIZE = {
    "auto": "auto",
    "match_input": "auto",
    "1:1": "1024x1024",
    "16:9": "1536x1024",
    "21:9": "1536x1024",
    "3:2": "1536x1024",
    "4:3": "1536x1024",
    "9:16": "1024x1536",
    "2:3": "1024x1536",
    "3:4": "1024x1536",
    "4:5": "1024x1536",
}

ASPECT_TO_GPT_IMAGE_CUSTOM_SIZE = {
    "auto": "auto",
    "match_input": "auto",
    "1:1": "1024x1024",
    "16:9": "1536x864",
    "9:16": "864x1536",
    "4:3": "1344x1008",
    "3:4": "1008x1344",
    "3:2": "1536x1024",
    "2:3": "1024x1536",
    "4:5": "1024x1280",
    "21:9": "1792x768",
}


class OpenAIProviderAdapter(BaseProviderAdapter):
    def _build_headers(self, json_content: bool = True) -> Dict[str, str]:
        headers: Dict[str, str] = {}
        if json_content:
            headers["Content-Type"] = "application/json"
        auth_type = self.variant.get("auth_type")
        api_key = (self.credentials.get("api_key") or "").strip()
        if auth_type == "azure_api_key":
            headers["api-key"] = api_key
        else:
            headers["Authorization"] = f"Bearer {api_key}"
            if self.credentials.get("organization_id"):
                headers["OpenAI-Organization"] = self.credentials["organization_id"].strip()
            if self.credentials.get("project_id"):
                headers["OpenAI-Project"] = self.credentials["project_id"].strip()
        return headers

    def test_connection(self) -> Dict[str, Any]:
        headers = self._build_headers(json_content=False)
        url = provider_registry.resolve_endpoint(self.variant, self.credentials, "models_list")
        t0 = time.time()
        resp = requests.get(url, headers=headers, proxies=self.proxies, timeout=20)
        latency_ms = int((time.time() - t0) * 1000)
        if resp.status_code < 400:
            return {"ok": True, "http_status": resp.status_code, "latency_ms": latency_ms, "message": "OpenAI 接口连通正常"}
        return {
            "ok": False,
            "http_status": resp.status_code,
            "latency_ms": latency_ms,
            "message": f"HTTP {resp.status_code}: {resp.text[:240]}",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        protocol = model_meta.get("protocol", "openai_image")
        video_modes = ("text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend", "tvc")
        image_modes = ("text2image", "ref2image", "image_edit", "ecommerce")
        base_url_low = provider_registry.resolve_base_url(self.variant, self.credentials).lower()
        use_chat_image = protocol in ("openai_chat_image", "openai_multimodal") or "openrouter.ai" in base_url_low

        # Mode-first routing so multimodal models work in every capability they expose
        if req.mode == "text_chat":
            return self._run_chat(req, progress_cb)
        if req.mode in video_modes:
            return self._run_videos(req, poll_interval, timeout_sec, progress_cb)
        if req.mode in image_modes:
            if use_chat_image:
                return self._run_chat_image(req, progress_cb)
            return self._run_images(req, progress_cb)

        # Fallback when req.mode is unspecified
        if protocol == "openai_chat":
            return self._run_chat(req, progress_cb)
        if protocol in ("openai_videos", "openai_video"):
            return self._run_videos(req, poll_interval, timeout_sec, progress_cb)
        if protocol in ("openai_chat_image", "openai_multimodal"):
            return self._run_chat_image(req, progress_cb)
        if protocol in ("openai_images", "openai_image"):
            return self._run_images(req, progress_cb)
        raise ValueError(f"Unsupported OpenAI protocol: {protocol}")

    def _run_images(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        low_mid = (req.model_id or "").lower()
        if any(k in low_mid for k in ("gpt-image-2", "sunburst", "flare")):
            size = ASPECT_TO_GPT_IMAGE_CUSTOM_SIZE.get(req.aspect_ratio or "auto", "auto")
        elif req.model_id == "dall-e-3":
            size = {"16:9": "1792x1024", "9:16": "1024x1792"}.get(req.aspect_ratio, "1024x1024")
        elif req.mode == "image_edit" and req.aspect_ratio in ("", "auto", "match_input"):
            size = "auto"
        else:
            size = ASPECT_TO_OPENAI_SIZE.get(req.aspect_ratio, "1024x1024")

        t0 = time.time()
        if req.reference_images and req.mode in ("image_edit", "ref2image", "ecommerce"):
            url = provider_registry.resolve_endpoint(self.variant, self.credentials, "image_edit")
            headers = self._build_headers(json_content=False)
            if progress_cb:
                progress_cb(30, "正在调用 OpenAI Images Edit 编辑/合成图像")
            files = []
            opened = []
            try:
                for idx, path in enumerate(req.reference_images[:4]):
                    f = open(path, "rb")
                    opened.append(f)
                    field_name = "image[]" if len(req.reference_images) > 1 else "image"
                    files.append((field_name, (f"ref_{idx}.png", f, "image/png")))
                if req.mask_image_path:
                    mf = open(req.mask_image_path, "rb")
                    opened.append(mf)
                    files.append(("mask", ("mask.png", mf, "image/png")))
                form_data = {
                    "model": req.model_id,
                    "prompt": req.prompt,
                    "size": size,
                    "n": "1",
                }
                resp = requests.post(url, headers=headers, data=form_data, files=files, proxies=self.proxies, timeout=180)
            finally:
                for f in opened:
                    f.close()
        else:
            url = provider_registry.resolve_endpoint(self.variant, self.credentials, "image_generate")
            headers = self._build_headers(json_content=True)
            if progress_cb:
                progress_cb(30, "正在调用 OpenAI Images API 生成图像")
            payload: Dict[str, Any] = {
                "model": req.model_id,
                "prompt": req.prompt,
                "size": size,
                "n": 1,
            }
            if req.model_id.startswith("dall-e"):
                payload["response_format"] = "b64_json"
            resp = requests.post(url, headers=headers, json=payload, proxies=self.proxies, timeout=180)

        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"OpenAI Image 请求失败 ({resp.status_code}): {resp.text[:500]}")

        body = resp.json()
        items = body.get("data") or []
        if not items:
            raise RuntimeError(f"OpenAI Image 返回为空: {str(body)[:300]}")
        first = items[0]
        if first.get("b64_json"):
            content_bytes = base64.b64decode(first["b64_json"])
            mime_type = "image/png"
        elif first.get("url"):
            content_bytes, mime_type = download_binary(first["url"], proxies=self.proxies)
        else:
            raise RuntimeError("OpenAI Image 返回既无 b64_json 也无 url")

        usage = body.get("usage") or {}
        return GenerationResult(
            media_type="image",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            prompt_tokens=usage.get("input_tokens", 0),
            completion_tokens=usage.get("output_tokens", 0),
            total_tokens=usage.get("total_tokens", 0),
            response_summary=f"OpenAI Image ({req.model_id}) generated {len(content_bytes)} bytes",
        )


    def _decode_image_url_or_data(self, url_str: str) -> tuple[bytes, str]:
        s = str(url_str or "").strip()
        if s.startswith("data:"):
            header, _, b64_part = s.partition(",")
            mime_type = "image/png"
            if ";" in header:
                mime_type = header[5:].split(";", 1)[0] or "image/png"
            return base64.b64decode(b64_part), mime_type
        return download_binary(s, proxies=self.proxies)

    def _run_chat_image(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        """Generate or edit images via OpenAI-compatible /chat/completions with modalities=['image','text'] (OpenRouter / Gemini-Omni)."""
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        if self.variant.get("auth_type") == "azure_api_key":
            api_ver = (self.credentials.get("api_version") or "2025-04-01-preview").strip()
            url = f"{base_url}/chat/completions?api-version={api_ver}"
        else:
            url = f"{base_url}/chat/completions"
        headers = self._build_headers(json_content=True)
        if progress_cb:
            progress_cb(30, "正在通过多模态对话接口生成/编辑图像")

        prompt_text = req.prompt
        if req.mask_image_path:
            prompt_text = (
                "Apply the requested edit ONLY inside the white/highlighted region of the provided mask image, "
                "keeping all unmasked areas unchanged. Edit instruction: " + req.prompt
            )
        content_parts: Any = [{"type": "text", "text": prompt_text}]
        for img_path in req.reference_images[:6]:
            try:
                content_parts.append({"type": "image_url", "image_url": {"url": read_file_as_data_uri(img_path)}})
            except Exception:
                pass
        if req.mask_image_path:
            try:
                content_parts.append({"type": "image_url", "image_url": {"url": read_file_as_data_uri(req.mask_image_path)}})
            except Exception:
                pass
        if len(content_parts) == 1:
            content_parts = prompt_text

        payload: Dict[str, Any] = {
            "model": req.model_id,
            "messages": [{"role": "user", "content": content_parts}],
            "modalities": ["image", "text"],
        }
        if req.aspect_ratio:
            payload["image_config"] = {"aspect_ratio": req.aspect_ratio}

        t0 = time.time()
        resp = requests.post(url, headers=headers, json=payload, proxies=self.proxies, timeout=180)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"OpenRouter/Chat Image 请求失败 ({resp.status_code}): {resp.text[:500]}")

        body = resp.json()
        usage = body.get("usage") or {}
        choices = body.get("choices") or []
        if not choices:
            raise RuntimeError(f"多模态图像接口返回为空: {str(body)[:300]}")
        msg = choices[0].get("message") or {}

        image_url: Optional[str] = None
        # 1. OpenRouter standard: choices[0].message.images
        for img_item in msg.get("images") or []:
            if isinstance(img_item, dict):
                iu = (img_item.get("image_url") or {}).get("url") if isinstance(img_item.get("image_url"), dict) else img_item.get("url")
                if iu:
                    image_url = str(iu)
                    break
            elif isinstance(img_item, str) and img_item.strip():
                image_url = img_item.strip()
                break

        # 2. Multimodal content list parts
        content = msg.get("content")
        if not image_url and isinstance(content, list):
            for part in content:
                if not isinstance(part, dict):
                    continue
                if part.get("type") == "image_url":
                    iu = (part.get("image_url") or {}).get("url") if isinstance(part.get("image_url"), dict) else part.get("image_url")
                    if iu:
                        image_url = str(iu)
                        break
                inline = part.get("inline_data") or part.get("inlineData")
                if isinstance(inline, dict) and inline.get("data"):
                    mime = inline.get("mime_type") or inline.get("mimeType") or "image/png"
                    image_url = f"data:{mime};base64,{inline['data']}"
                    break

        # 3. Data URI or markdown image URL embedded in string content
        if not image_url and isinstance(content, str):
            m_data = re.search(r"(data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)", content)
            if m_data:
                image_url = m_data.group(1)
            else:
                m_md = re.search(r"!\[[^\]]*\]\((https?://[^)\s]+)\)", content)
                if m_md:
                    image_url = m_md.group(1)

        if not image_url:
            raise RuntimeError(f"多模态图像接口响应中未找到图像内容: {str(body)[:300]}")

        content_bytes, mime_type = self._decode_image_url_or_data(image_url)
        return GenerationResult(
            media_type="image",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            prompt_tokens=int(usage.get("prompt_tokens") or 0),
            completion_tokens=int(usage.get("completion_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
            response_summary=f"Chat Image ({req.model_id}) generated {len(content_bytes)} bytes",
        )

    def _run_videos(
        self,
        req: GenerationRequest,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        url = provider_registry.resolve_endpoint(self.variant, self.credentials, "video_generate")
        headers = self._build_headers(json_content=True)
        res_low = str(req.resolution or "").strip().lower()
        if res_low in ("1080p", "2k", "4k"):
            size = {"16:9": "1920x1080", "9:16": "1080x1920", "1:1": "1024x1024"}.get(req.aspect_ratio, "1920x1080")
        else:
            size = {"16:9": "1280x720", "9:16": "720x1280", "1:1": "1024x1024"}.get(req.aspect_ratio, "1280x720")
        payload: Dict[str, Any] = {
            "model": req.model_id,
            "prompt": req.prompt,
            "size": size,
            "seconds": str(req.duration_sec or 4),
        }

        if progress_cb:
            progress_cb(15, "已向 OpenAI 兼容视频接口提交任务")
        t0 = time.time()
        resp = requests.post(url, headers=headers, json=payload, proxies=self.proxies, timeout=60)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"OpenAI Videos 请求失败 ({resp.status_code}): {resp.text[:500]}")

        task_data = resp.json()
        task_id = task_data.get("id")
        if not task_id:
            raise RuntimeError(f"OpenAI Videos 未返回任务 ID: {str(task_data)[:300]}")

        poll_url = provider_registry.resolve_endpoint(self.variant, self.credentials, "video_poll", task_id=task_id)
        start_poll = time.time()
        while task_data.get("status") not in ("completed", "succeeded", "failed", "cancelled"):
            elapsed = time.time() - start_poll
            if elapsed > timeout_sec:
                raise TimeoutError(f"OpenAI Videos 轮询超时 ({timeout_sec}s)")
            if progress_cb:
                pct = int(task_data.get("progress") or min(85, 20 + int(elapsed)))
                progress_cb(pct, f"视频生成中 ({task_data.get('status', 'running')})")
            time.sleep(max(2, poll_interval))
            poll_resp = requests.get(poll_url, headers=headers, proxies=self.proxies, timeout=60)
            if poll_resp.status_code >= 400:
                raise RuntimeError(f"OpenAI Videos 轮询失败 ({poll_resp.status_code}): {poll_resp.text[:400]}")
            task_data = poll_resp.json()

        if task_data.get("status") in ("failed", "cancelled"):
            raise RuntimeError(f"OpenAI Videos 任务失败: {task_data.get('error') or task_data}")

        dl_url = task_data.get("video_url") or task_data.get("url")
        if not dl_url:
            dl_url = provider_registry.resolve_endpoint(
                self.variant, self.credentials, "video_content", task_id=task_id
            )
        dl_headers = self._build_headers(json_content=False)
        content_bytes, mime_type = download_binary(dl_url, headers=dl_headers, proxies=self.proxies)
        if mime_type == "application/octet-stream":
            mime_type = "video/mp4"

        return GenerationResult(
            media_type="video",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"OpenAI Video task {task_id} completed ({len(content_bytes)} bytes)",
            raw_metadata={"remote_task_id": task_id},
        )

    def _run_chat(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        if self.variant.get("auth_type") == "azure_api_key":
            api_ver = (self.credentials.get("api_version") or "2025-04-01-preview").strip()
            url = f"{base_url}/chat/completions?api-version={api_ver}"
        else:
            url = f"{base_url}/chat/completions"
        headers = self._build_headers(json_content=True)
        if progress_cb:
            progress_cb(30, "正在请求文本对话模型")

        chat_messages = list((req.extra_params or {}).get("chat_messages") or [])
        if not chat_messages:
            chat_messages = [{"role": "user", "content": req.prompt}]

        # Attach reference images to the last user message if present
        if req.reference_images and chat_messages:
            last_msg = dict(chat_messages[-1])
            if last_msg.get("role") == "user" and isinstance(last_msg.get("content"), str):
                parts = [{"type": "text", "text": last_msg["content"]}]
                for img_path in req.reference_images[:4]:
                    try:
                        parts.append({"type": "image_url", "image_url": {"url": read_file_as_data_uri(img_path)}})
                    except Exception:
                        pass
                last_msg["content"] = parts
                chat_messages[-1] = last_msg

        payload: Dict[str, Any] = {
            "model": req.model_id,
            "messages": chat_messages,
        }
        if (req.extra_params or {}).get("temperature") is not None:
            payload["temperature"] = float(req.extra_params["temperature"])
        if (req.extra_params or {}).get("max_tokens") is not None:
            payload["max_tokens"] = int(req.extra_params["max_tokens"])

        t0 = time.time()
        resp = requests.post(url, headers=headers, json=payload, proxies=self.proxies, timeout=120)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"文本模型请求失败 ({resp.status_code}): {resp.text[:500]}")

        body = resp.json()
        choices = body.get("choices") or []
        if not choices:
            raise RuntimeError(f"文本模型返回为空: {str(body)[:300]}")
        msg_obj = choices[0].get("message") or {}
        content = msg_obj.get("content") or ""
        if isinstance(content, list):
            content = "".join(p.get("text", "") for p in content if isinstance(p, dict))
        content = str(content).strip()

        usage = body.get("usage") or {}
        return GenerationResult(
            media_type="text",
            content_bytes=content.encode("utf-8"),
            mime_type="text/plain; charset=utf-8",
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            prompt_tokens=int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0),
            completion_tokens=int(usage.get("completion_tokens") or usage.get("output_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
            response_summary=content[:260],
            text_content=content,
        )
