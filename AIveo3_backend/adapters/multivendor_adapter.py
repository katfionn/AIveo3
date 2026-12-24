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
    """MiniMax Hailuo native video & image adapter."""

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
        base_url = provider_registry.resolve_base_url(self.variant, self.credentials)
        is_image = model_meta.get("media_type") == "image" or req.mode in ("text2image", "image_edit", "ecommerce")
        if is_image:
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
                    {"type": "character", "image_file": read_file_as_data_uri(p)}
                    for p in req.reference_images[:3]
                ]
            if progress_cb:
                progress_cb(30, "正在调用 MiniMax 图像生成")
            t0 = time.time()
            resp = requests.post(url, headers=self._headers(), json=payload, proxies=self.proxies, timeout=120)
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

        url = f"{base_url}/video_generation"
        payload = {
            "model": req.model_id,
            "prompt": req.prompt,
            "duration": int(req.duration_sec or 6),
        }
        if req.reference_images:
            payload["first_frame_image"] = read_file_as_data_uri(req.reference_images[0])
        if req.last_frame_image:
            payload["last_frame_image"] = read_file_as_data_uri(req.last_frame_image)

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

    def test_connection(self) -> Dict[str, Any]:
        self._headers()
        return {"ok": True, "status": 200, "message": "MiniMax API Key 已就绪"}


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
        if len(req.reference_images) > 1:
            ep = f"{base_url}/reference2video"
            payload: Dict[str, Any] = {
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
