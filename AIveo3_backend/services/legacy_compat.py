"""Backward-compatibility importer & normalizer for AIVeo3 v1 legacy files and older SQLite schemas.

New records are ALWAYS written in the v2.2 SQLite schema. Legacy v1 files
(`histories/history.json`, `history.json`, `logs/<task_id>/log.md`, `videos/`, `images/`)
are imported idempotently once into SQLite so old logs, media, and history remain visible.
"""

import json
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import db
from services import media_service

LEGACY_IMPORT_KEY = "legacy_v1_import_state"

MODE_MAP = {
    "文生视频": "text2video",
    "图生视频": "img2video",
    "视频编辑": "video_edit",
    "文生图": "text2image",
    "图片编辑": "image_edit",
    "tvc": "tvc",
    "ecommerce": "ecommerce",
}


def normalize_legacy_timestamp(raw: Optional[str]) -> str:
    """Convert legacy 'YYYY-MM-DD HH:MM:SS(.ffffff)' or ISO timestamps into canonical UTC ISO-8601."""
    if not raw:
        return db.utc_now_iso()
    text = str(raw).strip()
    if "T" in text and text.endswith("Z"):
        return text
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S"):
        try:
            dt = datetime.strptime(text[:26], fmt).replace(tzinfo=timezone.utc)
            return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
        except ValueError:
            continue
    return db.utc_now_iso()


def normalize_legacy_mode(raw: Optional[str]) -> str:
    if not raw:
        return "text2video"
    s = str(raw).strip()
    return MODE_MAP.get(s, MODE_MAP.get(s.lower(), s))


def normalize_legacy_status(raw: Optional[str]) -> str:
    if not raw:
        return "success"
    s = str(raw).strip().lower()
    if s in ("error", "failed", "fail", "失败", "异常"):
        return "error"
    return "success"


def parse_duration_ms(raw: Any) -> int:
    if raw is None:
        return 0
    if isinstance(raw, (int, float)):
        return int(raw) if raw > 1000 else int(raw * 1000)
    m = re.search(r"([0-9]+(?:\.[0-9]+)?)", str(raw))
    if not m:
        return 0
    val = float(m.group(1))
    if "ms" in str(raw).lower():
        return int(val)
    return int(val * 1000)


def parse_legacy_log_md(md_path: str) -> Optional[Dict[str, Any]]:
    """Parse a v1 `logs/<task_id>/log.md` file into a structured api_logs record."""
    try:
        content = open(md_path, "r", encoding="utf-8", errors="ignore").read()
    except OSError:
        return None
    if not content.strip():
        return None

    task_id_m = re.search(r"\*\*任务ID:\*\*\s*`?([a-zA-Z0-9\-]+)`?", content)
    task_id = task_id_m.group(1) if task_id_m else os.path.basename(os.path.dirname(md_path))

    start_m = re.search(r"#\s*任务开始[：:]\s*([0-9\-:\. ]+)", content)
    created_at = normalize_legacy_timestamp(start_m.group(1) if start_m else None)

    prompt_m = re.search(r"\*\*提示词:\*\*\s*(.+)", content)
    prompt = prompt_m.group(1).strip() if prompt_m else ""

    mode_m = re.search(r"\*\*模式:\*\*\s*(.+)", content)
    mode = normalize_legacy_mode(mode_m.group(1) if mode_m else "text2video")

    model_m = re.search(r'"model"\s*:\s*"([^"]+)"', content)
    model_id = model_m.group(1) if model_m else "veo-3.0-generate-preview"

    status_m = re.search(r"\*\*最终状态:\*\*\s*`?([^`\n]+)`?", content)
    status = normalize_legacy_status(status_m.group(1) if status_m else "success")

    dur_m = re.search(r"\*\*用时:\*\*\s*([0-9\.]+s?)", content)
    latency_ms = parse_duration_ms(dur_m.group(1) if dur_m else 0)

    vid_m = re.search(r"\*\*视频URL:\*\*\s*(\S+)", content)
    resp_summary = f"[旧版日志] 输出: {vid_m.group(1)}" if vid_m else "[旧版 v1 Markdown 日志导入]"

    err_m = re.search(r"(?:错误|Error|Exception)[：:]\s*(.+)", content, re.IGNORECASE)
    error_detail = err_m.group(1).strip() if (status == "error" and err_m) else None

    return {
        "id": f"legacy-log-{task_id}",
        "trace_id": f"legacy-{task_id[:8]}",
        "created_at": created_at,
        "client_ip": "127.0.0.1",
        "user_id": None,
        "username": "legacy-v1",
        "session_id": None,
        "task_id": task_id,
        "mode": mode,
        "provider": "google",
        "variant_id": "legacy_v1",
        "account_name": "旧版 v1 历史记录",
        "model_id": model_id,
        "endpoint_url": "legacy://v1/generate",
        "request_summary": prompt[:2000],
        "response_summary": resp_summary[:2000],
        "http_status": 200 if status == "success" else 500,
        "status": status,
        "latency_ms": latency_ms,
        "ttft_ms": 0,
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "estimated_cost_usd": 0.0,
        "error_detail": error_detail,
    }


def _collect_legacy_history_entries(base_dir: str) -> List[Dict[str, Any]]:
    candidates = [
        os.path.join(base_dir, "histories", "history.json"),
        os.path.join(base_dir, "history.json"),
    ]
    seen_ids = set()
    entries: List[Dict[str, Any]] = []
    for path in candidates:
        if not os.path.isfile(path):
            continue
        try:
            data = json.load(open(path, "r", encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(data, list):
            continue
        for item in data:
            if not isinstance(item, dict):
                continue
            tid = str(item.get("task_id") or uuid.uuid4())
            if tid in seen_ids:
                continue
            seen_ids.add(tid)
            entries.append(item)
    return entries


def import_legacy_v1_data(admin_user_id: Optional[str] = None, base_dir: Optional[str] = None) -> Dict[str, int]:
    """Idempotently import v1 `history.json` & `logs/*/log.md` into v2.2 SQLite tables.

    Never overwrites existing records; safe to call on every startup.
    """
    state = db.get_setting(LEGACY_IMPORT_KEY, {})
    if state.get("completed"):
        return {"imported_logs": 0, "imported_history": 0}

    root = base_dir or db.BASE_DIR
    imported_logs = 0
    imported_history = 0

    # Resolve owner user_id for legacy session/media
    owner_id = admin_user_id
    if not owner_id:
        with db.db_session() as conn:
            row = conn.execute("SELECT id FROM users ORDER BY created_at ASC LIMIT 1").fetchone()
            owner_id = row["id"] if row else None

    # 1. Import legacy logs/*/log.md into api_logs
    logs_dir = os.path.join(root, "logs")
    if os.path.isdir(logs_dir):
        with db.db_session() as conn:
            for entry in sorted(os.listdir(logs_dir)):
                md_path = os.path.join(logs_dir, entry, "log.md")
                if not os.path.isfile(md_path):
                    continue
                rec = parse_legacy_log_md(md_path)
                if not rec:
                    continue
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO api_logs (
                        id, trace_id, created_at, client_ip, user_id, username, session_id, task_id,
                        mode, provider, variant_id, account_name, model_id, endpoint_url,
                        request_summary, response_summary, http_status, status, latency_ms, ttft_ms,
                        prompt_tokens, completion_tokens, total_tokens, estimated_cost_usd, error_detail
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rec["id"], rec["trace_id"], rec["created_at"], rec["client_ip"],
                        owner_id, rec["username"], rec["session_id"], rec["task_id"],
                        rec["mode"], rec["provider"], rec["variant_id"], rec["account_name"],
                        rec["model_id"], rec["endpoint_url"], rec["request_summary"],
                        rec["response_summary"], rec["http_status"], rec["status"],
                        rec["latency_ms"], rec["ttft_ms"], rec["prompt_tokens"],
                        rec["completion_tokens"], rec["total_tokens"],
                        rec["estimated_cost_usd"], rec["error_detail"],
                    ),
                )
                if cur.rowcount > 0:
                    imported_logs += 1

    # 2. Import legacy histories/history.json into a dedicated historical session + media_assets + tasks
    hist_entries = _collect_legacy_history_entries(root)
    if hist_entries and owner_id:
        legacy_session_id = "legacy-v1-session"
        now = db.utc_now_iso()
        with db.db_session() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO sessions (
                    id, user_id, title, mode, context_summary, summarized_turn_count,
                    total_turn_count, created_at, updated_at
                ) VALUES (?, ?, ?, 'text2video', '', 0, 0, ?, ?)
                """,
                (legacy_session_id, owner_id, "旧版历史记录导入 (v1)", now, now),
            )

            # Oldest first for chronological waterfall order
            ordered = list(reversed(hist_entries))
            turn_idx = 0
            for item in ordered:
                tid = str(item.get("task_id") or uuid.uuid4())
                exists = conn.execute("SELECT 1 FROM generation_tasks WHERE id = ?", (tid,)).fetchone()
                if exists:
                    continue

                turn_idx += 1
                created_at = normalize_legacy_timestamp(item.get("start_time"))
                mode = normalize_legacy_mode(item.get("mode") or item.get("status"))
                prompt = str(item.get("prompt") or "").strip() or "(旧版历史记录)"
                dur_ms = parse_duration_ms(item.get("duration"))
                raw_status = str(item.get("status") or "")
                task_status = "failed" if normalize_legacy_status(raw_status) == "error" else "succeeded"

                # Resolve video/image file if present on disk
                media_id = None
                video_url = item.get("video_url") or ""
                image_url = item.get("image_url") or ""
                target_rel = video_url if video_url else image_url
                media_type = "video" if video_url else "image"
                if target_rel:
                    fname = os.path.basename(target_rel)
                    folder = "videos" if media_type == "video" else "images"
                    local_path = os.path.join(root, folder, fname)
                    if os.path.isfile(local_path):
                        media_id = f"legacy-media-{tid}"
                        size_bytes = os.path.getsize(local_path)
                        mime_type = "video/mp4" if media_type == "video" else "image/png"
                        thumb_path = None
                        try:
                            thumb_path = media_service.generate_thumbnail(local_path, media_type)
                        except Exception:
                            thumb_path = None
                        conn.execute(
                            """
                            INSERT OR IGNORE INTO media_assets (
                                id, user_id, session_id, media_type, filename, mime_type,
                                size_bytes, local_path, thumb_path, storage_type, created_at
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'local', ?)
                            """,
                            (
                                media_id, owner_id, legacy_session_id, media_type, fname,
                                mime_type, size_bytes, local_path, thumb_path, created_at,
                            ),
                        )

                conn.execute(
                    """
                    INSERT OR IGNORE INTO generation_tasks (
                        id, user_id, session_id, mode, provider, variant_id, account_id,
                        model_id, prompt, structured_input_json, status, progress,
                        result_media_id, started_at, finished_at, duration_ms, created_at
                    ) VALUES (?, ?, ?, ?, 'google', 'legacy_v1', 'legacy_v1', 'veo-3.0-generate-preview',
                              ?, '{}', ?, 100, ?, ?, ?, ?, ?)
                    """,
                    (
                        tid, owner_id, legacy_session_id, mode, prompt, task_status,
                        media_id, created_at, created_at, dur_ms, created_at,
                    ),
                )

                conn.execute(
                    """
                    INSERT OR IGNORE INTO session_messages (
                        id, session_id, turn_index, role, mode, prompt,
                        structured_payload_json, task_id, media_id, summary_included, created_at
                    ) VALUES (?, ?, ?, 'user', ?, ?, '{}', ?, ?, 0, ?)
                    """,
                    (f"legacy-msg-{tid}", legacy_session_id, turn_idx, mode, prompt, tid, media_id, created_at),
                )

                # Also ensure an api_logs entry exists if no log.md matched this task_id
                conn.execute(
                    """
                    INSERT OR IGNORE INTO api_logs (
                        id, trace_id, created_at, client_ip, user_id, username, session_id, task_id,
                        mode, provider, variant_id, account_name, model_id, endpoint_url,
                        request_summary, response_summary, http_status, status, latency_ms,
                        ttft_ms, prompt_tokens, completion_tokens, total_tokens, estimated_cost_usd
                    ) VALUES (?, ?, ?, '127.0.0.1', ?, 'legacy-v1', ?, ?, ?, 'google', 'legacy_v1',
                              '旧版 v1 历史记录', 'veo-3.0-generate-preview', 'legacy://v1/history',
                              ?, ?, ?, ?, ?, 0, 0, 0, 0, 0.0)
                    """,
                    (
                        f"legacy-log-{tid}", f"legacy-{tid[:8]}", created_at, owner_id,
                        legacy_session_id, tid, mode, prompt[:2000],
                        f"[旧版历史导入] {target_rel or '无媒体文件'}",
                        200 if task_status == "succeeded" else 500,
                        "success" if task_status == "succeeded" else "error",
                        dur_ms,
                    ),
                )
                imported_history += 1

            total_turns = conn.execute(
                "SELECT COUNT(*) AS c FROM session_messages WHERE session_id = ?",
                (legacy_session_id,),
            ).fetchone()["c"]
            if total_turns > 0:
                conn.execute(
                    "UPDATE sessions SET total_turn_count = ?, updated_at = ? WHERE id = ?",
                    (total_turns, now, legacy_session_id),
                )
            else:
                conn.execute("DELETE FROM sessions WHERE id = ?", (legacy_session_id,))

    db.set_setting(
        LEGACY_IMPORT_KEY,
        {
            "completed": True,
            "imported_logs": imported_logs,
            "imported_history": imported_history,
            "imported_at": db.utc_now_iso(),
        },
    )
    return {"imported_logs": imported_logs, "imported_history": imported_history}
