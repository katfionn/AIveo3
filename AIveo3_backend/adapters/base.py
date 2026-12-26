"""Base classes and shared utilities for dynamic AI provider adapters."""

import base64
import mimetypes
import os
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Tuple

import requests


@dataclass
class GenerationRequest:
    mode: str
    model_id: str
    prompt: str
    negative_prompt: str = ""
    aspect_ratio: str = "16:9"
    duration_sec: int = 5
    resolution: str = ""
    reference_images: List[str] = field(default_factory=list)
    source_video_path: Optional[str] = None
    last_frame_image: Optional[str] = None
    mask_image_path: Optional[str] = None
    extra_params: Dict[str, Any] = field(default_factory=dict)


@dataclass
class GenerationResult:
    media_type: str  # "video", "image", or "text"
    content_bytes: bytes = b""
    mime_type: str = "text/plain"
    endpoint_url: str = ""
    http_status: int = 200
    ttft_ms: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    response_summary: str = ""
    text_content: str = ""
    raw_metadata: Dict[str, Any] = field(default_factory=dict)


def read_file_as_base64(filepath: str) -> Tuple[str, str]:
    mime, _ = mimetypes.guess_type(filepath)
    if not mime:
        ext = os.path.splitext(filepath)[1].lower()
        mime = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".webp": "image/webp",
            ".mp4": "video/mp4",
            ".webm": "video/webm",
        }.get(ext, "application/octet-stream")
    with open(filepath, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    return b64, mime


def read_file_as_data_uri(filepath: str) -> str:
    b64, mime = read_file_as_base64(filepath)
    return f"data:{mime};base64,{b64}"



def read_image_as_normalized_data_uri(
    filepath: str,
    allowed_mimes: Tuple[str, ...] = ("image/png", "image/jpeg"),
) -> str:
    """Read an image file as a clean data URI, transcoding exotic/unknown formats to PNG via Pillow."""
    b64, mime = read_file_as_base64(filepath)
    if mime in allowed_mimes:
        return f"data:{mime};base64,{b64}"
    try:
        import io
        from PIL import Image
        with Image.open(filepath) as img:
            out_buf = io.BytesIO()
            if img.mode in ("RGBA", "LA", "P"):
                img.convert("RGBA").save(out_buf, format="PNG")
                out_mime = "image/png"
            else:
                img.convert("RGB").save(out_buf, format="JPEG", quality=94)
                out_mime = "image/jpeg"
            out_b64 = base64.b64encode(out_buf.getvalue()).decode("ascii")
            return f"data:{out_mime};base64,{out_b64}"
    except Exception:
        safe_mime = mime if mime.startswith("image/") else "image/png"
        return f"data:{safe_mime};base64,{b64}"


def probe_media_dimensions(filepath: str) -> Tuple[Optional[int], Optional[int]]:
    """Return (width, height) for a local image or video file."""
    if not filepath or not os.path.exists(filepath):
        return None, None
    try:
        from PIL import Image
        with Image.open(filepath) as img:
            w, h = img.size
            if w > 0 and h > 0:
                return int(w), int(h)
    except Exception:
        pass
    try:
        import subprocess
        res = subprocess.run(
            [
                "ffprobe", "-v", "error", "-select_streams", "v:0",
                "-show_entries", "stream=width,height",
                "-of", "default=noprint_wrappers=1:nokey=1", filepath,
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if res.returncode == 0:
            lines = [ln.strip() for ln in res.stdout.splitlines() if ln.strip().isdigit()]
            if len(lines) >= 2:
                return int(lines[0]), int(lines[1])
    except Exception:
        pass
    return None, None


def match_closest_aspect_ratio(
    width: Optional[int],
    height: Optional[int],
    allowed_ratios: Optional[List[str]] = None,
    fallback: str = "16:9",
) -> str:
    """Match (width, height) to the closest aspect ratio string in allowed_ratios."""
    if not width or not height or width <= 0 or height <= 0:
        return fallback
    target = float(width) / float(height)
    candidates = [r for r in (allowed_ratios or ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "4:5", "21:9"]) if ":" in str(r)]
    if not candidates:
        return fallback
    best_r = fallback
    best_diff = 1e9
    for r in candidates:
        try:
            a, b = str(r).split(":", 1)
            val = float(a) / float(b)
            diff = abs(val - target)
            if diff < best_diff:
                best_diff = diff
                best_r = r
        except Exception:
            continue
    return best_r


def build_proxies(credentials: Dict[str, Any]) -> Optional[Dict[str, str]]:
    proxy = (credentials.get("proxy_url") or "").strip()
    if not proxy:
        return None
    return {"http": proxy, "https": proxy}


def download_binary(
    url: str,
    headers: Optional[Dict[str, str]] = None,
    proxies: Optional[Dict[str, str]] = None,
    timeout: int = 180,
    max_retries: int = 3,
) -> Tuple[bytes, str]:
    import time as _time
    last_exc: Optional[Exception] = None
    for attempt in range(max_retries):
        try:
            resp = requests.get(url, headers=headers or {}, proxies=proxies, timeout=timeout)
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_retries - 1:
                _time.sleep(1.5 * (attempt + 1))
                continue
            resp.raise_for_status()
            mime = resp.headers.get("Content-Type", "application/octet-stream").split(";")[0].strip()
            return resp.content, mime
        except requests.RequestException as exc:
            last_exc = exc
            if attempt < max_retries - 1:
                _time.sleep(1.5 * (attempt + 1))
                continue
            raise
    if last_exc:
        raise last_exc
    raise RuntimeError(f"下载远程媒体失败: {url}")


class BaseProviderAdapter:
    def __init__(self, variant: Dict[str, Any], credentials: Dict[str, Any]):
        self.variant = variant
        self.credentials = credentials
        self.proxies = build_proxies(credentials)

    def generate(
        self,
        req: GenerationRequest,
        model_meta: Dict[str, Any],
        poll_interval: int = 5,
        timeout_sec: int = 600,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> GenerationResult:
        raise NotImplementedError

    def test_connection(self) -> Dict[str, Any]:
        raise NotImplementedError
