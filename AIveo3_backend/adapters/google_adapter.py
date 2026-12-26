"""Google AI provider adapter supporting both Gemini Developer API and Vertex AI v1 variants."""

import base64
import time
from typing import Any, Callable, Dict, Optional

import requests

import provider_registry
from adapters.base import (
    BaseProviderAdapter,
    GenerationRequest,
    GenerationResult,
    download_binary,
    read_file_as_base64,
)


class GoogleProviderAdapter(BaseProviderAdapter):
    def _build_headers_and_params(self) -> tuple[Dict[str, str], Dict[str, str]]:
        headers = {"Content-Type": "application/json"}
        params: Dict[str, str] = {}
        auth_type = self.variant.get("auth_type")
        if auth_type == "bearer_token":
            token = (self.credentials.get("access_token") or self.credentials.get("api_key") or "").strip()
            if token:
                headers["Authorization"] = f"Bearer {token}"
        else:
            api_key = (self.credentials.get("api_key") or "").strip()
            if api_key:
                headers["x-goog-api-key"] = api_key
                params["key"] = api_key
        return headers, params

    def test_connection(self) -> Dict[str, Any]:
        headers, params = self._build_headers_and_params()
        url = provider_registry.resolve_endpoint(self.variant, self.credentials, "models_list")
        t0 = time.time()
        resp = requests.get(url, headers=headers, params=params, proxies=self.proxies, timeout=20)
        latency_ms = int((time.time() - t0) * 1000)
        if resp.status_code < 400:
            return {"ok": True, "http_status": resp.status_code, "latency_ms": latency_ms, "message": "Google 接口连通正常"}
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
        protocol = model_meta.get("protocol", "veo_predict")
        low_mid = (req.model_id or "").lower()
        official_methods = set((model_meta.get("official_meta") or {}).get("supported_methods") or [])
        video_modes = ("text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend", "tvc")
        image_modes = ("text2image", "ref2image", "image_edit", "ecommerce")

        # Mode-first routing so multimodal models work in every capability they expose
        if req.mode == "text_chat":
            return self._run_gemini_chat(req, progress_cb)
        if req.mode in video_modes:
            if protocol == "gemini_interactions" or ("gemini" in low_mid and "omni" in low_mid):
                return self._run_gemini_interactions(req, poll_interval, timeout_sec, progress_cb)
            if "veo" in low_mid or protocol == "veo_predict" or "predictLongRunning" in official_methods:
                return self._run_veo(req, poll_interval, timeout_sec, progress_cb)
            if "gemini" in low_mid or protocol == "gemini_multimodal":
                return self._run_gemini_video(req, progress_cb)
            return self._run_veo(req, poll_interval, timeout_sec, progress_cb)
        if req.mode in image_modes:
            if protocol == "imagen_predict" or ("imagen" in low_mid and "gemini" not in low_mid):
                return self._run_imagen(req, progress_cb)
            return self._run_gemini_image(req, progress_cb)

        # Fallback when req.mode is unspecified
        if protocol == "gemini_chat":
            return self._run_gemini_chat(req, progress_cb)
        if protocol == "veo_predict" or "veo" in low_mid:
            return self._run_veo(req, poll_interval, timeout_sec, progress_cb)
        if protocol == "imagen_predict" or "imagen" in low_mid:
            return self._run_imagen(req, progress_cb)
        return self._run_gemini_image(req, progress_cb)

    def _run_veo(
        self,
        req: GenerationRequest,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        headers, params = self._build_headers_and_params()
        url = provider_registry.resolve_endpoint(
            self.variant, self.credentials, "video_generate", model=req.model_id
        )

        instance: Dict[str, Any] = {"prompt": req.prompt}
        if req.reference_images:
            b64, mime = read_file_as_base64(req.reference_images[0])
            instance["image"] = {"bytesBase64Encoded": b64, "mimeType": mime}
            if len(req.reference_images) > 1:
                refs = []
                for p in req.reference_images[:3]:
                    rb64, rmime = read_file_as_base64(p)
                    refs.append(
                        {
                            "image": {"bytesBase64Encoded": rb64, "mimeType": rmime},
                            "referenceType": "asset",
                        }
                    )
                instance["referenceImages"] = refs
        if req.last_frame_image:
            lb64, lmime = read_file_as_base64(req.last_frame_image)
            instance["lastFrame"] = {"bytesBase64Encoded": lb64, "mimeType": lmime}
        if req.source_video_path and req.mode in ("video_edit", "video_extend", "ref2video"):
            vb64, vmime = read_file_as_base64(req.source_video_path)
            instance["video"] = {"bytesBase64Encoded": vb64, "mimeType": vmime}

        parameters: Dict[str, Any] = {
            "aspectRatio": req.aspect_ratio or "16:9",
            "durationSeconds": int(req.duration_sec or 6),
        }
        if req.resolution:
            res_low = str(req.resolution).strip().lower()
            if res_low in ("720p", "1080p", "4k"):
                parameters["resolution"] = res_low
        if req.negative_prompt:
            parameters["negativePrompt"] = req.negative_prompt

        payload = {"instances": [instance], "parameters": parameters}

        t0 = time.time()
        if progress_cb:
            progress_cb(15, "已向 Google Veo 提交长时任务")
        resp = requests.post(url, headers=headers, params=params, json=payload, proxies=self.proxies, timeout=60)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Google Veo 请求失败 ({resp.status_code}): {resp.text[:500]}")

        op_data = resp.json()
        op_name = op_data.get("name")
        if not op_name:
            raise RuntimeError(f"Google Veo 未返回 operation name: {str(op_data)[:300]}")

        is_vertex = self.variant["id"] == "google_vertex_ai"
        start_poll = time.time()
        poll_count = 0
        while not op_data.get("done"):
            elapsed = time.time() - start_poll
            if elapsed > timeout_sec:
                raise TimeoutError(f"Google Veo 任务轮询超时 ({timeout_sec}s)")
            poll_count += 1
            if progress_cb:
                pct = min(88, 20 + poll_count * 6)
                progress_cb(pct, f"Google Veo 渲染中 ({int(elapsed)}s)")
            time.sleep(max(2, poll_interval))
            if is_vertex:
                poll_url = provider_registry.resolve_endpoint(
                    self.variant, self.credentials, "video_poll", model=req.model_id
                )
                poll_resp = requests.post(
                    poll_url,
                    headers=headers,
                    params=params,
                    json={"operationName": op_name},
                    proxies=self.proxies,
                    timeout=60,
                )
            else:
                poll_url = provider_registry.resolve_endpoint(
                    self.variant, self.credentials, "video_poll", operation_name=op_name.lstrip("/")
                )
                poll_resp = requests.get(poll_url, headers=headers, params=params, proxies=self.proxies, timeout=60)
            if poll_resp.status_code >= 400:
                raise RuntimeError(f"Google Veo 轮询失败 ({poll_resp.status_code}): {poll_resp.text[:400]}")
            op_data = poll_resp.json()

        if op_data.get("error"):
            raise RuntimeError(f"Google Veo 执行失败: {op_data['error']}")

        response_body = op_data.get("response") or {}
        samples = (
            response_body.get("generateVideoResponse", {}).get("generatedSamples")
            or response_body.get("generatedVideos")
            or response_body.get("videos")
            or []
        )
        if not samples:
            raise RuntimeError(f"Google Veo 返回空视频列表: {str(response_body)[:300]}")

        first = samples[0]
        video_obj = first.get("video", first)
        if video_obj.get("bytesBase64Encoded"):
            content_bytes = base64.b64decode(video_obj["bytesBase64Encoded"])
            mime_type = video_obj.get("mimeType", "video/mp4")
        elif video_obj.get("uri"):
            dl_headers = dict(headers)
            dl_headers.pop("Content-Type", None)
            dl_url = video_obj["uri"]
            if params.get("key") and "key=" not in dl_url and "generativelanguage.googleapis.com" in dl_url:
                sep = "&" if "?" in dl_url else "?"
                dl_url = f"{dl_url}{sep}key={params['key']}"
            content_bytes, mime_type = download_binary(dl_url, headers=dl_headers, proxies=self.proxies)
            if mime_type == "application/octet-stream":
                mime_type = "video/mp4"
        else:
            raise RuntimeError("Google Veo 返回结果既不包含 bytes 也不包含 uri")

        if progress_cb:
            progress_cb(95, "视频下载完成，正在处理缩略图与存储")

        return GenerationResult(
            media_type="video",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"Veo operation {op_name} completed ({len(content_bytes)} bytes)",
            raw_metadata={"operation_name": op_name},
        )

    def _run_imagen(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        headers, params = self._build_headers_and_params()
        url = provider_registry.resolve_endpoint(
            self.variant, self.credentials, "image_generate_imagen", model=req.model_id
        )
        payload = {
            "instances": [{"prompt": req.prompt}],
            "parameters": {
                "sampleCount": 1,
                "aspectRatio": req.aspect_ratio or "1:1",
                "outputOptions": {"mimeType": "image/png"},
            },
        }
        if req.negative_prompt:
            payload["parameters"]["negativePrompt"] = req.negative_prompt

        if progress_cb:
            progress_cb(30, "正在调用 Google Imagen 生成图像")
        t0 = time.time()
        resp = requests.post(url, headers=headers, params=params, json=payload, proxies=self.proxies, timeout=120)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Google Imagen 请求失败 ({resp.status_code}): {resp.text[:500]}")

        data = resp.json()
        preds = data.get("predictions") or []
        if not preds or not preds[0].get("bytesBase64Encoded"):
            raise RuntimeError(f"Google Imagen 未返回图像数据: {str(data)[:300]}")
        content_bytes = base64.b64decode(preds[0]["bytesBase64Encoded"])
        mime_type = preds[0].get("mimeType", "image/png")
        return GenerationResult(
            media_type="image",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"Imagen generated {len(content_bytes)} bytes",
        )

    def _run_gemini_image(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        headers, params = self._build_headers_and_params()
        url = provider_registry.resolve_endpoint(
            self.variant, self.credentials, "image_generate_gemini", model=req.model_id
        )
        prompt_text = req.prompt
        if req.mask_image_path:
            prompt_text = (
                "Apply the requested edit ONLY inside the white/highlighted region of the provided mask image, "
                "keeping all unmasked areas of the original image unchanged. Edit instruction: " + req.prompt
            )
        parts = [{"text": prompt_text}]
        for img_path in req.reference_images[:6]:
            b64, mime = read_file_as_base64(img_path)
            parts.append({"inlineData": {"mimeType": mime, "data": b64}})
        if req.mask_image_path:
            mb64, mmime = read_file_as_base64(req.mask_image_path)
            parts.append({"inlineData": {"mimeType": mmime, "data": mb64}})

        payload = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {
                "responseModalities": ["IMAGE", "TEXT"],
            },
        }
        if progress_cb:
            progress_cb(30, "正在调用 Google Gemini Image 生成/编辑图像")
        t0 = time.time()
        resp = requests.post(url, headers=headers, params=params, json=payload, proxies=self.proxies, timeout=120)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Google Gemini Image 请求失败 ({resp.status_code}): {resp.text[:500]}")

        data = resp.json()
        usage = data.get("usageMetadata") or {}
        candidates = data.get("candidates") or []
        for cand in candidates:
            for part in cand.get("content", {}).get("parts", []):
                inline = part.get("inlineData") or part.get("inline_data")
                if inline and inline.get("data"):
                    content_bytes = base64.b64decode(inline["data"])
                    mime_type = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                    return GenerationResult(
                        media_type="image",
                        content_bytes=content_bytes,
                        mime_type=mime_type,
                        endpoint_url=url,
                        http_status=resp.status_code,
                        ttft_ms=ttft_ms,
                        prompt_tokens=usage.get("promptTokenCount", 0),
                        completion_tokens=usage.get("candidatesTokenCount", 0),
                        total_tokens=usage.get("totalTokenCount", 0),
                        response_summary=f"Gemini Image generated {len(content_bytes)} bytes",
                    )
        raise RuntimeError(f"Gemini Image 响应中未找到图像分片: {str(data)[:300]}")



    def _run_gemini_interactions(
        self,
        req: GenerationRequest,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        """Generate, edit, or extend video via Google Gemini Interactions API (/v1beta/interactions)."""
        headers, params = self._build_headers_and_params()
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        if (self.variant.get("endpoints") or {}).get("interactions_create"):
            url = provider_registry.resolve_endpoint(self.variant, self.credentials, "interactions_create")
        else:
            url = f"{base_url}/interactions"

        input_items = []
        if req.source_video_path and req.mode in ("video_edit", "video_extend", "ref2video"):
            vb64, vmime = read_file_as_base64(req.source_video_path)
            input_items.append({"type": "video", "data": vb64, "mime_type": vmime})
        for img_path in req.reference_images[:6]:
            b64, mime = read_file_as_base64(img_path)
            input_items.append({"type": "image", "data": b64, "mime_type": mime})
        if req.last_frame_image:
            lb64, lmime = read_file_as_base64(req.last_frame_image)
            input_items.append({"type": "image", "data": lb64, "mime_type": lmime})

        prompt_text = (req.prompt or "").strip() or "Generate a smooth, high quality cinematic video."
        if input_items:
            input_items.append({"type": "text", "text": prompt_text})
            input_payload: Any = input_items
        else:
            input_payload = prompt_text

        dur = max(3, min(15, int(req.duration_sec or 10)))
        if req.mode in ("first_last_frame", "video_extend") and dur > 10:
            dur = 10
        ar = req.aspect_ratio if req.aspect_ratio in ("16:9", "9:16") else "16:9"
        res_low = str(req.resolution or "720p").strip().lower()
        if res_low not in ("360p", "720p", "1080p", "4k"):
            res_low = "720p"

        response_format: Dict[str, Any] = {
            "type": "video",
            "duration": f"{dur}s",
            "aspect_ratio": ar,
            "resolution": res_low,
        }

        payload: Dict[str, Any] = {
            "model": req.model_id,
            "input": input_payload,
            "response_format": response_format,
        }

        if progress_cb:
            progress_cb(15, "已向 Google Interactions API 提交视频任务")
        t0 = time.time()
        resp = requests.post(url, headers=headers, params=params, json=payload, proxies=self.proxies, timeout=240)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Google Interactions API 请求失败 ({resp.status_code}): {resp.text[:500]}")

        data = resp.json()
        interaction_id = data.get("id") or ""
        status = str(data.get("status") or "").lower()

        start_poll = time.time()
        poll_count = 0
        while status in ("in_progress", "pending", "queued", "running") and interaction_id:
            elapsed = time.time() - start_poll
            if elapsed > timeout_sec:
                raise TimeoutError(f"Google Interactions 任务超时 ({timeout_sec}s)")
            poll_count += 1
            if progress_cb:
                progress_cb(min(88, 22 + poll_count * 6), f"Gemini Omni 视频渲染中 ({int(elapsed)}s)")
            time.sleep(max(2, poll_interval))
            if (self.variant.get("endpoints") or {}).get("interactions_get"):
                poll_url = provider_registry.resolve_endpoint(
                    self.variant, self.credentials, "interactions_get", interaction_id=interaction_id
                )
            else:
                poll_url = f"{base_url}/interactions/{interaction_id}"
            pr = requests.get(poll_url, headers=headers, params=params, proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"Google Interactions 轮询失败 ({pr.status_code}): {pr.text[:400]}")
            data = pr.json()
            status = str(data.get("status") or "").lower()

        if status in ("failed", "cancelled", "canceled", "error"):
            err = data.get("error") or data
            raise RuntimeError(f"Google Interactions 视频生成失败: {str(err)[:400]}")

        def _extract_video(obj: Dict[str, Any]) -> Optional[tuple[bytes, str]]:
            ov = obj.get("output_video") or obj.get("outputVideo")
            if isinstance(ov, dict):
                if ov.get("data"):
                    return base64.b64decode(ov["data"]), ov.get("mime_type") or ov.get("mimeType") or "video/mp4"
                if ov.get("uri"):
                    return _download_uri(ov["uri"])
            def _from_items(items):
                for out in items or []:
                    if not isinstance(out, dict):
                        continue
                    if out.get("type") == "video" or str(out.get("mime_type") or out.get("mimeType") or "").startswith("video/"):
                        if out.get("data"):
                            return base64.b64decode(out["data"]), out.get("mime_type") or out.get("mimeType") or "video/mp4"
                        if out.get("uri"):
                            return _download_uri(out["uri"])
                return None

            res = _from_items(obj.get("outputs"))
            if res:
                return res
            for step in obj.get("steps") or []:
                if isinstance(step, dict):
                    res = _from_items(step.get("content"))
                    if res:
                        return res
            return None

        def _download_uri(uri: str) -> tuple[bytes, str]:
            dl_headers = dict(headers)
            dl_headers.pop("Content-Type", None)
            dl_url = uri
            if params.get("key") and "key=" not in dl_url and "generativelanguage.googleapis.com" in dl_url:
                sep = "&" if "?" in dl_url else "?"
                dl_url = f"{dl_url}{sep}key={params['key']}"
            c_bytes, c_mime = download_binary(dl_url, headers=dl_headers, proxies=self.proxies)
            if c_mime == "application/octet-stream":
                c_mime = "video/mp4"
            return c_bytes, c_mime

        extracted = _extract_video(data)
        if not extracted:
            raise RuntimeError(f"Google Interactions 响应中未找到视频数据: {str(data)[:400]}")
        content_bytes, mime_type = extracted
        usage = data.get("usage") or {}
        return GenerationResult(
            media_type="video",
            content_bytes=content_bytes,
            mime_type=mime_type,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            prompt_tokens=int(usage.get("total_input_tokens") or usage.get("input_tokens") or 0),
            completion_tokens=int(usage.get("total_output_tokens") or usage.get("output_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
            response_summary=f"Gemini Interactions ({req.model_id}) completed ({len(content_bytes)} bytes)",
            raw_metadata={"interaction_id": interaction_id},
        )

    def _run_gemini_video(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        """Generate or edit video via Gemini Multimodal :generateContent (e.g. gemini-omni-*)."""
        headers, params = self._build_headers_and_params()
        url = provider_registry.resolve_endpoint(
            self.variant, self.credentials, "image_generate_gemini", model=req.model_id
        )
        parts = [{"text": req.prompt}]
        for img_path in req.reference_images[:4]:
            b64, mime = read_file_as_base64(img_path)
            parts.append({"inlineData": {"mimeType": mime, "data": b64}})
        if req.last_frame_image:
            lb64, lmime = read_file_as_base64(req.last_frame_image)
            parts.append({"inlineData": {"mimeType": lmime, "data": lb64}})
        if req.source_video_path:
            vb64, vmime = read_file_as_base64(req.source_video_path)
            parts.append({"inlineData": {"mimeType": vmime, "data": vb64}})

        payload = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {
                "responseModalities": ["VIDEO", "TEXT"],
            },
        }
        if progress_cb:
            progress_cb(30, "正在调用 Google Gemini 全模态接口生成视频")
        t0 = time.time()
        resp = requests.post(url, headers=headers, params=params, json=payload, proxies=self.proxies, timeout=240)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Google Gemini Video 请求失败 ({resp.status_code}): {resp.text[:500]}")

        data = resp.json()
        usage = data.get("usageMetadata") or {}
        for cand in data.get("candidates") or []:
            for part in (cand.get("content") or {}).get("parts") or []:
                inline = part.get("inlineData") or part.get("inline_data")
                if inline and inline.get("data"):
                    mime_type = inline.get("mimeType") or inline.get("mime_type") or "video/mp4"
                    if mime_type.startswith("video/"):
                        content_bytes = base64.b64decode(inline["data"])
                        return GenerationResult(
                            media_type="video",
                            content_bytes=content_bytes,
                            mime_type=mime_type,
                            endpoint_url=url,
                            http_status=resp.status_code,
                            ttft_ms=ttft_ms,
                            prompt_tokens=usage.get("promptTokenCount", 0),
                            completion_tokens=usage.get("candidatesTokenCount", 0),
                            total_tokens=usage.get("totalTokenCount", 0),
                            response_summary=f"Gemini Multimodal Video generated {len(content_bytes)} bytes",
                        )
                file_data = part.get("fileData") or part.get("file_data")
                if file_data and (file_data.get("fileUri") or file_data.get("file_uri")):
                    uri = file_data.get("fileUri") or file_data.get("file_uri")
                    dl_headers = dict(headers)
                    dl_headers.pop("Content-Type", None)
                    content_bytes, mime_type = download_binary(uri, headers=dl_headers, proxies=self.proxies)
                    if mime_type == "application/octet-stream":
                        mime_type = "video/mp4"
                    return GenerationResult(
                        media_type="video",
                        content_bytes=content_bytes,
                        mime_type=mime_type,
                        endpoint_url=url,
                        http_status=resp.status_code,
                        ttft_ms=ttft_ms,
                        prompt_tokens=usage.get("promptTokenCount", 0),
                        completion_tokens=usage.get("candidatesTokenCount", 0),
                        total_tokens=usage.get("totalTokenCount", 0),
                        response_summary=f"Gemini Multimodal Video downloaded {len(content_bytes)} bytes",
                    )
        raise RuntimeError(f"Gemini 全模态响应中未找到视频分片: {str(data)[:300]}")

    def _run_gemini_chat(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        headers, params = self._build_headers_and_params()
        url = provider_registry.resolve_endpoint(
            self.variant, self.credentials, "image_generate_gemini", model=req.model_id
        )
        if progress_cb:
            progress_cb(30, "正在请求 Google Gemini 文本对话模型")

        chat_messages = list((req.extra_params or {}).get("chat_messages") or [])
        if not chat_messages:
            chat_messages = [{"role": "user", "content": req.prompt}]

        system_parts = []
        contents = []
        for idx, m in enumerate(chat_messages):
            role = m.get("role", "user")
            text = m.get("content", "")
            if isinstance(text, list):
                text = "\n".join(p.get("text", "") for p in text if isinstance(p, dict))
            text = str(text or "")
            if role == "system":
                if text.strip():
                    system_parts.append({"text": text.strip()})
                continue
            g_role = "model" if role == "assistant" else "user"
            parts = [{"text": text}]
            if idx == len(chat_messages) - 1 and g_role == "user" and req.reference_images:
                for img_path in req.reference_images[:4]:
                    try:
                        b64, mime = read_file_as_base64(img_path)
                        parts.append({"inlineData": {"mimeType": mime, "data": b64}})
                    except Exception:
                        pass
            contents.append({"role": g_role, "parts": parts})

        if not contents:
            contents = [{"role": "user", "parts": [{"text": req.prompt}]}]

        payload: Dict[str, Any] = {"contents": contents}
        if system_parts:
            payload["systemInstruction"] = {"parts": system_parts}
        gen_cfg: Dict[str, Any] = {}
        if (req.extra_params or {}).get("temperature") is not None:
            gen_cfg["temperature"] = float(req.extra_params["temperature"])
        if (req.extra_params or {}).get("max_tokens") is not None:
            gen_cfg["maxOutputTokens"] = int(req.extra_params["max_tokens"])
        if gen_cfg:
            payload["generationConfig"] = gen_cfg

        t0 = time.time()
        resp = requests.post(url, headers=headers, params=params, json=payload, proxies=self.proxies, timeout=120)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Gemini 文本请求失败 ({resp.status_code}): {resp.text[:500]}")

        body = resp.json()
        candidates = body.get("candidates") or []
        text_chunks = []
        if candidates:
            for part in (candidates[0].get("content") or {}).get("parts") or []:
                if part.get("text"):
                    text_chunks.append(str(part["text"]))
        content = "".join(text_chunks).strip()
        if not content:
            raise RuntimeError(f"Gemini 文本模型返回为空: {str(body)[:300]}")

        usage = body.get("usageMetadata") or {}
        return GenerationResult(
            media_type="text",
            content_bytes=content.encode("utf-8"),
            mime_type="text/plain; charset=utf-8",
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            prompt_tokens=int(usage.get("promptTokenCount") or 0),
            completion_tokens=int(usage.get("candidatesTokenCount") or 0),
            total_tokens=int(usage.get("totalTokenCount") or 0),
            response_summary=content[:260],
            text_content=content,
        )
