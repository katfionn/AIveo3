"""Native API adapters for mainstream multi-vendor AI video & image providers:
- ByteDance Volcengine Ark (Seedance / Seedream)
- Kuaishou Kling AI (JWT AK/SK or Bearer)
- MiniMax Hailuo AI (Video & Image)
- Runway (Gen-4 / Gen-3 Alpha)
- Shengshu Vidu (v2 API)
- Black Forest Labs (FLUX / Kontext)
- Luma Labs (Dream Machine Ray 2 / Photon)
- Midjourney Proxy (mj-proxy / standard submit+fetch)
"""

import time
from typing import Any, Callable, Dict, List, Optional

import jwt
import requests

from adapters.base import (
    BaseProviderAdapter,
    GenerationRequest,
    GenerationResult,
    download_binary,
    read_file_as_base64,
    read_file_as_data_uri,
)
import provider_registry
from adapters.openai_adapter import OpenAIProviderAdapter


ASPECT_TO_ARK_SIZE = {
    "1:1": "2048x2048",
    "16:9": "2560x1440",
    "9:16": "1440x2560",
    "4:3": "2304x1728",
    "3:4": "1728x2304",
    "21:9": "2940x1260",
}

ASPECT_TO_RUNWAY_RATIO = {
    "16:9": "1280:720",
    "9:16": "720:1280",
    "1:1": "960:960",
    "4:3": "1104:832",
    "3:4": "832:1104",
    "21:9": "1584:672",
}


class ByteDanceArkAdapter(BaseProviderAdapter):
    """Volcengine Ark (Seedance video / Seedream image) native adapter."""

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置火山方舟 API Key")
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        media_type = model_meta.get("media_type", "video")
        if media_type == "image" or req.mode in ("text2image", "ref2image", "image_edit", "ecommerce"):
            return self._run_image(req, progress_cb)
        return self._run_video(req, poll_interval, timeout_sec, progress_cb)

    def _run_image(
        self,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        url = f"{base_url}/images/generations"
        payload: Dict[str, Any] = {
            "model": req.model_id,
            "prompt": req.prompt,
            "size": ASPECT_TO_ARK_SIZE.get(req.aspect_ratio, "2048x2048"),
            "response_format": "url",
            "watermark": False,
        }
        if req.reference_images:
            if len(req.reference_images) == 1:
                payload["image"] = read_file_as_data_uri(req.reference_images[0])
            else:
                payload["image"] = [read_file_as_data_uri(p) for p in req.reference_images[:4]]
        if progress_cb:
            progress_cb(30, "正在调用火山方舟 Seedream 图像模型")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=120)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"火山方舟图像生成失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        item = (body.get("data") or [{}])[0]
        if item.get("url"):
            content, mime = download_binary(item["url"], proxies=self.proxies)
        elif item.get("b64_json"):
            import base64
            content = base64.b64decode(item["b64_json"])
            mime = "image/png"
        else:
            raise RuntimeError(f"火山方舟未返回图像数据: {str(body)[:300]}")
        return GenerationResult(
            media_type="image",
            content_bytes=content,
            mime_type=mime,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"Volcengine Ark image succeeded ({len(content)} bytes)",
        )

    def _run_video(
        self,
        req: GenerationRequest,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        url = f"{base_url}/contents/generations/tasks"
        prompt_text = req.prompt
        if req.aspect_ratio:
            prompt_text = f"{prompt_text} --ratio {req.aspect_ratio}"
        if req.resolution:
            prompt_text = f"{prompt_text} --resolution {req.resolution.lower()}"
        if req.duration_sec:
            prompt_text = f"{prompt_text} --dur {int(req.duration_sec)}"

        content_list: List[Dict[str, Any]] = [{"type": "text", "text": prompt_text}]
        if req.reference_images:
            content_list.append({
                "type": "image_url",
                "image_url": {"url": read_file_as_data_uri(req.reference_images[0])},
                "role": "first_frame",
            })
            for extra_img in req.reference_images[1:4]:
                content_list.append({
                    "type": "image_url",
                    "image_url": {"url": read_file_as_data_uri(extra_img)},
                    "role": "reference_image",
                })
        if req.last_frame_image:
            content_list.append({
                "type": "image_url",
                "image_url": {"url": read_file_as_data_uri(req.last_frame_image)},
                "role": "last_frame",
            })

        payload = {"model": req.model_id, "content": content_list}
        if progress_cb:
            progress_cb(20, "正在提交火山方舟 Seedance 视频任务")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"火山方舟视频提交失败 ({resp.status_code}): {resp.text[:400]}")
        task_id = (resp.json() or {}).get("id")
        if not task_id:
            raise RuntimeError(f"火山方舟未返回任务 ID: {resp.text[:300]}")

        poll_url = f"{url}/{task_id}"
        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(poll_url, headers=self._headers(), proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"火山方舟轮询失败 ({pr.status_code}): {pr.text[:300]}")
            data = pr.json()
            status = str(data.get("status") or "").lower()
            if status in ("succeeded", "completed"):
                video_url = (data.get("content") or {}).get("video_url") or data.get("video_url")
                if not video_url:
                    raise RuntimeError(f"火山方舟任务完成但未返回视频地址: {str(data)[:300]}")
                content_bytes, mime = download_binary(video_url, proxies=self.proxies)
                return GenerationResult(
                    media_type="video",
                    content_bytes=content_bytes,
                    mime_type=mime if "video" in mime else "video/mp4",
                    endpoint_url=url,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"Volcengine Ark video {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if status in ("failed", "canceled", "cancelled", "expired"):
                err = (data.get("error") or {}).get("message") or str(data)[:300]
                raise RuntimeError(f"火山方舟视频生成失败: {err}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"火山方舟视频渲染中 ({status or 'running'})")
        raise TimeoutError(f"火山方舟视频任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        resp = requests.get(f"{base_url}/models", headers=self._headers(), proxies=self.proxies, timeout=20)
        return {"ok": resp.status_code < 400, "status": resp.status_code, "message": "火山方舟连接成功" if resp.status_code < 400 else resp.text[:200]}


class KuaishouKlingAdapter(BaseProviderAdapter):
    """Kuaishou Kling AI native adapter (HS256 AK/SK JWT or direct Bearer token)."""

    def _headers(self) -> Dict[str, str]:
        ak = (self.credentials.get("access_key") or "").strip()
        sk = (self.credentials.get("secret_key") or "").strip()
        api_key = (self.credentials.get("api_key") or "").strip()
        if ak and sk:
            now = int(time.time())
            token = jwt.encode(
                {"iss": ak, "exp": now + 1800, "nbf": now - 5},
                sk,
                algorithm="HS256",
                headers={"alg": "HS256", "typ": "JWT"},
            )
            if isinstance(token, bytes):
                token = token.decode("utf-8")
        elif api_key:
            token = api_key
        else:
            raise RuntimeError("请先配置快手可灵 Access Key + Secret Key，或 API Token")
        return {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        is_image = model_meta.get("media_type") == "image" or req.mode in ("text2image", "image_edit", "ecommerce")
        if is_image:
            ep = f"{base_url}/images/generations"
            payload: Dict[str, Any] = {
                "model_name": req.model_id,
                "prompt": req.prompt,
                "aspect_ratio": req.aspect_ratio or "1:1",
                "n": 1,
            }
            if req.negative_prompt:
                payload["negative_prompt"] = req.negative_prompt
            if req.reference_images:
                b64, _ = read_file_as_base64(req.reference_images[0])
                payload["image"] = b64
            media_kind = "image"
        elif req.reference_images:
            ep = f"{base_url}/videos/image2video"
            b64, _ = read_file_as_base64(req.reference_images[0])
            payload = {
                "model_name": req.model_id,
                "image": b64,
                "prompt": req.prompt,
                "duration": str(req.duration_sec or 5),
            }
            if req.last_frame_image:
                tail_b64, _ = read_file_as_base64(req.last_frame_image)
                payload["image_tail"] = tail_b64
            if req.resolution:
                payload["mode"] = "pro" if str(req.resolution).lower() in ("1080p", "2k", "4k") else "std"
            if req.negative_prompt:
                payload["negative_prompt"] = req.negative_prompt
            media_kind = "video"
        else:
            ep = f"{base_url}/videos/text2video"
            payload = {
                "model_name": req.model_id,
                "prompt": req.prompt,
                "aspect_ratio": req.aspect_ratio or "16:9",
                "duration": str(req.duration_sec or 5),
            }
            if req.resolution:
                payload["mode"] = "pro" if str(req.resolution).lower() in ("1080p", "2k", "4k") else "std"
            if req.negative_prompt:
                payload["negative_prompt"] = req.negative_prompt
            media_kind = "video"

        if progress_cb:
            progress_cb(20, "正在提交快手可灵生成任务")
        t0 = time.time()
        resp = requests.post(ep, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"快手可灵提交失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        if body.get("code") not in (0, None):
            raise RuntimeError(f"快手可灵返回错误 ({body.get('code')}): {body.get('message')}")
        task_id = (body.get("data") or {}).get("task_id")
        if not task_id:
            raise RuntimeError(f"快手可灵未返回 task_id: {str(body)[:300]}")

        poll_url = f"{ep}/{task_id}"
        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(poll_url, headers=self._headers(), proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"快手可灵轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = (pr.json() or {}).get("data") or {}
            status = str(pdata.get("task_status") or "").lower()
            if status == "succeed":
                res = pdata.get("task_result") or {}
                items = res.get("images") if media_kind == "image" else res.get("videos")
                media_url = (items or [{}])[0].get("url")
                if not media_url:
                    raise RuntimeError(f"快手可灵任务完成但未返回下载链接: {str(pdata)[:300]}")
                content_bytes, mime = download_binary(media_url, proxies=self.proxies)
                return GenerationResult(
                    media_type=media_kind,
                    content_bytes=content_bytes,
                    mime_type=mime,
                    endpoint_url=ep,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"Kling {media_kind} task {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if status == "failed":
                raise RuntimeError(f"快手可灵生成失败: {pdata.get('task_status_msg') or str(pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"快手可灵渲染中 ({status or 'processing'})")
        raise TimeoutError(f"快手可灵任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        self._headers()
        return {"ok": True, "status": 200, "message": "快手可灵鉴权凭据格式有效"}


class MiniMaxHailuoAdapter(BaseProviderAdapter):
    """MiniMax native adapter supporting M4 chat, H3-Image (/v1/images/generations & edits), H3 Video (/v2/video_generation), and legacy Hailuo v1."""

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置 MiniMax API Key")
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        from adapters.openai_adapter import OpenAIProviderAdapter
        from adapters.base import read_image_as_normalized_data_uri

        if req.mode == "text_chat" or model_meta.get("media_type") == "text":
            return OpenAIProviderAdapter(self.variant, self.credentials)._run_chat(req, progress_cb)

        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        origin = base_url[:-3] if base_url.endswith("/v1") else base_url
        mid_low = (req.model_id or "").lower()
        is_image = model_meta.get("media_type") == "image" or req.mode in ("text2image", "ref2image", "image_edit", "ecommerce")

        if is_image:
            if "h3-image" in mid_low or "minimax-h3-image" in mid_low:
                return self._run_h3_image(base_url, req, progress_cb)
            url = f"{base_url}/image_generation"
            payload: Dict[str, Any] = {
                "model": req.model_id,
                "prompt": req.prompt,
                "aspect_ratio": req.aspect_ratio or "1:1",
                "response_format": "url",
                "n": 1,
            }
            if req.reference_images:
                payload["subject_reference"] = [
                    {"type": "character", "image_file": read_image_as_normalized_data_uri(p)}
                    for p in req.reference_images[:3]
                ]
            if progress_cb:
                progress_cb(30, "正在调用 MiniMax 图像生成")
            t0 = time.time()
            resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=180)
            ttft_ms = int((time.time() - t0) * 1000)
            if resp.status_code >= 400:
                raise RuntimeError(f"MiniMax 图像生成失败 ({resp.status_code}): {resp.text[:400]}")
            body = resp.json()
            urls = (body.get("data") or {}).get("image_urls") or []
            if not urls:
                raise RuntimeError(f"MiniMax 未返回图像 URL: {str(body)[:300]}")
            content, mime = download_binary(urls[0], proxies=self.proxies)
            return GenerationResult(
                media_type="image",
                content_bytes=content,
                mime_type=mime,
                endpoint_url=url,
                http_status=resp.status_code,
                ttft_ms=ttft_ms,
                response_summary=f"MiniMax image succeeded ({len(content)} bytes)",
            )

        # MiniMax-H3 V2 Video API (/v2/video_generation)
        if "minimax-h3" in mid_low or "h3-" in mid_low or mid_low.endswith("-h3"):
            return self._run_h3_video(origin, req, poll_interval, timeout_sec, progress_cb)

        # Legacy Hailuo v1 (/v1/video_generation)
        url = f"{base_url}/video_generation"
        payload = {
            "model": req.model_id,
            "prompt": req.prompt,
            "duration": int(req.duration_sec or 6),
        }
        if req.resolution:
            r_low = str(req.resolution).strip().lower()
            payload["resolution"] = "1080P" if r_low in ("1080p", "2k", "4k") else "768P"
        if req.reference_images:
            payload["first_frame_image"] = read_image_as_normalized_data_uri(req.reference_images[0])
        if req.last_frame_image:
            payload["last_frame_image"] = read_image_as_normalized_data_uri(req.last_frame_image)

        if progress_cb:
            progress_cb(20, "正在提交 MiniMax 海螺视频任务")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"MiniMax 视频提交失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        task_id = body.get("task_id")
        if not task_id:
            raise RuntimeError(f"MiniMax 未返回 task_id: {str(body)[:300]}")

        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(
                f"{base_url}/query/video_generation",
                headers=self._headers(),
                params={"task_id": task_id},
                proxies=self.proxies,
                timeout=60,
            )
            if pr.status_code >= 400:
                raise RuntimeError(f"MiniMax 轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            status = str(pdata.get("status") or "")
            if status == "Success":
                file_id = pdata.get("file_id")
                if not file_id:
                    raise RuntimeError(f"MiniMax 任务成功但缺少 file_id: {str(pdata)[:300]}")
                fr = requests.get(
                    f"{base_url}/files/retrieve",
                    headers=self._headers(),
                    params={"file_id": file_id},
                    proxies=self.proxies,
                    timeout=60,
                )
                dl_url = ((fr.json() or {}).get("file") or {}).get("download_url")
                if not dl_url:
                    raise RuntimeError(f"MiniMax 无法获取视频下载地址: {fr.text[:300]}")
                content, mime = download_binary(dl_url, proxies=self.proxies)
                return GenerationResult(
                    media_type="video",
                    content_bytes=content,
                    mime_type=mime if "video" in mime else "video/mp4",
                    endpoint_url=url,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"MiniMax video task {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id, "file_id": file_id},
                )
            if status == "Fail":
                raise RuntimeError(f"MiniMax 视频生成失败: {str(pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"MiniMax 海螺渲染中 ({status or 'Processing'})")
        raise TimeoutError(f"MiniMax 视频任务超时 ({timeout_sec}s)")

    def _run_h3_image(
        self,
        base_url: str,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        from adapters.base import read_image_as_normalized_data_uri

        has_refs = bool(req.reference_images)
        url = f"{base_url}/images/edits" if has_refs else f"{base_url}/images/generations"
        payload: Dict[str, Any] = {
            "model": req.model_id,
            "prompt": req.prompt,
            "n": 1,
            "response_format": "url",
            "area": "1K",
        }
        ar = (req.aspect_ratio or "").strip()
        if ar and ar not in ("auto", "match_input"):
            payload["aspect_ratio"] = ar
        if has_refs:
            payload["images"] = [{"image_url": read_image_as_normalized_data_uri(p)} for p in req.reference_images[:16]]
        if progress_cb:
            progress_cb(30, "正在调用 MiniMax H3 图像模型")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=240)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"MiniMax H3 图像请求失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        items = body.get("data") or []
        img_url = None
        if isinstance(items, list):
            for it in items:
                if isinstance(it, dict) and it.get("url"):
                    img_url = it["url"]
                    break
        if not img_url:
            raise RuntimeError(f"MiniMax H3 图像未返回结果 URL: {str(body)[:300]}")
        content, mime = download_binary(img_url, proxies=self.proxies)
        return GenerationResult(
            media_type="image",
            content_bytes=content,
            mime_type=mime,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"MiniMax H3 image ({req.model_id}) succeeded ({len(content)} bytes)",
        )

    def _run_h3_video(
        self,
        origin: str,
        req: GenerationRequest,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        from adapters.base import read_image_as_normalized_data_uri

        url = f"{origin}/v2/video_generation"
        content_items: List[Dict[str, Any]] = [{"type": "text", "text": req.prompt}]
        is_ref_mode = req.mode == "ref2video" or (len(req.reference_images) > 1 and not req.last_frame_image)
        if is_ref_mode:
            for p in req.reference_images[:9]:
                content_items.append({
                    "type": "image_url",
                    "image_url": {"url": read_image_as_normalized_data_uri(p)},
                    "role": "reference_image",
                })
            if req.source_video_path:
                content_items.append({
                    "type": "video_url",
                    "video_url": {"url": read_file_as_data_uri(req.source_video_path)},
                    "role": "reference_video",
                })
        else:
            if req.reference_images:
                content_items.append({
                    "type": "image_url",
                    "image_url": {"url": read_image_as_normalized_data_uri(req.reference_images[0])},
                    "role": "first_frame",
                })
            if req.last_frame_image:
                content_items.append({
                    "type": "image_url",
                    "image_url": {"url": read_image_as_normalized_data_uri(req.last_frame_image)},
                    "role": "last_frame",
                })

        res_u = (req.resolution or "768P").strip().upper()
        if res_u == "720P":
            res_u = "768P"
        if res_u not in ("480P", "768P", "1080P", "2K"):
            res_u = "768P"
        dur = int(req.duration_sec or 5)
        dur = max(4, min(15, dur))

        payload: Dict[str, Any] = {
            "model": req.model_id,
            "content": content_items,
            "resolution": res_u,
            "duration": dur,
        }
        has_frames = any(it.get("role") in ("first_frame", "last_frame") for it in content_items)
        if not has_frames:
            ar = (req.aspect_ratio or "16:9").strip()
            if ar in ("21:9", "16:9", "4:3", "1:1", "3:4", "9:16"):
                payload["ratio"] = ar
            else:
                payload["ratio"] = "16:9"

        if progress_cb:
            progress_cb(20, f"正在提交 MiniMax H3 视频任务 ({req.model_id})")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"MiniMax H3 视频提交失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        task_id = body.get("task_id")
        if not task_id:
            raise RuntimeError(f"MiniMax H3 未返回 task_id: {str(body)[:300]}")

        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(
                f"{origin}/v2/query/video_generation/{task_id}",
                headers=self._headers(),
                proxies=self.proxies,
                timeout=60,
            )
            if pr.status_code >= 400:
                raise RuntimeError(f"MiniMax H3 轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            task_obj = pdata.get("task") if isinstance(pdata.get("task"), dict) else pdata
            status = str(task_obj.get("status") or "").lower()
            if status == "succeeded":
                dl_url = (task_obj.get("content") or {}).get("url") or task_obj.get("video_url")
                if not dl_url:
                    raise RuntimeError(f"MiniMax H3 任务成功但未返回视频地址: {str(pdata)[:300]}")
                content, mime = download_binary(dl_url, proxies=self.proxies)
                return GenerationResult(
                    media_type="video",
                    content_bytes=content,
                    mime_type=mime if "video" in mime else "video/mp4",
                    endpoint_url=url,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"MiniMax H3 video {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if status in ("failed", "cancelled", "canceled"):
                raise RuntimeError(f"MiniMax H3 视频生成失败: {str(task_obj)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"MiniMax H3 渲染中 ({status or 'running'})")
        raise TimeoutError(f"MiniMax H3 视频任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        t0 = time.time()
        resp = requests.get(f"{base_url}/models", headers=self._headers(), proxies=self.proxies, timeout=20)
        latency_ms = int((time.time() - t0) * 1000)
        return {
            "ok": resp.status_code < 400,
            "http_status": resp.status_code,
            "latency_ms": latency_ms,
            "message": "MiniMax 接口与凭据校验通过" if resp.status_code < 400 else f"HTTP {resp.status_code}: {resp.text[:240]}",
        }


class TencentTokenHubAdapter(BaseProviderAdapter):
    """Tencent Cloud TokenHub / Hunyuan / LKEAP adapter supporting OpenAI chat + TokenHub native Hy-Image/Hy-Video/WAND endpoints."""

    ASPECT_SIZE_MAP = {
        "1:1": "1024x1024",
        "16:9": "1280x720",
        "9:16": "720x1280",
        "4:3": "1024x768",
        "3:4": "768x1024",
        "3:2": "1200x800",
        "2:3": "800x1200",
    }

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置腾讯云 API Key")
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }

    def test_connection(self) -> Dict[str, Any]:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        t0 = time.time()
        resp = requests.get(f"{base_url}/models", headers=self._headers(), proxies=self.proxies, timeout=20)
        latency_ms = int((time.time() - t0) * 1000)
        return {
            "ok": resp.status_code < 400,
            "http_status": resp.status_code,
            "latency_ms": latency_ms,
            "message": "腾讯云 TokenHub 接口与凭据校验通过" if resp.status_code < 400 else f"HTTP {resp.status_code}: {resp.text[:240]}",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        from adapters.openai_adapter import OpenAIProviderAdapter

        if req.mode == "text_chat" or model_meta.get("media_type") == "text":
            return OpenAIProviderAdapter(self.variant, self.credentials)._run_chat(req, progress_cb)

        base_url = provider_registry.resolve_base_url(self.variant, self.credentials).rstrip("/")
        mid_low = (req.model_id or "").lower()
        is_image = model_meta.get("media_type") == "image" or req.mode in ("text2image", "ref2image", "image_edit", "ecommerce")

        if is_image:
            if mid_low.startswith("hy-image-"):
                return self._run_hy_image(base_url, req, progress_cb)
            if mid_low.startswith("wand-vega-image"):
                return self._run_wand_vega_image(base_url, req, progress_cb)
            return OpenAIProviderAdapter(self.variant, self.credentials).generate(req, model_meta, poll_interval, timeout_sec, progress_cb)

        if mid_low.startswith("hy-video-"):
            return self._run_hy_video(base_url, req, poll_interval, timeout_sec, progress_cb)

        return OpenAIProviderAdapter(self.variant, self.credentials).generate(req, model_meta, poll_interval, timeout_sec, progress_cb)

    def _run_hy_image(
        self,
        base_url: str,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        from adapters.base import read_image_as_normalized_data_uri

        mid_low = (req.model_id or "").lower()
        has_refs = bool(req.reference_images)
        size = self.ASPECT_SIZE_MAP.get((req.aspect_ratio or "").strip(), "")

        if mid_low == "hy-image-v3.5-preview":
            url = f"{base_url}/wand/hunyuan-image/v35-generation"
            parts: List[Dict[str, Any]] = [{"type": "text", "text": req.prompt}]
            for p in req.reference_images[:5]:
                parts.append({"type": "image_url", "image_url": {"url": read_image_as_normalized_data_uri(p)}})
            payload: Dict[str, Any] = {
                "model": req.model_id,
                "messages": [{"role": "user", "content": parts}],
            }
            if size and (req.aspect_ratio or "") not in ("auto", "match_input"):
                payload["size"] = size
        elif mid_low == "hy-image-v3":
            url = f"{base_url}/wand/hunyuan-image/v3-generation"
            payload = {"model": req.model_id, "prompt": req.prompt}
            if size and (req.aspect_ratio or "") not in ("auto", "match_input"):
                payload["size"] = size
            if has_refs:
                payload["images"] = [read_image_as_normalized_data_uri(p) for p in req.reference_images[:3]]
        else:
            # hy-image-v3.5 (default)
            url = f"{base_url}/wand/hunyuan-image/generation"
            if has_refs:
                parts = [
                    {"type": "image_url", "image_url": {"url": read_image_as_normalized_data_uri(p)}}
                    for p in req.reference_images[:5]
                ]
                parts.append({"type": "text", "text": req.prompt})
                user_msg: Dict[str, Any] = {"role": "user", "content": parts}
            else:
                user_msg = {"role": "user", "content": req.prompt}
            payload = {
                "model": req.model_id,
                "task_type": "image2image" if has_refs else "text2image",
                "messages": [user_msg],
            }
            if size and (req.aspect_ratio or "") not in ("auto", "match_input"):
                payload["size"] = size

        if progress_cb:
            progress_cb(30, f"正在调用腾讯云混元生图 ({req.model_id})")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=180)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"腾讯云混元生图失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        img_url = None
        for ch in body.get("choices") or []:
            img_obj = ((ch.get("delta") or {}).get("image") or {})
            if img_obj.get("url"):
                img_url = img_obj["url"]
                break
        if not img_url:
            for item in body.get("data") or []:
                if isinstance(item, dict) and item.get("url"):
                    img_url = item["url"]
                    break
        if not img_url:
            raise RuntimeError(f"腾讯云混元生图未返回图片 URL: {str(body)[:300]}")
        content, mime = download_binary(img_url, proxies=self.proxies)
        return GenerationResult(
            media_type="image",
            content_bytes=content,
            mime_type=mime,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"Tencent TokenHub {req.model_id} image succeeded ({len(content)} bytes)",
        )

    def _run_wand_vega_image(
        self,
        base_url: str,
        req: GenerationRequest,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        from adapters.base import read_image_as_normalized_data_uri

        url = f"{base_url}/wand/vega-images/generations"
        payload: Dict[str, Any] = {
            "model": req.model_id,
            "prompt": req.prompt,
            "size": self.ASPECT_SIZE_MAP.get((req.aspect_ratio or "1:1").strip(), "1024x1024"),
            "extra": {"sync": True},
        }
        if req.reference_images:
            payload["input"] = [
                {
                    "content": [
                        {"type": "input_image", "image_url": read_image_as_normalized_data_uri(p)}
                        for p in req.reference_images[:10]
                    ]
                }
            ]
        if progress_cb:
            progress_cb(30, f"正在调用腾讯云 WAND 生图 ({req.model_id})")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=180)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"腾讯云 WAND 生图失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        img_url = None
        for item in body.get("data") or body.get("images") or []:
            if isinstance(item, dict) and item.get("url"):
                img_url = item["url"]
                break
        if not img_url:
            raise RuntimeError(f"腾讯云 WAND 生图未返回图片 URL: {str(body)[:300]}")
        content, mime = download_binary(img_url, proxies=self.proxies)
        return GenerationResult(
            media_type="image",
            content_bytes=content,
            mime_type=mime,
            endpoint_url=url,
            http_status=resp.status_code,
            ttft_ms=ttft_ms,
            response_summary=f"Tencent TokenHub {req.model_id} image succeeded ({len(content)} bytes)",
        )

    def _run_hy_video(
        self,
        base_url: str,
        req: GenerationRequest,
        poll_interval: int,
        timeout_sec: int,
        progress_cb: Optional[Callable[[int, str], None]],
    ) -> GenerationResult:
        from adapters.base import read_image_as_normalized_data_uri

        url = f"{base_url}/wand/hunyuan-video/generation"
        payload: Dict[str, Any] = {
            "model": req.model_id,
            "prompt": req.prompt,
        }
        if req.negative_prompt:
            payload["negative_prompt"] = req.negative_prompt
        if req.reference_images:
            payload["image"] = read_image_as_normalized_data_uri(req.reference_images[0])
        else:
            ar = (req.aspect_ratio or "16:9").strip()
            if ar in ("16:9", "9:16", "1:1", "4:3", "3:4"):
                payload["aspect_ratio"] = ar

        if progress_cb:
            progress_cb(20, f"正在提交腾讯云混元视频任务 ({req.model_id})")
        t0 = time.time()
        resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"腾讯云混元视频提交失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        task_id = body.get("task_id")
        if not task_id:
            raise RuntimeError(f"腾讯云混元视频未返回 task_id: {str(body)[:300]}")

        poll_url = f"{base_url}/wand/hunyuan-video/tasks/{task_id}"
        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(poll_url, headers=self._headers(), proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"腾讯云混元视频轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            status = str(pdata.get("status") or "").lower()
            if status == "succeeded":
                videos = pdata.get("videos") or []
                dl_url = videos[0].get("url") if videos and isinstance(videos[0], dict) else None
                if not dl_url:
                    raise RuntimeError(f"腾讯云混元视频成功但未返回地址: {str(pdata)[:300]}")
                content, mime = download_binary(dl_url, proxies=self.proxies)
                return GenerationResult(
                    media_type="video",
                    content_bytes=content,
                    mime_type=mime if "video" in mime else "video/mp4",
                    endpoint_url=url,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"Tencent TokenHub video {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if status in ("failed", "cancelled", "canceled"):
                raise RuntimeError(f"腾讯云混元视频失败: {str(pdata.get('error') or pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"腾讯云混元视频渲染中 ({status or 'running'})")
        raise TimeoutError(f"腾讯云混元视频任务超时 ({timeout_sec}s)")


class RunwayAdapter(BaseProviderAdapter):
    """Runway ML official API adapter (Gen-4 / Gen-3 Alpha)."""

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置 Runway API Key")
        return {
            "Authorization": f"Bearer {api_key}",
            "X-Runway-Version": "2024-11-06",
            "Content-Type": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        is_image = model_meta.get("media_type") == "image" or req.mode in ("text2image", "image_edit", "ecommerce")
        ratio = ASPECT_TO_RUNWAY_RATIO.get(req.aspect_ratio, "1280:720")
        if is_image:
            ep = f"{base_url}/text_to_image"
            payload: Dict[str, Any] = {
                "model": req.model_id,
                "promptText": req.prompt,
                "ratio": ratio,
            }
            if req.reference_images:
                payload["referenceImages"] = [
                    {"uri": read_file_as_data_uri(p), "tag": f"ref{i+1}"}
                    for i, p in enumerate(req.reference_images[:3])
                ]
            media_kind = "image"
        elif req.reference_images:
            ep = f"{base_url}/image_to_video"
            payload = {
                "model": req.model_id,
                "promptImage": read_file_as_data_uri(req.reference_images[0]),
                "promptText": req.prompt,
                "ratio": ratio,
                "duration": 10 if (req.duration_sec or 5) >= 8 else 5,
            }
            media_kind = "video"
        else:
            ep = f"{base_url}/text_to_video"
            payload = {
                "model": req.model_id,
                "promptText": req.prompt,
                "ratio": ratio,
                "duration": 10 if (req.duration_sec or 5) >= 8 else 5,
            }
            media_kind = "video"

        if progress_cb:
            progress_cb(20, "正在提交 Runway 任务")
        t0 = time.time()
        resp = requests.post(ep, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Runway 提交失败 ({resp.status_code}): {resp.text[:400]}")
        task_id = (resp.json() or {}).get("id")
        if not task_id:
            raise RuntimeError(f"Runway 未返回任务 ID: {resp.text[:300]}")

        poll_url = f"{base_url}/tasks/{task_id}"
        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(poll_url, headers=self._headers(), proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"Runway 轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            status = str(pdata.get("status") or "").upper()
            if status == "SUCCEEDED":
                outputs = pdata.get("output") or []
                out_url = outputs[0] if isinstance(outputs, list) and outputs else None
                if not out_url:
                    raise RuntimeError(f"Runway 任务完成但未返回输出链接: {str(pdata)[:300]}")
                content, mime = download_binary(out_url, proxies=self.proxies)
                return GenerationResult(
                    media_type=media_kind,
                    content_bytes=content,
                    mime_type=mime,
                    endpoint_url=ep,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"Runway {media_kind} task {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if status in ("FAILED", "CANCELLED"):
                raise RuntimeError(f"Runway 生成失败: {pdata.get('failure') or str(pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"Runway 渲染中 ({status})")
        raise TimeoutError(f"Runway 任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        self._headers()
        return {"ok": True, "status": 200, "message": "Runway API Key 已就绪"}


class ViduAdapter(BaseProviderAdapter):
    """Shengshu Vidu v2 official API adapter."""

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置 Vidu API Key")
        return {
            "Authorization": f"Token {api_key}",
            "Content-Type": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        if req.last_frame_image and req.reference_images:
            ep = f"{base_url}/start-end2video"
            payload: Dict[str, Any] = {
                "model": req.model_id,
                "images": [read_file_as_data_uri(req.reference_images[0]), read_file_as_data_uri(req.last_frame_image)],
                "prompt": req.prompt,
                "duration": int(req.duration_sec or 5),
            }
        elif len(req.reference_images) > 1:
            ep = f"{base_url}/reference2video"
            payload = {
                "model": req.model_id,
                "images": [read_file_as_data_uri(p) for p in req.reference_images[:7]],
                "prompt": req.prompt,
                "duration": int(req.duration_sec or 5),
                "aspect_ratio": req.aspect_ratio or "16:9",
            }
        elif len(req.reference_images) == 1:
            ep = f"{base_url}/img2video"
            payload = {
                "model": req.model_id,
                "images": [read_file_as_data_uri(req.reference_images[0])],
                "prompt": req.prompt,
                "duration": int(req.duration_sec or 5),
            }
        else:
            ep = f"{base_url}/text2video"
            payload = {
                "model": req.model_id,
                "prompt": req.prompt,
                "duration": int(req.duration_sec or 5),
                "aspect_ratio": req.aspect_ratio or "16:9",
            }
        if req.resolution:
            r_low = str(req.resolution).strip().lower()
            if r_low in ("540p", "720p", "1080p"):
                payload["resolution"] = r_low

        if progress_cb:
            progress_cb(20, "正在提交 Vidu 视频任务")
        t0 = time.time()
        resp = requests.post(ep, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Vidu 提交失败 ({resp.status_code}): {resp.text[:400]}")
        task_id = (resp.json() or {}).get("task_id")
        if not task_id:
            raise RuntimeError(f"Vidu 未返回 task_id: {resp.text[:300]}")

        poll_url = f"{base_url}/tasks/{task_id}/creations"
        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(poll_url, headers=self._headers(), proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"Vidu 轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            state = str(pdata.get("state") or "").lower()
            if state == "success":
                creations = pdata.get("creations") or []
                vid_url = (creations[0] if creations else {}).get("url")
                if not vid_url:
                    raise RuntimeError(f"Vidu 任务成功但未返回视频地址: {str(pdata)[:300]}")
                content, mime = download_binary(vid_url, proxies=self.proxies)
                return GenerationResult(
                    media_type="video",
                    content_bytes=content,
                    mime_type=mime if "video" in mime else "video/mp4",
                    endpoint_url=ep,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"Vidu task {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if state == "failed":
                raise RuntimeError(f"Vidu 生成失败: {pdata.get('err_code') or str(pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"Vidu 渲染中 ({state or 'processing'})")
        raise TimeoutError(f"Vidu 任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        self._headers()
        return {"ok": True, "status": 200, "message": "Vidu API Key 已就绪"}


class BFLFluxAdapter(BaseProviderAdapter):
    """Black Forest Labs (FLUX / Kontext) official API adapter."""

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置 Black Forest Labs API Key")
        return {
            "x-key": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 3,
        timeout_sec: int = 300,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        ep = f"{base_url}/{req.model_id}"
        payload: Dict[str, Any] = {
            "prompt": req.prompt,
            "aspect_ratio": req.aspect_ratio or "1:1",
            "output_format": "png",
        }
        if req.reference_images:
            b64, _ = read_file_as_base64(req.reference_images[0])
            payload["input_image"] = b64
            for idx, extra in enumerate(req.reference_images[1:4], start=2):
                eb64, _ = read_file_as_base64(extra)
                payload[f"input_image_{idx}"] = eb64

        if progress_cb:
            progress_cb(25, "正在提交 FLUX 图像生成任务")
        t0 = time.time()
        resp = requests.post(ep, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"BFL FLUX 提交失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        task_id = body.get("id")
        poll_url = body.get("polling_url") or f"{base_url}/get_result"

        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(min(poll_interval, 3))
            step += 1
            params = None if body.get("polling_url") else {"id": task_id}
            pr = requests.get(poll_url, headers=self._headers(), params=params, proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"BFL FLUX 轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            status = str(pdata.get("status") or "")
            if status == "Ready":
                sample_url = (pdata.get("result") or {}).get("sample")
                if not sample_url:
                    raise RuntimeError(f"BFL FLUX 完成但未返回图像链接: {str(pdata)[:300]}")
                content, mime = download_binary(sample_url, proxies=self.proxies)
                return GenerationResult(
                    media_type="image",
                    content_bytes=content,
                    mime_type=mime,
                    endpoint_url=ep,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"BFL FLUX task {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if status in ("Error", "Request Moderated", "Content Moderated", "Task not found"):
                raise RuntimeError(f"BFL FLUX 生成失败 ({status}): {str(pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 30 + step * 8), f"FLUX 图像生成中 ({status or 'Pending'})")
        raise TimeoutError(f"BFL FLUX 任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        self._headers()
        return {"ok": True, "status": 200, "message": "Black Forest Labs API Key 已就绪"}


class LumaAdapter(BaseProviderAdapter):
    """Luma Labs Dream Machine (Ray 2 / Photon) native adapter."""

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置 Luma API Key")
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        is_image = model_meta.get("media_type") == "image" or req.mode in ("text2image", "image_edit", "ecommerce")
        if is_image:
            ep = f"{base_url}/generations/image"
            payload: Dict[str, Any] = {
                "model": req.model_id,
                "prompt": req.prompt,
                "aspect_ratio": req.aspect_ratio or "1:1",
            }
            media_kind = "image"
        else:
            ep = f"{base_url}/generations"
            payload = {
                "model": req.model_id,
                "prompt": req.prompt,
                "aspect_ratio": req.aspect_ratio or "16:9",
                "duration": f"{int(req.duration_sec or 5)}s",
            }
            if req.resolution:
                r_low = str(req.resolution).strip().lower()
                if r_low in ("540p", "720p", "1080p", "4k"):
                    payload["resolution"] = r_low
            keyframes: Dict[str, Any] = {}
            if req.reference_images:
                keyframes["frame0"] = {"type": "image", "url": read_file_as_data_uri(req.reference_images[0])}
            if req.last_frame_image:
                keyframes["frame1"] = {"type": "image", "url": read_file_as_data_uri(req.last_frame_image)}
            if keyframes:
                payload["keyframes"] = keyframes
            media_kind = "video"

        if progress_cb:
            progress_cb(20, "正在提交 Luma Dream Machine 任务")
        t0 = time.time()
        resp = requests.post(ep, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Luma 提交失败 ({resp.status_code}): {resp.text[:400]}")
        gen_id = (resp.json() or {}).get("id")
        if not gen_id:
            raise RuntimeError(f"Luma 未返回任务 ID: {resp.text[:300]}")

        poll_url = f"{base_url}/generations/{gen_id}"
        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(poll_url, headers=self._headers(), proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"Luma 轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            state = str(pdata.get("state") or "").lower()
            if state == "completed":
                assets = pdata.get("assets") or {}
                out_url = assets.get("image") if media_kind == "image" else assets.get("video")
                if not out_url:
                    raise RuntimeError(f"Luma 任务完成但未返回资源链接: {str(pdata)[:300]}")
                content, mime = download_binary(out_url, proxies=self.proxies)
                return GenerationResult(
                    media_type=media_kind,
                    content_bytes=content,
                    mime_type=mime,
                    endpoint_url=ep,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"Luma {media_kind} task {gen_id} succeeded",
                    raw_metadata={"remote_task_id": gen_id},
                )
            if state == "failed":
                raise RuntimeError(f"Luma 生成失败: {pdata.get('failure_reason') or str(pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"Luma 渲染中 ({state or 'dreaming'})")
        raise TimeoutError(f"Luma 任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        self._headers()
        return {"ok": True, "status": 200, "message": "Luma API Key 已就绪"}


class MidjourneyProxyAdapter(BaseProviderAdapter):
    """Midjourney Proxy (standard /mj/submit/imagine + /mj/task/{id}/fetch) adapter."""

    def _headers(self) -> Dict[str, str]:
        api_key = (self.credentials.get("api_key") or "").strip()
        if not api_key:
            raise RuntimeError("请先配置 Midjourney Proxy API Key / Secret")
        return {
            "Authorization": f"Bearer {api_key}",
            "mj-api-secret": api_key,
            "Content-Type": "application/json",
        }

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 4,
        timeout_sec: int = 480,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        if not base_url or "{" in base_url:
            raise RuntimeError("请先填写 Midjourney Proxy 网关地址 (Custom Base URL)")
        ep = f"{base_url}/mj/submit/imagine"
        prompt = req.prompt
        if req.aspect_ratio and "--ar" not in prompt:
            prompt = f"{prompt} --ar {req.aspect_ratio}"
        payload: Dict[str, Any] = {
            "prompt": prompt,
            "base64Array": [read_file_as_data_uri(p) for p in req.reference_images[:4]],
        }
        if progress_cb:
            progress_cb(20, "正在提交 Midjourney 绘图任务")
        t0 = time.time()
        resp = requests.post(ep, headers=self._headers(), json=payload, proxies=self.proxies, timeout=90)
        ttft_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            raise RuntimeError(f"Midjourney 提交失败 ({resp.status_code}): {resp.text[:400]}")
        body = resp.json()
        task_id = body.get("result")
        if not task_id:
            raise RuntimeError(f"Midjourney 未返回任务 ID: {str(body)[:300]}")

        poll_url = f"{base_url}/mj/task/{task_id}/fetch"
        deadline = time.time() + timeout_sec
        step = 0
        while time.time() < deadline:
            time.sleep(poll_interval)
            step += 1
            pr = requests.get(poll_url, headers=self._headers(), proxies=self.proxies, timeout=60)
            if pr.status_code >= 400:
                raise RuntimeError(f"Midjourney 轮询失败 ({pr.status_code}): {pr.text[:300]}")
            pdata = pr.json()
            status = str(pdata.get("status") or "").upper()
            if status == "SUCCESS":
                img_url = pdata.get("imageUrl")
                if not img_url:
                    raise RuntimeError(f"Midjourney 完成但未返回图片链接: {str(pdata)[:300]}")
                content, mime = download_binary(img_url, proxies=self.proxies)
                return GenerationResult(
                    media_type="image",
                    content_bytes=content,
                    mime_type=mime,
                    endpoint_url=ep,
                    http_status=200,
                    ttft_ms=ttft_ms,
                    response_summary=f"Midjourney task {task_id} succeeded",
                    raw_metadata={"remote_task_id": task_id},
                )
            if status == "FAILURE":
                raise RuntimeError(f"Midjourney 生成失败: {pdata.get('failReason') or str(pdata)[:300]}")
            if progress_cb:
                progress_cb(min(90, 25 + step * 5), f"Midjourney 渲染中 ({pdata.get('progress') or status})")
        raise TimeoutError(f"Midjourney 任务超时 ({timeout_sec}s)")

    def test_connection(self) -> Dict[str, Any]:
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        if not base_url or "{" in base_url:
            return {"ok": False, "status": 400, "message": "请先填写 Midjourney Proxy 网关地址"}
        self._headers()
        return {"ok": True, "status": 200, "message": "Midjourney Proxy 配置已就绪"}
