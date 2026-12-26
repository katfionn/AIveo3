"""Aliyun Bailian (DashScope / Wanx / Qwen-Image) adapter supporting CN, Intl, MaaS, and Compatible variants."""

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
    read_image_as_normalized_data_uri,
)
from adapters.openai_adapter import OpenAIProviderAdapter

ASPECT_TO_DASHSCOPE_SIZE = {
    "16:9": "1280*720",
    "9:16": "720*1280",
    "1:1": "1024*1024",
    "4:3": "1280*960",
    "3:4": "960*1280",
    "4:5": "960*1200",
}


class AliyunBailianAdapter(BaseProviderAdapter):
    def _build_headers(self, async_mode: bool = False) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        if async_mode:
            headers["X-DashScope-Async"] = "enable"
        ws = (self.credentials.get("workspace_id") or "").strip()
        if ws and self.variant["id"] not in ("aliyun_bailian_maas", "aliyun_bailian_coding_plan"):
            headers["X-DashScope-WorkSpace"] = ws
        return headers

    def test_connection(self) -> Dict[str, Any]:
        if self.variant["id"] in ("aliyun_bailian_compatible", "aliyun_bailian_coding_plan"):
            return OpenAIProviderAdapter(self.variant, self.credentials).test_connection()
        # Probe task endpoint with a dummy id — 404/400 with valid auth proves key & endpoint reachability, 401/403 means invalid key
        url = provider_registry.resolve_endpoint(
            self.variant, self.credentials, "task_poll", task_id="connectivity-probe"
        )
        t0 = time.time()
        resp = requests.get(url, headers=self._build_headers(), proxies=self.proxies, timeout=20)
        latency_ms = int((time.time() - t0) * 1000)
        if resp.status_code in (200, 400, 404):
            return {
                "ok": True,
                "http_status": resp.status_code,
                "latency_ms": latency_ms,
                "message": "阿里云百炼接口与凭据校验通过",
            }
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
        protocol = model_meta.get("protocol", "dashscope_video")
        video_modes = ("text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend", "tvc")
        image_modes = ("text2image", "ref2image", "image_edit", "ecommerce")

        # Mode-first routing so multimodal models work in every capability they expose
        if req.mode == "text_chat":
            return self._run_chat(req, progress_cb)
        if req.mode in video_modes:
            return self._run_video(req, poll_interval, timeout_sec, progress_cb)
        if req.mode in image_modes:
            if protocol in ("openai_images", "openai_image", "openai_chat_image", "openai_multimodal"):
                return OpenAIProviderAdapter(self.variant, self.credentials).generate(
                    req, model_meta, poll_interval, timeout_sec, progress_cb
                )
            return self._run_image(req, protocol, poll_interval, timeout_sec, progress_cb)

        # Fallback when req.mode is unspecified
        if protocol in ("dashscope_chat", "openai_chat"):
            return self._run_chat(req, progress_cb)
        if protocol in ("openai_images", "openai_image", "openai_chat_image", "openai_multimodal"):
            return OpenAIProviderAdapter(self.variant, self.credentials).generate(
                req, model_meta, poll_interval, timeout_sec, progress_cb
            )
        if protocol == "dashscope_video" or model_meta.get("media_type") == "video":
            return self._run_video(req, poll_interval, timeout_sec, progress_cb)
        if protocol in ("dashscope_image", "dashscope_image_edit"):
            return self._run_image(req, protocol, poll_interval, timeout_sec, progress_cb)
        raise ValueError(f"Unsupported Aliyun Bailian protocol: {protocol}")

    def _poll_dashscope_task(
        self,
        task_id: str,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> Dict[str, Any]:
        poll_url = provider_registry.resolve_endpoint(
            self.variant, self.credentials, "task_poll", task_id=task_id
        )
        headers = self._build_headers(async_mode=False)
        start = time.time()
        step = 0
        while True:
            elapsed = time.time() - start
            if elapsed > timeout_sec:
                raise TimeoutError(f"阿里云百炼异步任务超时 ({timeout_sec}s)")
            step += 1
            if progress_cb:
                progress_cb(min(88, 22 + step * 6), f"通义万相处理中 ({int(elapsed)}s)")
            time.sleep(max(2, poll_interval))
            r = requests.get(poll_url, headers=headers, proxies=self.proxies, timeout=60)
            if r.status_code >= 400:
                raise RuntimeError(f"阿里云百炼轮询失败 ({r.status_code}): {r.text[:400]}")
            data = r.json()
            status = (data.get("output") or {}).get("task_status", "")
            if status == "SUCCEEDED":
                return data
            if status in ("FAILED", "CANCELED", "UNKNOWN"):
                msg = (data.get("output") or {}).get("message") or data.get("message") or str(data)
                raise RuntimeError(f"阿里云百炼任务失败 ({status}): {msg}")

    @staticmethod
    def _dashscope_video_size(aspect_ratio: str, resolution: str) -> str:
        res_u = (resolution or "720P").strip().upper()
        table = {
            "480P": {"16:9": "832*480", "9:16": "480*832", "1:1": "624*624", "4:3": "640*480", "3:4": "480*640"},
            "720P": {"16:9": "1280*720", "9:16": "720*1280", "1:1": "960*960", "4:3": "1088*832", "3:4": "832*1088"},
            "1080P": {"16:9": "1920*1080", "9:16": "1080*1920", "1:1": "1440*1440", "4:3": "1632*1248", "3:4": "1248*1632"},
        }
        tier = table.get(res_u, table["720P"])
        return tier.get(aspect_ratio or "16:9", tier["16:9"])

    def _run_video(
        self,
        req: GenerationRequest,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        mid_low = (req.model_id or "").lower()
        is_media_v27 = any(k in mid_low for k in ("wan2.7-i2v", "wan2.7-r2v", "wan2.7-v2v", "wan3.0", "happywan"))
        is_kf2v = req.mode == "first_last_frame" or bool(req.last_frame_image)
        if is_media_v27:
            ep_key = "video_text2video"
        elif req.mode in ("video_edit", "ref2video", "video_extend"):
            ep_key = "video_edit"
        elif is_kf2v:
            ep_key = "video_kf2v" if (self.variant.get("endpoints") or {}).get("video_kf2v") else "video_img2video"
        elif req.reference_images:
            ep_key = "video_img2video"
        else:
            ep_key = "video_text2video"

        url = provider_registry.resolve_endpoint(self.variant, self.credentials, ep_key)
        headers = self._build_headers(async_mode=True)

        inp: Dict[str, Any] = {"prompt": req.prompt}
        if req.negative_prompt:
            inp["negative_prompt"] = req.negative_prompt

        if is_media_v27:
            media_items = []
            if req.mode in ("ref2video", "video_edit") and not is_kf2v:
                for p in req.reference_images[:5]:
                    media_items.append({"type": "reference_image", "url": read_image_as_normalized_data_uri(p)})
                if req.source_video_path:
                    media_items.append({"type": "reference_video", "url": read_file_as_data_uri(req.source_video_path)})
            else:
                if req.reference_images:
                    media_items.append({"type": "first_frame", "url": read_image_as_normalized_data_uri(req.reference_images[0])})
                if req.last_frame_image:
                    media_items.append({"type": "last_frame", "url": read_image_as_normalized_data_uri(req.last_frame_image)})
                elif req.source_video_path:
                    media_items.append({"type": "first_clip", "url": read_file_as_data_uri(req.source_video_path)})
            if media_items:
                inp["media"] = media_items
        elif is_kf2v:
            # DashScope kf2v / first_last_frame REQUIRES first_frame_url + last_frame_url (clean PNG/JPEG data URI)
            if req.reference_images:
                inp["first_frame_url"] = read_image_as_normalized_data_uri(req.reference_images[0])
            if req.last_frame_image:
                inp["last_frame_url"] = read_image_as_normalized_data_uri(req.last_frame_image)
        elif req.reference_images:
            inp["img_url"] = read_image_as_normalized_data_uri(req.reference_images[0])
            if len(req.reference_images) > 1 and req.mode == "ref2video":
                inp["ref_images_url"] = [read_image_as_normalized_data_uri(p) for p in req.reference_images[:3]]

        if not is_media_v27 and req.source_video_path and req.mode in ("video_edit", "ref2video", "video_extend"):
            inp["video_url"] = read_file_as_data_uri(req.source_video_path)

        res_u = (req.resolution or "720P").strip().upper()
        if res_u not in ("480P", "720P", "1080P"):
            res_u = "720P"

        params: Dict[str, Any] = {
            "duration": int(req.duration_sec or 5),
            "prompt_extend": True,
            "watermark": False,
        }
        if is_kf2v or ep_key == "video_img2video" or (is_media_v27 and bool(req.reference_images)):
            # Image-conditioned DashScope video uses resolution tier so output preserves input image aspect ratio
            params["resolution"] = res_u
        else:
            params["size"] = self._dashscope_video_size(req.aspect_ratio, res_u)

        payload = {
            "model": req.model_id,
            "input": inp,
            "parameters": params,
        }

        if progress_cb:
            progress_cb(15, "已提交阿里云百炼视频合成任务")
        t0 = time.time()
        resp = requests.post(url, headers=headers, json=payload, proxies=self.proxies, timeout=60)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"阿里云百炼视频请求失败 ({resp.status_code}): {resp.text[:500]}")

        body = resp.json()
        task_id = (body.get("output") or {}).get("task_id")
        if not task_id:
            raise RuntimeError(f"阿里云百炼未返回 task_id: {str(body)[:300]}")

        final_data = self._poll_dashscope_task(task_id, poll_interval, timeout_sec, progress_cb)
        video_url = (final_data.get("output") or {}).get("video_url")
        if not video_url:
            raise RuntimeError(f"阿里云百炼未返回 video_url: {str(final_data)[:300]}")

        content_bytes, mime_type = download_binary(video_url, proxies=self.proxies)
        if mime_type == "application/octet-stream":
            mime_type = "video/mp4"

        return GenerationResult(
            media_type="video",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"DashScope video task {task_id} succeeded ({len(content_bytes)} bytes)",
            raw_metadata={"remote_task_id": task_id},
        )

    def _run_image(
        self,
        req: GenerationRequest,
        protocol: str,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        is_edit = protocol == "dashscope_image_edit" or bool(req.reference_images)
        ep_key = "image_edit" if is_edit and protocol == "dashscope_image_edit" else "image_generate"
        url = provider_registry.resolve_endpoint(self.variant, self.credentials, ep_key)

        size = ASPECT_TO_DASHSCOPE_SIZE.get(req.aspect_ratio, "1024*1024")
        t0 = time.time()

        if ep_key == "image_edit":
            headers = self._build_headers(async_mode=True)
            inp: Dict[str, Any] = {
                "function": "description_edit",
                "prompt": req.prompt,
            }
            if req.reference_images:
                inp["base_image_url"] = read_image_as_normalized_data_uri(req.reference_images[0])
            if req.mask_image_path:
                inp["function"] = "description_edit_with_mask"
                inp["mask_image_url"] = read_image_as_normalized_data_uri(req.mask_image_path)
            payload = {
                "model": req.model_id,
                "input": inp,
                "parameters": {"n": 1, "watermark": False},
            }
        else:
            headers = self._build_headers(async_mode=False)
            content_parts = [{"text": req.prompt}]
            for ref in req.reference_images[:8]:
                content_parts.append({"image": read_image_as_normalized_data_uri(ref)})
            img_params: Dict[str, Any] = {"n": 1, "watermark": False, "prompt_extend": True}
            if req.aspect_ratio not in ("", "auto", "match_input"):
                img_params["size"] = size
            payload = {
                "model": req.model_id,
                "input": {"messages": [{"role": "user", "content": content_parts}]},
                "parameters": img_params,
            }

        if progress_cb:
            progress_cb(30, "正在调用阿里云百炼图像模型")
        resp = requests.post(url, headers=headers, json=payload, proxies=self.proxies, timeout=120)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"阿里云百炼图像请求失败 ({resp.status_code}): {resp.text[:500]}")

        body = resp.json()
        output = body.get("output") or {}
        if output.get("task_id") and output.get("task_status") not in ("SUCCEEDED",):
            body = self._poll_dashscope_task(output["task_id"], poll_interval, timeout_sec, progress_cb)
            output = body.get("output") or {}

        image_url = None
        # Support both multimodal choices[] and image-synthesis results[]
        results = output.get("results") or []
        if results and isinstance(results[0], dict):
            image_url = results[0].get("url")
        if not image_url:
            for choice in output.get("choices") or []:
                for c in (choice.get("message") or {}).get("content") or []:
                    if isinstance(c, dict) and c.get("image"):
                        image_url = c["image"]
                        break
        if not image_url:
            raise RuntimeError(f"阿里云百炼未返回图片 URL: {str(body)[:300]}")

        content_bytes, mime_type = download_binary(image_url, proxies=self.proxies)
        if mime_type == "application/octet-stream":
            mime_type = "image/png"

        return GenerationResult(
            media_type="image",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"DashScope image ({req.model_id}) succeeded ({len(content_bytes)} bytes)",
        )

    def _run_chat(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        if "/compatible-mode/v1" in base_url:
            compat_base = base_url
        elif "/api/v1" in base_url:
            compat_base = base_url.split("/api/v1")[0] + "/compatible-mode/v1"
        else:
            compat_base = base_url
        compat_creds = dict(self.credentials)
        compat_creds["custom_base_url"] = compat_base
        compat_variant = dict(self.variant)
        compat_variant["id"] = "aliyun_bailian_compatible"
        compat_variant["auth_type"] = "bearer_token"
        return OpenAIProviderAdapter(compat_variant, compat_creds)._run_chat(req, progress_cb)
