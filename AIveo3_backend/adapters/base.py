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
) -> Tuple[bytes, str]:
    resp = requests.get(url, headers=headers or {}, proxies=proxies, timeout=timeout)
    resp.raise_for_status()
    mime = resp.headers.get("Content-Type", "application/octet-stream").split(";")[0].strip()
    return resp.content, mime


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
