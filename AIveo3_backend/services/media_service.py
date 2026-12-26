import hashlib
"""Media asset persistence, static WebP thumbnails, WebDAV offloading, and 512 Kbps HLS fMP4 streaming."""

import os
import posixpath
import shutil
import subprocess
import threading
import uuid
from typing import Any, Dict, Optional, Tuple

from PIL import Image, ImageDraw

import db
from services.webdav_client import WebDAVClient

_HLS_LOCKS_GUARD = threading.Lock()
_HLS_LOCKS: Dict[str, threading.Lock] = {}


def _get_hls_lock(media_id: str) -> threading.Lock:
    with _HLS_LOCKS_GUARD:
        lock = _HLS_LOCKS.get(media_id)
        if lock is None:
            lock = threading.Lock()
            _HLS_LOCKS[media_id] = lock
        return lock


def _data_dirs() -> Dict[str, str]:
    base = os.getenv("AIVEO3_DATA_DIR", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data"))
    dirs = {
        "base": base,
        "media": os.path.join(base, "media"),
        "thumbs": os.path.join(base, "thumbnails"),
        "cache": os.path.join(base, "webdav_cache"),
        "hls": os.path.join(base, "hls"),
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
                "-v", "error",
                "-select_streams", "v:0",
                "-show_entries", "stream=width,height:format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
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

        # Extract static first frame (0.2s, fallback to 0s) as compressed single WebP
        res = subprocess.run(
            ["ffmpeg", "-y", "-ss", "00:00:00.2", "-i", src_path, "-vframes", "1", "-q:v", "3", temp_frame],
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


def transcode_to_hls_512k(src_path: str, out_dir: str) -> bool:
    """Transcode a video into a 512 Kbps segmented fMP4 HLS stream without touching the original file.

    Encoding profile:
    - Video: H.264 Main@L3.1, yuv420p, 448k target / 512k maxrate / 1024k bufsize, GOP=48 (2s @ 24fps)
    - Audio: AAC-LC 64k stereo (if audio stream present)
    - Container: HLS fMP4 (init.mp4 + 2-second seg_XXX.m4s segments + index.m3u8 VOD playlist)
    """
    os.makedirs(out_dir, exist_ok=True)
    playlist_path = os.path.join(out_dir, "index.m3u8")
    seg_pattern = os.path.join(out_dir, "seg_%03d.m4s")
    cmd = [
        "ffmpeg", "-y",
        "-i", src_path,
        "-c:v", "libx264",
        "-profile:v", "main",
        "-level:v", "3.1",
        "-pix_fmt", "yuv420p",
        "-preset", "veryfast",
        "-b:v", "448k",
        "-maxrate", "512k",
        "-bufsize", "1024k",
        "-g", "48",
        "-keyint_min", "48",
        "-sc_threshold", "0",
        "-vf", "scale='min(1280,iw)':-2",
        "-c:a", "aac",
        "-b:a", "64k",
        "-ac", "2",
        "-f", "hls",
        "-hls_time", "2",
        "-hls_playlist_type", "vod",
        "-hls_segment_type", "fmp4",
        "-hls_fmp4_init_filename", "init.mp4",
        "-hls_segment_filename", seg_pattern,
        playlist_path,
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, timeout=180)
        return res.returncode == 0 and os.path.exists(playlist_path)
    except Exception:
        return False


def ensure_hls_stream(media_id: str) -> Tuple[str, Dict[str, Any]]:
    """Ensure 512 Kbps HLS fMP4 directory exists for a video asset (on-demand or pre-transcoded)."""
    rec = get_media_record(media_id)
    if not rec:
        raise FileNotFoundError(f"Media asset not found: {media_id}")
    if rec.get("media_type") != "video":
        raise ValueError("Only video assets support HLS streaming")

    dirs = _data_dirs()
    hls_dir = rec.get("hls_dir") or os.path.join(dirs["hls"], media_id)
    playlist_path = os.path.join(hls_dir, "index.m3u8")
    if os.path.exists(playlist_path):
        return hls_dir, rec

    lock = _get_hls_lock(media_id)
    with lock:
        if os.path.exists(playlist_path):
            return hls_dir, rec
        local_path, rec = ensure_local_file(media_id)
        ok = transcode_to_hls_512k(local_path, hls_dir)
        status = "ready" if ok else "failed"
        with db.db_session() as conn:
            conn.execute(
                "UPDATE media_assets SET hls_dir = ?, hls_status = ? WHERE id = ?",
                (hls_dir if ok else None, status, media_id),
            )
        if not ok:
            raise RuntimeError("视频 512Kbps 分段流转码失败")
        rec["hls_dir"] = hls_dir
        rec["hls_status"] = "ready"
        return hls_dir, rec


def _transcode_hls_background(media_id: str) -> None:
    try:
        ensure_hls_stream(media_id)
    except Exception:
        pass


def save_media_bytes(
    user_id: str,
    content: bytes,
    media_type: str,
    mime_type: str,
    ext: Optional[str] = None,
    session_id: Optional[str] = None,
    asset_source: str = "generated",
    original_filename: Optional[str] = None,
) -> Dict[str, Any]:
    """Save binary media uncompressed, generate static WebP thumbnail, offload to WebDAV if >= threshold.

    asset_source: 'generated' (AI output) | 'attachment' (user uploaded file, stored uncompressed).
    """
    dirs = _data_dirs()
    safe_source = "attachment" if asset_source == "attachment" else "generated"
    sha1_hex = hashlib.sha1(content).hexdigest()

    # SHA-1 deduplication for uploaded local attachments: reuse existing asset & preserve its original created_at
    if safe_source == "attachment":
        with db.db_session() as conn:
            dup_row = conn.execute(
                """
                SELECT * FROM media_assets
                WHERE user_id = ? AND sha1 = ? AND media_type = ?
                ORDER BY created_at ASC LIMIT 1
                """,
                (user_id, sha1_hex, media_type),
            ).fetchone()
        if dup_row:
            dup_dict = dict(dup_row)
            local_ok = bool(dup_dict.get("local_path") and os.path.exists(dup_dict["local_path"]))
            webdav_ok = bool(dup_dict.get("storage_type") == "webdav" and dup_dict.get("webdav_path"))
            if local_ok or webdav_ok:
                formatted = format_media_record(dup_dict)
                if formatted:
                    formatted["deduplicated"] = True
                    return formatted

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
            sub_dir = "attachments" if safe_source == "attachment" else media_type
            remote_target = posixpath.join(remote_dir, sub_dir, filename)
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
    display_filename = (original_filename or filename).strip()[:180]
    with db.db_session() as conn:
        conn.execute(
            """
            INSERT INTO media_assets (
                id, user_id, session_id, media_type, asset_source, filename, mime_type, size_bytes,
                local_path, thumb_path, storage_type, webdav_path, width, height, duration_sec, sha1, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                media_id,
                user_id,
                session_id,
                media_type,
                safe_source,
                display_filename,
                mime_type,
                size_bytes,
                local_path,
                thumb_path,
                storage_type,
                webdav_path,
                width,
                height,
                duration_sec,
                sha1_hex,
                now,
            ),
        )

    # Pre-transcode 512 Kbps HLS fMP4 stream in background for videos (keeps original file untouched)
    if media_type == "video" and os.getenv("AIVEO3_DISABLE_BG_HLS", "0") != "1":
        threading.Thread(target=_transcode_hls_background, args=(media_id,), daemon=True).start()

    return format_media_record(get_media_record(media_id))


def get_media_record(media_id: str) -> Optional[Dict[str, Any]]:
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM media_assets WHERE id = ?", (media_id,)).fetchone()
    return dict(row) if row else None


def format_media_record(rec: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not rec:
        return None
    is_video = rec["media_type"] == "video"
    return {
        "id": rec["id"],
        "media_type": rec["media_type"],
        "asset_source": rec.get("asset_source") or "generated",
        "filename": rec["filename"],
        "mime_type": rec["mime_type"],
        "size_bytes": rec["size_bytes"],
        "storage_type": rec["storage_type"],
        "width": rec["width"],
        "height": rec["height"],
        "duration_sec": rec["duration_sec"],
        "thumb_url": f"/api/media/{rec['id']}/thumb" if rec.get("thumb_path") else None,
        "file_url": f"/api/media/{rec['id']}/file",
        "hls_url": f"/api/media/{rec['id']}/hls/index.m3u8" if is_video else None,
        "hls_status": rec.get("hls_status") or "",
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
        ext = os.path.splitext(rec.get("filename") or "")[1] or ".bin"
        cached_path = os.path.join(dirs["cache"], f"{media_id}{ext}")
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

    raise FileNotFoundError(f"Local media file missing for asset: {media_id}")


def delete_media_files(rec: Dict[str, Any]) -> None:
    """Delete local file, thumbnail, and HLS directory if present."""
    for p in (rec.get("local_path"), rec.get("thumb_path")):
        if p and os.path.exists(p):
            try:
                os.remove(p)
            except OSError:
                pass
    hls_dir = rec.get("hls_dir")
    if hls_dir and os.path.isdir(hls_dir):
        shutil.rmtree(hls_dir, ignore_errors=True)
