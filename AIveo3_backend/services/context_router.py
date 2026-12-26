"""Context isolation & priority text-model intent routing for image/video generation."""

import time
from typing import Any, Dict, List, Optional, Tuple

import db
import provider_registry
from adapters import create_adapter
from adapters.base import GenerationRequest
from services import telemetry

EMPTY_IMAGE_EDIT_PREFACE = (
    "用户上传/指定了一张图片，意图对图片进行编辑修改，但没有输入文字说明。"
    "请结合会话历史上下文判断用户的修改意图，并生成一段清晰、可直接用于图像编辑模型的修改提示词。"
)

EMPTY_VIDEO_EDIT_PREFACE = (
    "用户上传/指定了一段视频，意图对视频进行编辑或续写，但没有输入文字说明。"
    "请结合会话历史上下文判断用户的修改意图，并生成一段清晰、可直接用于视频编辑模型的修改提示词。"
)

MEDIA_CONTEXT_SYSTEM_PROMPT = (
    "你是一个多模态创作提示词与话题上下文路由专家。在用户进行图片或视频创作的过程中，"
    "你需要根据用户的当前提示词、当前目标模式与历史会话话题，动态判断并组装发给图片/视频模型的最终上下文提示词：\n"
    "1. 【话题切换判定】如果用户的当前提示词开启了全新的创作主题或与之前话题无关，必须严格隔离历史上下文，只输出当前要求对应的清晰视觉提示词，绝不混入旧话题的人物、场景或风格。\n"
    "2. 【话题延续与编辑融合】如果用户仍在延续同一话题（如续写镜头、保持角色/画风一致、修改构图/光影，或未输入文字直接发起图片/视频编辑），"
    "请提取历史话题中真正相关的角色设定、视觉风格、场景约束与修改意图，与当前输入自然融合成一段完整、可直接执行的视觉提示词。\n"
    "3. 只输出最终发给图片/视频模型的提示词正文，不要输出任何分析过程、前缀或 Markdown 标题。"
)


def get_priority_text_model() -> Optional[Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any]]]:
    """Return (account, variant, model_meta) for the single highest-priority enabled text_chat model."""
    accounts = db.list_provider_accounts(include_secrets=True)
    picked = provider_registry.select_priority_text_model(accounts)
    if not picked:
        return None
    acc = db.get_provider_account(picked["account_id"], include_secrets=True)
    if not acc or not acc.get("is_enabled"):
        return None
    variant = provider_registry.get_variant(acc["variant_id"])
    if not variant:
        return None
    model_meta = provider_registry.get_model_meta_for_account(acc, picked["model_id"])
    if not model_meta:
        return None
    return acc, variant, model_meta


def _load_recent_session_history(session_id: str, limit: int = 8) -> Tuple[str, List[Dict[str, Any]]]:
    with db.db_session() as conn:
        sess = conn.execute("SELECT context_summary FROM sessions WHERE id = ?", (session_id,)).fetchone()
        summary = (sess["context_summary"] or "").strip() if sess else ""
        rows = conn.execute(
            """
            SELECT turn_index, mode, prompt, display_prompt, assistant_text
            FROM session_messages
            WHERE session_id = ? AND role = 'user'
            ORDER BY turn_index DESC, created_at DESC
            LIMIT ?
            """,
            (session_id, limit),
        ).fetchall()
    # Exclude the current turn if it was already appended as the newest row (caller passes exclude_latest)
    return summary, [dict(r) for r in reversed(rows)]


def compose_media_prompt_with_text_model(
    *,
    session_id: str,
    mode: str,
    raw_prompt: str,
    user: Optional[Dict[str, Any]] = None,
    client_ip: str = "127.0.0.1",
    exclude_latest_turn: bool = True,
) -> str:
    """Use the priority-routed text model to judge & stitch context for an image/video generation call.

    - Context is isolated by default: unrelated prior turns are never blindly prepended.
    - If mode is image_edit or video_edit and the user entered no text, prepends an explicit edit-intent
      message before sending to the text model.
    - Gracefully falls back to isolated raw_prompt (or clean default edit prompt) if no text model is available.
    """
    cleaned = (raw_prompt or "").strip()
    is_empty_edit = (not cleaned) and mode in (
        "image_edit", "ref2image", "video_edit", "video_extend", "ref2video", "first_last_frame", "img2video"
    )

    if is_empty_edit:
        user_input_for_llm = (
            EMPTY_IMAGE_EDIT_PREFACE
            if mode in ("image_edit", "ref2image")
            else EMPTY_VIDEO_EDIT_PREFACE
        )
    else:
        user_input_for_llm = cleaned

    summary, history = _load_recent_session_history(session_id, limit=9)
    if exclude_latest_turn and history:
        history = history[:-1]

    has_history = bool(summary or history)

    # Fast path: standalone first turn with explicit user prompt -> no extra LLM roundtrip needed
    if not has_history and not is_empty_edit:
        return cleaned

    picked = get_priority_text_model()
    if not picked:
        if cleaned:
            return cleaned
        if mode == "image_edit":
            return "基于当前图片进行细节精修与光影质感优化，保持主体特征一致"
        if mode == "video_edit":
            return "基于当前视频自然延展并优化画面细节与镜头流畅度"
        return cleaned

    account, variant, model_meta = picked
    history_lines: List[str] = []
    if summary:
        history_lines.append(f"[历史会话摘要]\n{summary}")
    if history:
        turns_txt = []
        for h in history[-6:]:
            u_txt = (h.get("display_prompt") or h.get("prompt") or "").strip()[:240]
            a_txt = (h.get("assistant_text") or "").strip()[:260]
            line = f"- Turn {h['turn_index']} ({h['mode']}) 用户: {u_txt}"
            if a_txt:
                line += f"\n  助手回复: {a_txt}"
            turns_txt.append(line)
        history_lines.append("[近期对话与创作记录]\n" + "\n".join(turns_txt))

    history_block = "\n\n".join(history_lines) if history_lines else "（无历史记录）"
    user_message = (
        f"{history_block}\n\n"
        f"[当前目标模式]: {mode}\n"
        f"[用户当前输入与要求]: {user_input_for_llm}\n\n"
        "请判断需要保留哪些上下文，并直接输出最终发送给图像/视频模型的提示词："
    )

    chat_messages = [
        {"role": "system", "content": MEDIA_CONTEXT_SYSTEM_PROMPT},
        {"role": "user", "content": user_message},
    ]

    t0 = time.time()
    endpoint_url = ""
    try:
        adapter = create_adapter(variant, account["credentials"])
        req = GenerationRequest(
            mode="text_chat",
            model_id=model_meta["id"],
            prompt=user_message,
            extra_params={"chat_messages": chat_messages, "temperature": 0.3, "max_tokens": 512},
        )
        res = adapter.generate(req, model_meta, poll_interval=2, timeout_sec=60)
        endpoint_url = res.endpoint_url
        judged = (res.text_content or "").strip()
        latency_ms = int((time.time() - t0) * 1000)

        telemetry.record_api_log(
            client_ip=client_ip,
            user_id=(user or {}).get("id"),
            username=(user or {}).get("username"),
            session_id=session_id,
            mode="context_routing",
            provider=variant["vendor"],
            variant_id=variant["id"],
            account_name=account["name"],
            model_id=model_meta["id"],
            endpoint_url=endpoint_url,
            request_summary=f"[{mode}] {user_input_for_llm[:300]}",
            response_summary=judged[:260],
            http_status=res.http_status,
            status="success",
            latency_ms=latency_ms,
            ttft_ms=res.ttft_ms or latency_ms,
            prompt_tokens=res.prompt_tokens,
            completion_tokens=res.completion_tokens,
            total_tokens=res.total_tokens,
            estimated_cost_usd=float(model_meta.get("estimated_cost_usd", 0.0)),
        )
        if judged:
            return judged
    except Exception as exc:
        latency_ms = int((time.time() - t0) * 1000)
        telemetry.record_api_log(
            client_ip=client_ip,
            user_id=(user or {}).get("id"),
            username=(user or {}).get("username"),
            session_id=session_id,
            mode="context_routing",
            provider=variant["vendor"],
            variant_id=variant["id"],
            account_name=account["name"],
            model_id=model_meta["id"],
            endpoint_url=endpoint_url,
            request_summary=f"[{mode}] {user_input_for_llm[:300]}",
            response_summary="",
            http_status=500,
            status="error",
            latency_ms=latency_ms,
            error_detail=str(exc),
        )

    # Graceful fallback if text model failed or returned empty
    if cleaned:
        return cleaned
    if mode == "image_edit":
        return "基于当前图片进行细节精修与光影质感优化，保持主体特征一致"
    return "基于当前视频自然延展并优化画面细节与镜头流畅度"


IMAGE_PROMPT_REVERSE_SYSTEM_PROMPT = (
    "你是一名顶级的视觉提示词反推与图像创作专家。用户正在使用「文生图」模型，并提供了一张或多张参考图以及创作意图。"
    "由于文生图模型本身不直接接收图片输入，请你仔细观察参考图的每一个视觉细节，结合用户的文字要求，反推并合成一段极其详尽、可直接用于文生图模型的高质量提示词：\n"
    "1. 【字数与详尽度】输出正文长度严格控制在 200~1000 字之间，越详细越好，务必涵盖：主体特征（外貌/神态/姿态/服饰/材质）、构图与景别（机位/焦段/视角/景深）、光影与色调（主光源方向/色温/对比度/氛围）、背景与环境细节、画风与质感（写实摄影/电影感/插画/材质纹理）。\n"
    "2. 【多图顺序与用户指令融合】如果提供了多张参考图，严格按照输入顺序（第1张图、第2张图……）融合用户指定的人物、服饰、物品或场景替换要求。\n"
    "3. 只输出最终可直接用于文生图模型的提示词正文，不要输出任何开场白、解释、分点标题或 Markdown 标记。"
)

_VISION_MODEL_HINTS = (
    "gemini-", "gpt-4o", "gpt-4.1", "gpt-5", "o3", "o4",
    "qwen-vl", "qwen2-vl", "qwen2.5-vl", "qwen3-vl", "qwen-omni",
    "claude-3", "claude-4", "claude-sonnet", "claude-opus", "glm-4v", "doubao-vision", "hunyuan-vision",
)


def get_priority_vision_text_model() -> Optional[Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any]]]:
    """Select the highest-priority enabled text_chat model that supports image input (VLM), falling back to priority text model."""
    accounts = db.list_provider_accounts(include_secrets=True)
    candidates = provider_registry.filter_models_for_accounts(accounts, capability="text_chat")
    if not candidates:
        return None
    acc_map = {a["id"]: a for a in accounts}

    def _is_vision(m: Dict[str, Any]) -> bool:
        in_mods = [str(x).lower() for x in (m.get("input_modalities") or [])]
        if "image" in in_mods:
            return True
        low = str(m.get("model_id") or "").lower()
        return any(h in low for h in _VISION_MODEL_HINTS)

    vision_candidates = [m for m in candidates if _is_vision(m)]
    pool = vision_candidates if vision_candidates else candidates
    pool.sort(
        key=lambda m: (
            int(m.get("priority", 100)),
            0 if (acc_map.get(m["account_id"], {}).get("extra_config") or {}).get("is_default") else 1,
            m["account_id"],
            m["model_id"],
        )
    )
    picked = pool[0]
    acc = db.get_provider_account(picked["account_id"], include_secrets=True)
    if not acc or not acc.get("is_enabled"):
        return None
    variant = provider_registry.get_variant(acc["variant_id"])
    if not variant:
        return None
    model_meta = provider_registry.get_model_meta_for_account(acc, picked["model_id"])
    if not model_meta:
        return None
    return acc, variant, model_meta


def reverse_engineer_image_prompt(
    *,
    image_paths: List[str],
    user_prompt: str,
    session_id: str,
    user: Optional[Dict[str, Any]] = None,
    client_ip: str = "127.0.0.1",
) -> str:
    """Use a vision-capable text LLM to reverse-engineer a detailed 200-1000 char prompt from reference image(s) for text2image."""
    cleaned = (user_prompt or "").strip()
    if not image_paths:
        return cleaned
    picked = get_priority_vision_text_model()
    if not picked:
        return cleaned

    account, variant, model_meta = picked
    user_msg = (
        f"[参考图数量]: 共 {len(image_paths[:4])} 张（按上传/引用顺序排列）\n"
        f"[用户创作指令]: {cleaned or '请完整还原参考图的视觉细节并高质量重绘'}\n\n"
        "请仔细分析上述参考图并融合用户指令，直接输出 200~1000 字的详尽文生图提示词正文："
    )
    chat_messages = [
        {"role": "system", "content": IMAGE_PROMPT_REVERSE_SYSTEM_PROMPT},
        {"role": "user", "content": user_msg},
    ]

    t0 = time.time()
    endpoint_url = ""
    try:
        adapter = create_adapter(variant, account["credentials"])
        req = GenerationRequest(
            mode="text_chat",
            model_id=model_meta["id"],
            prompt=user_msg,
            reference_images=list(image_paths[:4]),
            extra_params={"chat_messages": chat_messages, "temperature": 0.4, "max_tokens": 1200},
        )
        res = adapter.generate(req, model_meta, poll_interval=2, timeout_sec=90)
        endpoint_url = res.endpoint_url
        reversed_prompt = (res.text_content or "").strip()
        latency_ms = int((time.time() - t0) * 1000)

        telemetry.record_api_log(
            client_ip=client_ip,
            user_id=(user or {}).get("id"),
            username=(user or {}).get("username"),
            session_id=session_id,
            mode="image_prompt_reverse",
            provider=variant["vendor"],
            variant_id=variant["id"],
            account_name=account["name"],
            model_id=model_meta["id"],
            endpoint_url=endpoint_url,
            request_summary=f"[text2image_ref_reverse] refs={len(image_paths[:4])} {cleaned[:260]}",
            response_summary=reversed_prompt[:260],
            http_status=res.http_status,
            status="success",
            latency_ms=latency_ms,
            ttft_ms=res.ttft_ms or latency_ms,
            prompt_tokens=res.prompt_tokens,
            completion_tokens=res.completion_tokens,
            total_tokens=res.total_tokens,
            estimated_cost_usd=float(model_meta.get("estimated_cost_usd", 0.0)),
        )
        if reversed_prompt:
            return reversed_prompt
    except Exception as exc:
        latency_ms = int((time.time() - t0) * 1000)
        telemetry.record_api_log(
            client_ip=client_ip,
            user_id=(user or {}).get("id"),
            username=(user or {}).get("username"),
            session_id=session_id,
            mode="image_prompt_reverse",
            provider=variant["vendor"],
            variant_id=variant["id"],
            account_name=account["name"],
            model_id=model_meta["id"],
            endpoint_url=endpoint_url,
            request_summary=f"[text2image_ref_reverse] {cleaned[:260]}",
            response_summary="",
            http_status=500,
            status="error",
            latency_ms=latency_ms,
            error_detail=str(exc)[:300],
        )
    return cleaned
