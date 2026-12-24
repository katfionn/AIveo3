"""Multi-session history management, silent context injection, and env-configured <=10-turn summarization."""

import json
import os
import time
import uuid
from typing import Any, Dict, List, Optional

import requests

import db
from services import media_service, telemetry

DEFAULT_SUMMARY_PROMPT = (
    "你是一个专业的多模态创作上下文总结助手。请将用户的多轮视频/图像创作需求压缩为简洁的中文摘要"
    "（保留主体特征、风格基调、品牌/产品卖点与已确认的修改约束），不超过 300 字。"
)


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def get_context_summary_env_config() -> Dict[str, Any]:
    """Read all context memory & summarization configuration strictly from deployment environment variables."""
    try:
        max_turns = int(os.getenv("CONTEXT_SUMMARY_MAX_TURNS", "10"))
    except ValueError:
        max_turns = 10
    max_turns = max(2, min(10, max_turns))

    return {
        "memory_enabled": _env_bool("CONTEXT_MEMORY_ENABLED", True),
        "enabled": _env_bool("CONTEXT_SUMMARY_ENABLED", False),
        "base_url": os.getenv("CONTEXT_SUMMARY_BASE_URL", "https://api.openai.com/v1").strip(),
        "api_key": os.getenv("CONTEXT_SUMMARY_API_KEY", "").strip(),
        "model": os.getenv("CONTEXT_SUMMARY_MODEL", "gpt-4o-mini").strip(),
        "max_turns_before_summary": max_turns,
        "system_prompt": os.getenv("CONTEXT_SUMMARY_SYSTEM_PROMPT", DEFAULT_SUMMARY_PROMPT).strip()
        or DEFAULT_SUMMARY_PROMPT,
    }


def sanitize_session_for_ui(sess: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Strip internal context-summary fields so context/summarization state is never exposed in UI payloads."""
    if not sess:
        return None
    return {
        "id": sess["id"],
        "user_id": sess["user_id"],
        "title": sess["title"],
        "mode": sess["mode"],
        "total_turn_count": sess.get("total_turn_count", 0),
        "first_prompt": sess.get("first_prompt") or "",
        "created_at": sess["created_at"],
        "updated_at": sess["updated_at"],
    }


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
            """
            SELECT s.*,
                   COALESCE(
                       (SELECT COALESCE(NULLIF(m.display_prompt, ''), m.prompt) FROM session_messages m WHERE m.session_id = s.id AND m.role = 'user' ORDER BY m.turn_index ASC, m.created_at ASC LIMIT 1),
                       ''
                   ) AS first_prompt
            FROM sessions s
            WHERE s.user_id = ?
            ORDER BY s.updated_at DESC
            """,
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
            SELECT m.id, m.session_id, m.turn_index, m.role, m.mode, m.prompt,
                   m.display_prompt, m.input_media_ids_json,
                   m.structured_payload_json, m.task_id, m.media_id, m.assistant_text, m.created_at,
                   t.status AS task_status, t.progress AS task_progress, t.error_message AS task_error,
                   t.result_text AS task_result_text,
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
        structured = json.loads(item.pop("structured_payload_json", "{}") or "{}")
        raw_input_ids = json.loads(item.pop("input_media_ids_json", "[]") or "[]")
        item["structured_payload"] = structured
        # Separate user's raw display input vs actual compiled prompt sent to model
        item["compiled_prompt"] = item.get("prompt") or ""
        disp = (item.get("display_prompt") or "").strip()
        if not disp and item.get("mode") not in ("tvc", "ecommerce"):
            disp = item["compiled_prompt"]
        item["display_prompt"] = disp
        item["assistant_text"] = (item.get("assistant_text") or item.get("task_result_text") or "").strip()

        # Resolve user-provided input attachments (images/videos)
        input_media_list: List[Dict[str, Any]] = []
        seen_in = set()
        # Collect labeled media IDs if stored as dicts or plain strings
        entries = list(raw_input_ids)
        if not entries and isinstance(structured, dict):
            label_map = [
                ("product_image_id", "产品主图"),
                ("spokesperson_image_id", "代言人参考"),
                ("model_image_id", "模特参考"),
                ("scene_image_id", "场景参考"),
                ("composition_ref_id", "构图参考"),
                ("source_media_id", "源素材"),
                ("last_frame_media_id", "尾帧参考"),
            ]
            for k, lbl in label_map:
                if structured.get(k):
                    entries.append({"id": structured[k], "label": lbl})
        for ent in entries:
            if isinstance(ent, dict):
                mid = ent.get("id")
                lbl = ent.get("label") or "参考素材"
            else:
                mid = str(ent)
                lbl = "参考素材"
            if not mid or mid in seen_in:
                continue
            seen_in.add(mid)
            rec = media_service.get_media_record(mid)
            if rec:
                fmt = media_service.format_media_record(rec)
                if fmt:
                    fmt["role_label"] = lbl
                    input_media_list.append(fmt)
        item["input_media"] = input_media_list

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
    display_prompt: Optional[str] = None,
    input_media_ids: Optional[List[Any]] = None,
    structured_payload: Optional[Dict[str, Any]] = None,
    task_id: Optional[str] = None,
    media_id: Optional[str] = None,
) -> Dict[str, Any]:
    msg_id = str(uuid.uuid4())
    now = db.utc_now_iso()
    effective_display = display_prompt if display_prompt is not None else prompt
    with db.db_session() as conn:
        row = conn.execute("SELECT total_turn_count, title FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not row:
            raise ValueError(f"Session not found: {session_id}")
        next_turn = int(row["total_turn_count"] or 0) + (1 if role == "user" else 0)
        new_title = row["title"]
        if role == "user" and next_turn == 1 and row["title"] in ("新创作会话", "未命名会话", ""):
            title_src = (effective_display or "").strip()
            if not title_src and isinstance(structured_payload, dict):
                title_src = str(
                    structured_payload.get("product_name")
                    or structured_payload.get("copy_highlights")
                    or structured_payload.get("platform_id")
                    or ""
                ).strip()
            if not title_src:
                title_src = prompt.strip()
            new_title = (title_src[:26] + ("…" if len(title_src) > 26 else "")) or "新创作会话"

        conn.execute(
            """
            INSERT INTO session_messages (
                id, session_id, turn_index, role, mode, prompt, display_prompt, input_media_ids_json,
                structured_payload_json, task_id, media_id, summary_included, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (
                msg_id,
                session_id,
                next_turn,
                role,
                mode,
                prompt,
                effective_display,
                json.dumps(input_media_ids or [], ensure_ascii=False),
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


def attach_text_to_task_message(task_id: str, assistant_text: str) -> None:
    with db.db_session() as conn:
        conn.execute("UPDATE session_messages SET assistant_text = ? WHERE task_id = ?", (assistant_text, task_id))


def build_chat_messages(session_id: str, current_prompt: str, recent_window: int = 10, exclude_latest: bool = False) -> List[Dict[str, str]]:
    """Build multi-turn chat messages for text_chat using existing context_summary + unsummarized turns."""
    cfg = get_context_summary_env_config()
    messages: List[Dict[str, str]] = [
        {
            "role": "system",
            "content": "你是 AIVeo3 Studio 内置的智能创作助手，擅长多轮对话、创意策划、分镜脚本与提示词润色。请用清晰、自然、简洁的中文回答用户问题。",
        }
    ]
    if cfg["memory_enabled"]:
        sess = get_session(session_id)
        summary = ((sess or {}).get("context_summary") or "").strip()
        if summary:
            messages.append({"role": "system", "content": f"[历史会话上下文摘要]\n{summary}"})
        with db.db_session() as conn:
            rows = conn.execute(
                """
                SELECT turn_index, mode, prompt, display_prompt, assistant_text
                FROM session_messages
                WHERE session_id = ? AND role = 'user' AND summary_included = 0
                ORDER BY turn_index DESC, created_at DESC LIMIT ?
                """,
                (session_id, recent_window + (1 if exclude_latest else 0)),
            ).fetchall()
        hist = list(reversed(rows))
        if exclude_latest and hist:
            hist = hist[:-1]
        for r in hist:
            u_txt = (r["display_prompt"] or r["prompt"] or "").strip()
            if u_txt:
                if r["mode"] == "text_chat":
                    messages.append({"role": "user", "content": u_txt})
                else:
                    messages.append({"role": "user", "content": f"[{r['mode']} 创作请求] {u_txt[:260]}"})
            a_txt = (r["assistant_text"] or "").strip()
            if a_txt:
                messages.append({"role": "assistant", "content": a_txt})
    messages.append({"role": "user", "content": current_prompt})
    return messages


def build_context_prompt(session_id: str, current_prompt: str, recent_window: int = 4) -> str:
    """Silently inject session summary + recent unsummarized turns when CONTEXT_MEMORY_ENABLED is true."""
    cfg = get_context_summary_env_config()
    if not cfg["memory_enabled"]:
        return current_prompt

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
    """Silently summarize unsummarized session turns when count reaches <= CONTEXT_SUMMARY_MAX_TURNS."""
    cfg = get_context_summary_env_config()
    if not cfg["memory_enabled"]:
        return {"summarized": False, "reason": "memory_disabled"}

    max_turns = cfg["max_turns_before_summary"]
    sess = get_session(session_id)
    if not sess:
        return {"summarized": False, "reason": "session_not_found"}

    with db.db_session() as conn:
        unsummarized = conn.execute(
            """
            SELECT id, turn_index, role, mode, prompt, display_prompt, assistant_text FROM session_messages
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
    transcript_lines = []
    for r in unsummarized:
        u_txt = (r["display_prompt"] or r["prompt"] or "").strip()
        line = f"Turn {r['turn_index']} [{r['mode']}] 用户: {u_txt[:260]}"
        a_txt = (r["assistant_text"] or "").strip()
        if a_txt:
            line += f" | 助手: {a_txt[:240]}"
        transcript_lines.append(line)
    transcript = "\n".join(transcript_lines)

    if cfg["enabled"] and cfg["base_url"] and cfg["api_key"] and cfg["model"]:
        base_url = cfg["base_url"].rstrip("/")
        url = f"{base_url}/chat/completions" if not base_url.endswith("/chat/completions") else base_url
        headers = {
            "Authorization": f"Bearer {cfg['api_key']}",
            "Content-Type": "application/json",
        }
        user_content = (
            f"已有历史摘要:\n{existing_summary or '（无）'}\n\n"
            f"新增创作轮次 ({len(unsummarized)} 轮):\n{transcript}\n\n"
            "请合并生成最新上下文摘要（不超过 300 字），便于后续视频/图像生成保持一致性。"
        )
        payload = {
            "model": cfg["model"],
            "messages": [
                {"role": "system", "content": cfg["system_prompt"]},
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
                variant_id="env_summarizer",
                account_name="环境配置总结模型",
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
                variant_id="env_summarizer",
                account_name="环境配置总结模型",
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
        new_summary = ""
        # Try using the highest-priority enabled text_chat model when env summarizer is not configured
        try:
            from adapters import create_adapter
            from adapters.base import GenerationRequest
            from services import context_router

            picked = context_router.get_priority_text_model()
            if picked:
                acc, variant, model_meta = picked
                adapter = create_adapter(variant, acc["credentials"])
                user_content = (
                    f"已有历史摘要:\n{existing_summary or '（无）'}\n\n"
                    f"新增会话轮次 ({len(unsummarized)} 轮):\n{transcript}\n\n"
                    "请合并生成最新上下文摘要（不超过 300 字），保留核心设定、用户偏好与已确认的结论。"
                )
                req = GenerationRequest(
                    mode="text_chat",
                    model_id=model_meta["id"],
                    prompt=user_content,
                    extra={
                        "chat_messages": [
                            {"role": "system", "content": cfg["system_prompt"]},
                            {"role": "user", "content": user_content},
                        ]
                    },
                )
                t0 = time.time()
                res = adapter.generate(req)
                latency_ms = int((time.time() - t0) * 1000)
                cand = (res.text_content or "").strip()
                if cand:
                    new_summary = cand[:600]
                    telemetry.record_api_log(
                        client_ip=client_ip,
                        user_id=user_id,
                        username=username,
                        session_id=session_id,
                        mode="session_summary",
                        provider=variant["vendor"],
                        variant_id=variant["id"],
                        account_name=acc["name"],
                        model_id=model_meta["id"],
                        endpoint_url=res.endpoint_url,
                        request_summary=f"Summarize {len(unsummarized)} turns via priority text model",
                        response_summary=new_summary[:260],
                        http_status=res.http_status,
                        status="success",
                        latency_ms=latency_ms,
                        ttft_ms=latency_ms,
                        prompt_tokens=res.prompt_tokens,
                        completion_tokens=res.completion_tokens,
                        total_tokens=res.total_tokens,
                        estimated_cost_usd=float(model_meta.get("estimated_cost_usd", 0.0)),
                    )
        except Exception:
            new_summary = ""

        if not new_summary:
            highlights = [f"[{r['mode']}] {(r['display_prompt'] or r['prompt'] or '')[:70]}" for r in unsummarized[-5:]]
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
    }
