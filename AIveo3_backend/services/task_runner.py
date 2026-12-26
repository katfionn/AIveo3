"""Asynchronous task runner coordinating provider execution, real timing, media storage, and telemetry."""

import concurrent.futures
import json
import time
import uuid
from typing import Any, Dict, List, Optional

import db
import provider_registry
from adapters import create_adapter
from adapters.base import GenerationRequest, match_closest_aspect_ratio, probe_media_dimensions
from services import context_router, media_service, session_service, telemetry

EXECUTOR = concurrent.futures.ThreadPoolExecutor(max_workers=6)


def submit_task(
    *,
    user: Dict[str, Any],
    client_ip: str,
    session_id: str,
    mode: str,
    account_id: str,
    model_id: str,
    prompt: str,
    display_prompt: Optional[str] = None,
    input_media_ids: Optional[List[Any]] = None,
    negative_prompt: str = "",
    aspect_ratio: str = "16:9",
    duration_sec: int = 5,
    resolution: str = "",
    reference_media_ids: Optional[List[str]] = None,
    source_media_id: Optional[str] = None,
    last_frame_media_id: Optional[str] = None,
    mask_media_id: Optional[str] = None,
    structured_input: Optional[Dict[str, Any]] = None,
    use_session_context: bool = True,
) -> Dict[str, Any]:
    account = db.get_provider_account(account_id)
    if not account or not account["is_enabled"]:
        raise ValueError("所选服务商账号不存在或已禁用")

    variant = provider_registry.get_variant(account["variant_id"])
    if not variant:
        raise ValueError(f"未知的服务商变体: {account['variant_id']}")

    enabled_models = account.get("enabled_models") or []
    if enabled_models and model_id not in enabled_models:
        raise ValueError(f"模型「{model_id}」当前不可用或已被管理员停用，请切换其他模型或联系管理员重新同步模型列表")

    model_meta = provider_registry.get_model_meta_for_account(account, model_id)
    if not model_meta:
        raise ValueError(f"模型「{model_id}」当前不可用，请联系管理员在后台重新拉取模型列表")

    if not provider_registry._capability_matches(model_meta.get("capabilities", []), mode):
        raise ValueError(f"模型 {model_id} 不支持当前功能模式 ({mode})")

    task_id = str(uuid.uuid4())
    now = db.utc_now_iso()

    with db.db_session() as conn:
        conn.execute(
            """
            INSERT INTO generation_tasks (
                id, user_id, session_id, mode, provider, variant_id, account_id, model_id,
                prompt, structured_input_json, status, progress, source_media_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 5, ?, ?)
            """,
            (
                task_id,
                user["id"],
                session_id,
                mode,
                variant["vendor"],
                variant["id"],
                account["id"],
                model_id,
                prompt,
                json.dumps(structured_input or {}, ensure_ascii=False),
                source_media_id,
                now,
            ),
        )

    # Record user turn immediately in the session
    session_service.append_session_turn(
        session_id=session_id,
        role="user",
        mode=mode,
        prompt=prompt,
        display_prompt=display_prompt,
        input_media_ids=input_media_ids,
        structured_payload=structured_input,
        task_id=task_id,
    )

    # Context isolation:
    # - text_chat keeps multi-turn chat history + <=10-turn context summary compression
    # - image/video modes NEVER blindly concatenate raw history; the priority text model judges context in worker
    chat_messages = (
        session_service.build_chat_messages(session_id, prompt, exclude_latest=True)
        if mode == "text_chat"
        else None
    )
    effective_prompt = prompt

    EXECUTOR.submit(
        _execute_task_worker,
        task_id=task_id,
        user=user,
        client_ip=client_ip,
        session_id=session_id,
        mode=mode,
        account=account,
        variant=variant,
        model_meta=model_meta,
        effective_prompt=effective_prompt,
        raw_prompt=prompt,
        negative_prompt=negative_prompt,
        aspect_ratio=aspect_ratio,
        duration_sec=duration_sec,
        resolution=resolution,
        reference_media_ids=reference_media_ids or [],
        source_media_id=source_media_id,
        last_frame_media_id=last_frame_media_id,
        mask_media_id=mask_media_id,
        chat_messages=chat_messages,
        use_session_context=use_session_context,
    )

    return get_task(task_id)


def _update_task(task_id: str, **fields: Any) -> None:
    if not fields:
        return
    cols = ", ".join(f"{k} = ?" for k in fields.keys())
    vals = list(fields.values()) + [task_id]
    with db.db_session() as conn:
        conn.execute(f"UPDATE generation_tasks SET {cols} WHERE id = ?", vals)


def _execute_task_worker(
    *,
    task_id: str,
    user: Dict[str, Any],
    client_ip: str,
    session_id: str,
    mode: str,
    account: Dict[str, Any],
    variant: Dict[str, Any],
    model_meta: Dict[str, Any],
    effective_prompt: str,
    raw_prompt: str,
    negative_prompt: str,
    aspect_ratio: str,
    duration_sec: int,
    resolution: str = "",
    reference_media_ids: List[str],
    source_media_id: Optional[str],
    last_frame_media_id: Optional[str],
    mask_media_id: Optional[str] = None,
    chat_messages: Optional[List[Dict[str, str]]] = None,
    use_session_context: bool = True,
) -> None:
    t0 = time.time()
    _update_task(task_id, status="running", progress=10, started_at=db.utc_now_iso())

    endpoint_url = ""
    try:
        # Resolve any referenced local or WebDAV-offloaded media files
        ref_paths: List[str] = []
        for mid in reference_media_ids:
            if mid:
                local_p, _ = media_service.ensure_local_file(mid)
                ref_paths.append(local_p)

        source_video_path = None
        if source_media_id:
            src_p, src_rec = media_service.ensure_local_file(source_media_id)
            if src_rec["media_type"] == "video":
                source_video_path = src_p
            elif src_p not in ref_paths:
                ref_paths.insert(0, src_p)

        last_frame_path = None
        if last_frame_media_id:
            last_frame_path, _ = media_service.ensure_local_file(last_frame_media_id)

        mask_image_path = None
        if mask_media_id:
            mask_image_path, _ = media_service.ensure_local_file(mask_media_id)

        final_prompt = effective_prompt
        if mode != "text_chat" and (use_session_context or not (raw_prompt or "").strip()):
            final_prompt = context_router.compose_media_prompt_with_text_model(
                session_id=session_id,
                mode=mode,
                raw_prompt=raw_prompt,
                user=user,
                client_ip=client_ip,
                exclude_latest_turn=True,
            )

        # 4.1 Text-to-image with reference image(s): reverse-engineer detailed 200-1000 char prompt via VLM first
        if mode == "text2image" and ref_paths:
            _update_task(task_id, progress=12)
            reversed_prompt = context_router.reverse_engineer_image_prompt(
                image_paths=ref_paths,
                user_prompt=final_prompt,
                session_id=session_id,
                user=user,
                client_ip=client_ip,
            )
            if reversed_prompt and reversed_prompt != final_prompt:
                final_prompt = reversed_prompt
                # Clear reference_images so pure text2image endpoints (Imagen/DALL-E/Wanx) don't reject unexpected images
                ref_paths = []

        # Edit modes (image_edit / video_edit): preserve input media aspect ratio when set to auto/match_input
        resolved_aspect_ratio = (aspect_ratio or "").strip()
        if mode in ("image_edit", "video_edit") and resolved_aspect_ratio in ("", "auto", "match_input"):
            probe_target = source_video_path if mode == "video_edit" else (ref_paths[0] if ref_paths else None)
            if probe_target:
                pw, ph = probe_media_dimensions(probe_target)
                if pw and ph:
                    allowed = model_meta.get("aspect_ratios") or (["16:9", "9:16"] if mode == "video_edit" else ["1:1", "16:9", "9:16", "4:3", "3:4"])
                    resolved_aspect_ratio = match_closest_aspect_ratio(pw, ph, allowed, fallback=allowed[0])

        extra_params: Dict[str, Any] = {}
        if chat_messages:
            extra_params["chat_messages"] = chat_messages

        gen_req = GenerationRequest(
            mode=mode,
            model_id=model_meta["id"],
            prompt=final_prompt,
            negative_prompt=negative_prompt,
            aspect_ratio=resolved_aspect_ratio or "16:9",
            duration_sec=duration_sec,
            resolution=(resolution or "").strip(),
            reference_images=ref_paths,
            source_video_path=source_video_path,
            last_frame_image=last_frame_path,
            mask_image_path=mask_image_path,
            extra_params=extra_params,
        )

        general_cfg = db.get_setting("general")
        poll_interval = int(general_cfg.get("poll_interval_sec", 5))
        timeout_sec = int(general_cfg.get("task_timeout_sec", 600))

        adapter = create_adapter(variant, account["credentials"])

        def _on_progress(pct: int, _msg: str) -> None:
            _update_task(task_id, progress=min(99, max(10, int(pct))))

        result = adapter.generate(
            gen_req,
            model_meta,
            poll_interval=poll_interval,
            timeout_sec=timeout_sec,
            progress_cb=_on_progress,
        )
        endpoint_url = result.endpoint_url

        duration_ms = int((time.time() - t0) * 1000)
        if result.media_type == "text":
            reply_text = (result.text_content or result.content_bytes.decode("utf-8", errors="ignore")).strip()
            _update_task(
                task_id,
                status="succeeded",
                progress=100,
                result_text=reply_text,
                finished_at=db.utc_now_iso(),
                duration_ms=duration_ms,
            )
            session_service.attach_text_to_task_message(task_id, reply_text)
        else:
            saved_media = media_service.save_media_bytes(
                user_id=user["id"],
                content=result.content_bytes,
                media_type=result.media_type,
                mime_type=result.mime_type,
                session_id=session_id,
            )
            _update_task(
                task_id,
                status="succeeded",
                progress=100,
                result_media_id=saved_media["id"],
                finished_at=db.utc_now_iso(),
                duration_ms=duration_ms,
            )
            session_service.attach_media_to_task_message(task_id, saved_media["id"])

        telemetry.record_api_log(
            client_ip=client_ip,
            user_id=user["id"],
            username=user["username"],
            session_id=session_id,
            task_id=task_id,
            mode=mode,
            provider=variant["vendor"],
            variant_id=variant["id"],
            account_name=account["name"],
            model_id=model_meta["id"],
            endpoint_url=endpoint_url,
            request_summary=raw_prompt[:500],
            response_summary=result.response_summary,
            http_status=result.http_status,
            status="success",
            latency_ms=duration_ms,
            ttft_ms=result.ttft_ms,
            prompt_tokens=result.prompt_tokens,
            completion_tokens=result.completion_tokens,
            total_tokens=result.total_tokens,
            estimated_cost_usd=float(model_meta.get("estimated_cost_usd", 0.0)),
            request_payload={
                "mode": mode,
                "provider": variant["vendor"],
                "variant_id": variant["id"],
                "account_name": account["name"],
                "model_id": model_meta["id"],
                "endpoint_url": endpoint_url,
                "raw_prompt": raw_prompt,
                "effective_prompt": final_prompt,
                "negative_prompt": negative_prompt,
                "aspect_ratio": resolved_aspect_ratio or aspect_ratio,
                "duration_sec": duration_sec,
                "resolution": resolution,
                "reference_media_ids": reference_media_ids,
                "source_media_id": source_media_id,
                "last_frame_media_id": last_frame_media_id,
            },
            response_payload={
                "http_status": result.http_status,
                "status": "success",
                "media_type": result.media_type,
                "mime_type": result.mime_type,
                "response_summary": result.response_summary,
                "text_content": (result.text_content or "")[:2000],
                "raw_metadata": result.raw_metadata or {},
                "latency_ms": duration_ms,
                "ttft_ms": result.ttft_ms,
                "tokens": {
                    "prompt": result.prompt_tokens,
                    "completion": result.completion_tokens,
                    "total": result.total_tokens,
                },
            },
        )

        # Trigger automatic <=10-turn summarization asynchronously if threshold reached
        session_service.maybe_summarize_session(
            session_id,
            force=False,
            client_ip=client_ip,
            user_id=user["id"],
            username=user["username"],
        )

    except Exception as exc:
        duration_ms = int((time.time() - t0) * 1000)
        raw_err = str(exc)
        low_err = raw_err.lower()
        unavailable_markers = (
            "404", "model_not_found", "model not found", "does not exist",
            "not available", "not supported", "unsupported model", "deprecated",
            "invalid model", "invalid_model", "no access to model", "model is disabled",
        )
        if any(k in low_err for k in unavailable_markers):
            err_msg = f"模型「{model_meta['id']}」当前不可用（{raw_err}），请联系管理员在后台重新拉取可用模型列表。"
        else:
            err_msg = raw_err
        _update_task(
            task_id,
            status="failed",
            progress=100,
            error_message=err_msg,
            finished_at=db.utc_now_iso(),
            duration_ms=duration_ms,
        )
        telemetry.record_api_log(
            client_ip=client_ip,
            user_id=user["id"],
            username=user["username"],
            session_id=session_id,
            task_id=task_id,
            mode=mode,
            provider=variant["vendor"],
            variant_id=variant["id"],
            account_name=account["name"],
            model_id=model_meta["id"],
            endpoint_url=endpoint_url,
            request_summary=raw_prompt[:500],
            response_summary="",
            http_status=500,
            status="error",
            latency_ms=duration_ms,
            error_detail=err_msg,
            request_payload={
                "mode": mode,
                "provider": variant["vendor"],
                "variant_id": variant["id"],
                "account_name": account["name"],
                "model_id": model_meta["id"],
                "endpoint_url": endpoint_url,
                "raw_prompt": raw_prompt,
                "aspect_ratio": aspect_ratio,
                "duration_sec": duration_sec,
                "resolution": resolution,
                "reference_media_ids": reference_media_ids,
                "source_media_id": source_media_id,
                "last_frame_media_id": last_frame_media_id,
            },
            response_payload={
                "http_status": 500,
                "status": "error",
                "error_detail": err_msg,
                "latency_ms": duration_ms,
            },
        )


def get_task(task_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    with db.db_session() as conn:
        if user_id:
            row = conn.execute(
                "SELECT * FROM generation_tasks WHERE id = ? AND user_id = ?",
                (task_id, user_id),
            ).fetchone()
        else:
            row = conn.execute("SELECT * FROM generation_tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        return None
    item = dict(row)
    item["structured_input"] = json.loads(item.pop("structured_input_json", "{}") or "{}")
    if item.get("result_media_id"):
        rec = media_service.get_media_record(item["result_media_id"])
        item["media"] = media_service.format_media_record(rec)
    else:
        item["media"] = None
    return item
