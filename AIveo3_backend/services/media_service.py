"""Media asset persistence, programmatic thumbnail compression, and WebDAV threshold offloading."""

import os
import posixpath
import subprocess
import uuid
from typing import Any, Dict, Optional, Tuple

from PIL import Image, ImageDraw

import db
from services.webdav_client import WebDAVClient


def _data_dirs() -> Dict[str, str]:
    base = os.getenv("AIVEO3_DATA_DIR", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data"))
    dirs = {
        "base": base,
        "media": os.path.join(base, "media"),
        "thumbs": os.path.join(base, "thumbnails"),
        "cache": os.path.join(base, "webdav_cache"),
    }
    for d in dirs.values():
        os.makedirs(d, exist_ok=True)
    return dirs


def _generate_image_thumbnail(src_path: str, thumb_path: str, max_width: int = 480, quality: int = 76) -> Tuple[int, int]:
    with Image.open(src_path) as img:
        orig_w, orig_h = img.size
        rgb = img.convert("RGB")
        if orig_w > max_width:
            ratio = max_width / float(orig_w)
            rgb = rgb.resize((max_width, max(1, int(orig_h * ratio))), Image.Resampling.LANCZOS)
        rgb.save(thumb_path, format="WEBP", quality=quality, method=4)
        return orig_w, orig_h


def _generate_video_thumbnail(src_path: str, thumb_path: str, max_width: int = 480, quality: int = 76) -> Tuple[Optional[int], Optional[int], Optional[float]]:
    temp_frame = thumb_path + ".frame.jpg"
    width, height, duration = None, None, None
    try:
        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height:format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                src_path,
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if probe.returncode == 0:
            lines = [ln.strip() for ln in probe.stdout.splitlines() if ln.strip()]
            if len(lines) >= 2 and lines[0].isdigit() and lines[1].isdigit():
                width, height = int(lines[0]), int(lines[1])
            if len(lines) >= 3:
                try:
                    duration = round(float(lines[2]), 2)
                except ValueError:
                    pass

        res = subprocess.run(
            ["ffmpeg", "-y", "-ss", "00:00:00.5", "-i", src_path, "-vframes", "1", "-q:v", "3", temp_frame],
            capture_output=True,
            timeout=25,
        )
        if res.returncode != 0 or not os.path.exists(temp_frame):
            subprocess.run(
                ["ffmpeg", "-y", "-i", src_path, "-vframes", "1", "-q:v", "3", temp_frame],
                capture_output=True,
                timeout=25,
            )
        if os.path.exists(temp_frame):
            w, h = _generate_image_thumbnail(temp_frame, thumb_path, max_width=max_width, quality=quality)
            width = width or w
            height = height or h
            os.remove(temp_frame)
            return width, height, duration
    except Exception:
        if os.path.exists(temp_frame):
            try:
                os.remove(temp_frame)
            except OSError:
                pass

    img = Image.new("RGB", (480, 270), color=(15, 23, 42))
    draw = ImageDraw.Draw(img)
    draw.rectangle([16, 16, 464, 254], outline=(59, 130, 246), width=2)
    draw.polygon([(215, 105), (215, 165), (275, 135)], fill=(96, 165, 250))
    img.save(thumb_path, format="WEBP", quality=quality)
    return width or 1280, height or 720, duration


def save_media_bytes(
    user_id: str,
    content: bytes,
    media_type: str,
    mime_type: str,
    ext: Optional[str] = None,
    session_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Save binary media, generate compressed WebP thumbnail, and offload to WebDAV if >= threshold."""
    dirs = _data_dirs()
    media_id = str(uuid.uuid4())
    if not ext:
        ext = {
            "video/mp4": ".mp4",
            "video/webm": ".webm",
            "image/png": ".png",
            "image/jpeg": ".jpg",
            "image/webp": ".webp",
            "audio/mpeg": ".mp3",
            "audio/wav": ".wav",
        }.get(mime_type, ".mp4" if media_type == "video" else ".png")
    if not ext.startswith("."):
        ext = "." + ext

    filename = f"{media_id}{ext}"
    local_path = os.path.join(dirs["media"], filename)
    with open(local_path, "wb") as f:
        f.write(content)
    size_bytes = len(content)

    general_cfg = db.get_setting("general")
    max_w = int(general_cfg.get("thumbnail_max_width", 480))
    quality = int(general_cfg.get("thumbnail_quality", 76))

    thumb_filename = f"{media_id}.webp"
    thumb_path = os.path.join(dirs["thumbs"], thumb_filename)
    width, height, duration_sec = None, None, None

    if media_type == "image":
        try:
            width, height = _generate_image_thumbnail(local_path, thumb_path, max_width=max_w, quality=quality)
        except Exception:
            thumb_path = None
    elif media_type == "video":
        width, height, duration_sec = _generate_video_thumbnail(
            local_path, thumb_path, max_width=max_w, quality=quality
        )
    else:
        thumb_path = None

    storage_type = "local"
    webdav_path = None

    webdav_cfg = db.get_setting("webdav")
    threshold_bytes = float(webdav_cfg.get("threshold_mb", 10.0)) * 1024 * 1024
    if webdav_cfg.get("enabled") and webdav_cfg.get("url") and size_bytes >= threshold_bytes:
        try:
            client = WebDAVClient(
                base_url=webdav_cfg["url"],
                username=webdav_cfg.get("username", ""),
                password=webdav_cfg.get("password", ""),
            )
            remote_dir = (webdav_cfg.get("remote_dir") or "/aiveo3_media").strip()
            remote_target = posixpath.join(remote_dir, media_type, filename)
            client.upload_file(local_path, remote_target, mime_type=mime_type)
            storage_type = "webdav"
            webdav_path = remote_target
            if webdav_cfg.get("delete_local_after_upload", True):
                try:
                    os.remove(local_path)
                    local_path = None
                except OSError:
                    pass
        except Exception as exc:
            print(f"[AIVeo3] WebDAV offload failed for {media_id}, keeping local copy: {exc}")

    now = db.utc_now_iso()
    with db.db_session() as conn:
        conn.execute(
            """
            INSERT INTO media_assets (
                id, user_id, session_id, media_type, filename, mime_type, size_bytes,
                local_path, thumb_path, storage_type, webdav_path, width, height, duration_sec, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                media_id,
                user_id,
                session_id,
                media_type,
                filename,
                mime_type,
                size_bytes,
                local_path,
                thumb_path,
                storage_type,
                webdav_path,
                width,
                height,
                duration_sec,
                now,
            ),
        )

    return format_media_record(get_media_record(media_id))


def get_media_record(media_id: str) -> Optional[Dict[str, Any]]:
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM media_assets WHERE id = ?", (media_id,)).fetchone()
    return dict(row) if row else None


def format_media_record(rec: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not rec:
        return None
    return {
        "id": rec["id"],
        "media_type": rec["media_type"],
        "filename": rec["filename"],
        "mime_type": rec["mime_type"],
        "size_bytes": rec["size_bytes"],
        "storage_type": rec["storage_type"],
        "width": rec["width"],
        "height": rec["height"],
        "duration_sec": rec["duration_sec"],
        "thumb_url": f"/api/media/{rec['id']}/thumb" if rec.get("thumb_path") else None,
        "file_url": f"/api/media/{rec['id']}/file",
        "created_at": rec["created_at"],
    }


def ensure_local_file(media_id: str) -> Tuple[str, Dict[str, Any]]:
    """Ensure the full original asset is available locally, transparently pulling from WebDAV if offloaded."""
    rec = get_media_record(media_id)
    if not rec:
        raise FileNotFoundError(f"Media asset not found: {media_id}")

    if rec.get("local_path") and os.path.exists(rec["local_path"]):
        return rec["local_path"], rec

    if rec.get("storage_type") == "webdav" and rec.get("webdav_path"):
        dirs = _data_dirs()
        cached_path = os.path.join(dirs["cache"], rec["filename"])
        if os.path.exists(cached_path):
            return cached_path, rec

        webdav_cfg = db.get_setting("webdav")
        if not webdav_cfg.get("url"):
            raise RuntimeError("WebDAV 配置缺失，无法拉取远端文件")
        client = WebDAVClient(
            base_url=webdav_cfg["url"],
            username=webdav_cfg.get("username", ""),
            password=webdav_cfg.get("password", ""),
        )
        client.download_file(rec["webdav_path"], cached_path)
        return cached_path, rec

    raise FileNotFoundError(f"Media file missing on disk and no WebDAV path recorded: {media_id}")
