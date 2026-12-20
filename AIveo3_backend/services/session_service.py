"""Multi-session history management, context injection, and <=10-turn automatic OpenAI-compatible summarization."""

import json
import time
import uuid
from typing import Any, Dict, List, Optional

import requests

import db
from services import media_service, telemetry


def create_session(user_id: str, title: str = "新创作会话", mode: str = "text2video") -> Dict[str, Any]:
    sid = str(uuid.uuid4())
    now = db.utc_now_iso()
    with db.db_session() as conn:
        conn.execute(
            """
            INSERT INTO sessions (id, user_id, title, mode, context_summary, summarized_turn_count, total_turn_count, created_at, updated_at)
            VALUES (?, ?, ?, ?, '', 0, 0, ?, ?)
            """,
            (sid, user_id, title.strip() or "新创作会话", mode, now, now),
        )
    return get_session(sid, user_id)


def list_sessions(user_id: str) -> List[Dict[str, Any]]:
    with db.db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM sessions WHERE user_id = ? ORDER BY updated_at DESC",
            (user_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_session(session_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    with db.db_session() as conn:
        if user_id:
            row = conn.execute(
                "SELECT * FROM sessions WHERE id = ? AND user_id = ?",
                (session_id, user_id),
            ).fetchone()
        else:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
    return dict(row) if row else None


def update_session_title(session_id: str, user_id: str, title: str) -> Optional[Dict[str, Any]]:
    now = db.utc_now_iso()
    with db.db_session() as conn:
        conn.execute(
            "UPDATE sessions SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (title.strip() or "未命名会话", now, session_id, user_id),
        )
    return get_session(session_id, user_id)


def delete_session(session_id: str, user_id: str) -> bool:
    with db.db_session() as conn:
        cur = conn.execute("DELETE FROM sessions WHERE id = ? AND user_id = ?", (session_id, user_id))
    return cur.rowcount > 0


def get_session_messages(session_id: str) -> List[Dict[str, Any]]:
    with db.db_session() as conn:
        rows = conn.execute(
            """
            SELECT m.*, t.status AS task_status, t.progress AS task_progress, t.error_message AS task_error,
                   t.provider AS task_provider, t.model_id AS task_model_id, t.duration_ms AS task_duration_ms
            FROM session_messages m
            LEFT JOIN generation_tasks t ON m.task_id = t.id
            WHERE m.session_id = ?
            ORDER BY m.turn_index ASC, m.created_at ASC
            """,
            (session_id,),
        ).fetchall()

    results = []
    for r in rows:
        item = dict(r)
        item["structured_payload"] = json.loads(item.pop("structured_payload_json", "{}") or "{}")
        if item.get("media_id"):
            rec = media_service.get_media_record(item["media_id"])
            item["media"] = media_service.format_media_record(rec)
        else:
            item["media"] = None
        results.append(item)
    return results


def append_session_turn(
    *,
    session_id: str,
    role: str,
    mode: str,
    prompt: str,
    structured_payload: Optional[Dict[str, Any]] = None,
    task_id: Optional[str] = None,
    media_id: Optional[str] = None,
) -> Dict[str, Any]:
    msg_id = str(uuid.uuid4())
    now = db.utc_now_iso()
    with db.db_session() as conn:
        row = conn.execute("SELECT total_turn_count, title FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not row:
            raise ValueError(f"Session not found: {session_id}")
        next_turn = int(row["total_turn_count"] or 0) + (1 if role == "user" else 0)
        new_title = row["title"]
        if role == "user" and next_turn == 1 and row["title"] in ("新创作会话", "未命名会话", ""):
            new_title = (prompt.strip()[:26] + ("…" if len(prompt.strip()) > 26 else "")) or "新创作会话"

        conn.execute(
            """
            INSERT INTO session_messages (
                id, session_id, turn_index, role, mode, prompt, structured_payload_json,
                task_id, media_id, summary_included, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (
                msg_id,
                session_id,
                next_turn,
                role,
                mode,
                prompt,
                json.dumps(structured_payload or {}, ensure_ascii=False),
                task_id,
                media_id,
                now,
            ),
        )
        conn.execute(
            "UPDATE sessions SET total_turn_count = ?, mode = ?, title = ?, updated_at = ? WHERE id = ?",
            (next_turn, mode, new_title, now, session_id),
        )
    return {"id": msg_id, "turn_index": next_turn}


def attach_media_to_task_message(task_id: str, media_id: str) -> None:
    with db.db_session() as conn:
        conn.execute("UPDATE session_messages SET media_id = ? WHERE task_id = ?", (media_id, task_id))


def build_context_prompt(session_id: str, current_prompt: str, recent_window: int = 4) -> str:
    """Inject session summary + recent unsummarized turns into the current generation prompt for continuity."""
    sess = get_session(session_id)
    if not sess:
        return current_prompt
    summary = (sess.get("context_summary") or "").strip()
    with db.db_session() as conn:
        recent_rows = conn.execute(
            """
            SELECT turn_index, mode, prompt FROM session_messages
            WHERE session_id = ? AND role = 'user' AND summary_included = 0
            ORDER BY turn_index DESC LIMIT ?
            """,
            (session_id, recent_window),
        ).fetchall()

    recent_list = list(reversed(recent_rows))
    if not summary and not recent_list:
        return current_prompt

    context_blocks = []
    if summary:
        context_blocks.append(f"[Session Context Summary]\n{summary}")
    if recent_list:
        lines = [f"- Turn {r['turn_index']} ({r['mode']}): {r['prompt'][:220]}" for r in recent_list]
        context_blocks.append("[Recent Session Turns]\n" + "\n".join(lines))

    return "\n\n".join(context_blocks) + f"\n\n[Current Request]\n{current_prompt}"


def maybe_summarize_session(
    session_id: str,
    *,
    force: bool = False,
    client_ip: str = "127.0.0.1",
    user_id: Optional[str] = None,
    username: Optional[str] = None,
) -> Dict[str, Any]:
    """Summarize unsummarized session turns when count reaches <= max_turns_before_summary (default 10)."""
    cfg = db.get_setting("summarizer")
    max_turns = max(2, min(10, int(cfg.get("max_turns_before_summary", 10))))

    sess = get_session(session_id)
    if not sess:
        return {"summarized": False, "reason": "session_not_found"}

    with db.db_session() as conn:
        unsummarized = conn.execute(
            """
            SELECT id, turn_index, role, mode, prompt FROM session_messages
            WHERE session_id = ? AND summary_included = 0 AND role = 'user'
            ORDER BY turn_index ASC
            """,
            (session_id,),
        ).fetchall()

    if not force and len(unsummarized) < max_turns:
        return {
            "summarized": False,
            "reason": "below_threshold",
            "unsummarized_turns": len(unsummarized),
            "threshold": max_turns,
        }

    if not unsummarized:
        return {"summarized": False, "reason": "no_unsummarized_turns"}

    existing_summary = (sess.get("context_summary") or "").strip()
    transcript = "\n".join(f"Turn {r['turn_index']} [{r['mode']}]: {r['prompt']}" for r in unsummarized)

    if cfg.get("enabled") and cfg.get("base_url") and cfg.get("api_key") and cfg.get("model"):
        base_url = cfg["base_url"].rstrip("/")
        url = f"{base_url}/chat/completions" if not base_url.endswith("/chat/completions") else base_url
        headers = {
            "Authorization": f"Bearer {cfg['api_key'].strip()}",
            "Content-Type": "application/json",
        }
        user_content = (
            f"已有历史摘要:\n{existing_summary or '（无）'}\n\n"
            f"新增创作轮次 ({len(unsummarized)} 轮):\n{transcript}\n\n"
            "请合并生成最新上下文摘要（不超过 300 字），便于后续视频/图像生成保持一致性。"
        )
        payload = {
            "model": cfg["model"].strip(),
            "messages": [
                {"role": "system", "content": cfg.get("system_prompt") or "请总结多轮创作上下文。"},
                {"role": "user", "content": user_content},
            ],
            "temperature": 0.3,
            "max_tokens": 512,
        }
        t0 = time.time()
        try:
            resp = requests.post(url, headers=headers, json=payload, timeout=60)
            latency_ms = int((time.time() - t0) * 1000)
            if resp.status_code >= 400:
                raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")
            data = resp.json()
            new_summary = (
                ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
            ).strip()
            usage = data.get("usage") or {}
            telemetry.record_api_log(
                client_ip=client_ip,
                user_id=user_id,
                username=username,
                session_id=session_id,
                mode="session_summary",
                provider="summarizer_openai_compat",
                variant_id="summarizer",
                account_name="会话总结模型",
                model_id=cfg["model"],
                endpoint_url=url,
                request_summary=f"Summarize {len(unsummarized)} turns for session {session_id[:8]}",
                response_summary=new_summary[:260],
                http_status=resp.status_code,
                status="success",
                latency_ms=latency_ms,
                ttft_ms=latency_ms,
                prompt_tokens=usage.get("prompt_tokens", 0),
                completion_tokens=usage.get("completion_tokens", 0),
                total_tokens=usage.get("total_tokens", 0),
                estimated_cost_usd=round((usage.get("total_tokens", 0) / 1_000_000) * 0.5, 6),
            )
        except Exception as exc:
            latency_ms = int((time.time() - t0) * 1000)
            telemetry.record_api_log(
                client_ip=client_ip,
                user_id=user_id,
                username=username,
                session_id=session_id,
                mode="session_summary",
                provider="summarizer_openai_compat",
                variant_id="summarizer",
                account_name="会话总结模型",
                model_id=cfg.get("model", ""),
                endpoint_url=url,
                request_summary=f"Summarize {len(unsummarized)} turns",
                response_summary="",
                http_status=500,
                status="error",
                latency_ms=latency_ms,
                error_detail=str(exc),
            )
            return {"summarized": False, "reason": "summarizer_api_error", "error": str(exc)}
    else:
        highlights = [f"[{r['mode']}] {r['prompt'][:70]}" for r in unsummarized[-5:]]
        merged = (existing_summary + "\n" if existing_summary else "") + "近期轮次要点: " + "；".join(highlights)
        new_summary = merged[-600:]

    now = db.utc_now_iso()
    msg_ids = [r["id"] for r in unsummarized]
    with db.db_session() as conn:
        placeholders = ",".join("?" for _ in msg_ids)
        conn.execute(f"UPDATE session_messages SET summary_included = 1 WHERE id IN ({placeholders})", msg_ids)
        conn.execute(
            """
            UPDATE sessions
            SET context_summary = ?, summarized_turn_count = summarized_turn_count + ?, updated_at = ?
            WHERE id = ?
            """,
            (new_summary, len(msg_ids), now, session_id),
        )

    return {
        "summarized": True,
        "summarized_turns": len(msg_ids),
        "context_summary": new_summary,
    }
