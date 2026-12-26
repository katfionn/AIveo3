"""AIVeo3 Studio Backend — Multi-Provider AI Video/Image Platform, PWA Host & Admin Console."""

import json
import math
import os
import uuid
from typing import Any, Dict

from dotenv import load_dotenv
from flask import Flask, g, jsonify, make_response, request, send_file, send_from_directory
from werkzeug.security import generate_password_hash

import auth
import db
import provider_registry
from adapters import create_adapter
from services import legacy_compat, media_service, prompt_composer, session_service, task_runner, telemetry
from services.webdav_client import WebDAVClient

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(BASE_DIR)
FRONTEND_DIR = os.getenv("AIVEO3_FRONTEND_DIR", os.path.join(PROJECT_ROOT, "Veo3_frontend"))

load_dotenv(os.path.join(PROJECT_ROOT, ".env"))
load_dotenv(os.path.join(BASE_DIR, ".env"))


def create_app() -> Flask:
    app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path="")
    app.config["MAX_CONTENT_LENGTH"] = int(os.getenv("MAX_UPLOAD_MB", "256")) * 1024 * 1024

    db.init_db()
    admin_user = auth.ensure_admin_account()
    if os.getenv("AIVEO3_DISABLE_LEGACY_IMPORT", "0") != "1":
        try:
            legacy_compat.import_legacy_v1_data(
                admin_user_id=admin_user["id"] if isinstance(admin_user, dict) else None,
                base_dir=os.getenv("AIVEO3_LEGACY_BASE_DIR", BASE_DIR),
            )
        except Exception:
            pass

    @app.before_request
    def _guest_write_guard():
        if not request.path.startswith("/api/"):
            return None
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return None
        if request.path in ("/api/auth/login", "/api/auth/logout", "/api/auth/guest"):
            return None
        token = auth.extract_token_from_request()
        if not token:
            return None
        payload = auth.verify_access_token(token)
        if payload and payload.get("role") == "guest":
            return jsonify({"error": "访客体验模式仅支持浏览，请登录正式账号后操作", "code": "GUEST_READ_ONLY"}), 403
        return None

    @app.after_request
    def _cors_and_cache_headers(resp):
        origin = request.headers.get("Origin")
        if origin:
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Access-Control-Allow-Credentials"] = "true"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        path = request.path
        if path.startswith("/styles/") or path.startswith("/js/") or path.startswith("/vendor/"):
            resp.headers.setdefault("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400")
        elif path.startswith("/assets/icons/"):
            resp.headers.setdefault("Cache-Control", "public, max-age=2592000, immutable")
        return resp

    @app.route("/api/<path:_any>", methods=["OPTIONS"])
    def _options_ok(_any):
        return ("", 204)

    # ------------------------------------------------------------------
    # Health, PWA & Frontend Static Hosting
    # ------------------------------------------------------------------
    @app.route("/api/health", methods=["GET"])
    def health():
        return jsonify({"status": "ok", "version": "2.6.0", "time": db.utc_now_iso()})

    @app.route("/", methods=["GET"])
    @app.route("/server-log", methods=["GET"])
    @app.route("/slogs", methods=["GET"])
    @app.route("/server_log", methods=["GET"])
    def serve_index():
        resp = send_from_directory(FRONTEND_DIR, "index.html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    @app.route("/manifest.webmanifest", methods=["GET"])
    def serve_manifest():
        resp = send_from_directory(FRONTEND_DIR, "manifest.webmanifest", mimetype="application/manifest+json")
        resp.headers["Cache-Control"] = "public, max-age=3600"
        return resp

    @app.route("/sw.js", methods=["GET"])
    def serve_sw():
        resp = send_from_directory(FRONTEND_DIR, "sw.js", mimetype="application/javascript")
        resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        resp.headers["Service-Worker-Allowed"] = "/"
        return resp

    @app.route("/vendor/<path:filename>", methods=["GET"])
    def serve_vendor(filename: str):
        safe_name = os.path.basename(filename)
        if not safe_name or safe_name != filename or ".." in filename:
            return ("", 400)
        vendor_dir = os.path.join(FRONTEND_DIR, "vendor")
        cache_dir = os.path.join(os.getenv("AIVEO3_DATA_DIR", os.path.join(BASE_DIR, "data")), "vendor")
        target = os.path.join(vendor_dir, safe_name)
        if not os.path.exists(target):
            alt_target = os.path.join(cache_dir, safe_name)
            if os.path.exists(alt_target):
                target = alt_target
            elif safe_name == "hls.min.js":
                import requests as _req
                mirrors = [
                    "https://registry.npmmirror.com/hls.js/1.5.18/files/dist/hls.min.js",
                    "https://cdn.staticfile.net/hls.js/1.5.18/hls.min.js",
                    "https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js",
                    "https://unpkg.com/hls.js@1.5.18/dist/hls.min.js",
                ]
                for url in mirrors:
                    try:
                        r = _req.get(url, timeout=15)
                        if r.status_code == 200 and len(r.content) > 50000:
                            save_dir = vendor_dir
                            try:
                                os.makedirs(save_dir, exist_ok=True)
                                with open(os.path.join(save_dir, safe_name), "wb") as f:
                                    f.write(r.content)
                                target = os.path.join(save_dir, safe_name)
                            except OSError:
                                os.makedirs(cache_dir, exist_ok=True)
                                with open(alt_target, "wb") as f:
                                    f.write(r.content)
                                target = alt_target
                            break
                    except Exception:
                        continue
        if not os.path.exists(target):
            return ("", 404)
        mime = "application/javascript" if safe_name.endswith(".js") else None
        resp = send_file(target, mimetype=mime)
        resp.headers["Cache-Control"] = "public, max-age=604800"
        return resp

    @app.route("/assets/logo.png", methods=["GET"])
    def serve_logo():
        logo_path = os.path.join(PROJECT_ROOT, "AIveo3_Logo.png")
        if os.path.exists(logo_path):
            resp = send_file(logo_path, mimetype="image/png")
            resp.headers["Cache-Control"] = "public, max-age=604800"
            return resp
        return ("", 404)

    # ------------------------------------------------------------------
    # Authentication
    # ------------------------------------------------------------------
    @app.route("/api/auth/login", methods=["POST"])
    def login():
        body = request.get_json(silent=True) or {}
        username = (body.get("username") or "").strip()
        password = body.get("password") or ""
        if not username or not password:
            return jsonify({"error": "请输入用户名和密码"}), 400
        user = auth.authenticate_user(username, password)
        if not user:
            return jsonify({"error": "用户名或密码错误，或账号已被禁用"}), 401
        token = auth.create_access_token(user)
        resp = make_response(jsonify({"token": token, "user": user}))
        resp.set_cookie(
            "aiveo3_token",
            token,
            httponly=True,
            samesite="Lax",
            max_age=72 * 3600,
        )
        return resp

    @app.route("/api/auth/guest", methods=["POST"])
    def guest_login():
        token = auth.create_guest_token(expire_hours=24)
        resp = make_response(jsonify({"token": token, "user": dict(auth.GUEST_USER)}))
        resp.set_cookie(
            "aiveo3_token",
            token,
            httponly=True,
            samesite="Lax",
            max_age=24 * 3600,
        )
        return resp

    @app.route("/api/auth/logout", methods=["POST"])
    def logout():
        resp = make_response(jsonify({"ok": True}))
        resp.delete_cookie("aiveo3_token")
        return resp

    @app.route("/api/auth/me", methods=["GET"])
    @auth.login_required
    def me():
        general = db.get_setting("general")
        return jsonify(
            {
                "user": g.current_user,
                "site_name": general.get("site_name", "AIVeo3 Studio"),
                "general": {
                    "video_decode_mode": general.get("video_decode_mode", "hardware"),
                },
            }
        )

    # ------------------------------------------------------------------
    # Studio Capabilities, Presets, Capability-Filtered Models & Portfolio
    # ------------------------------------------------------------------
    @app.route("/api/studio/capabilities", methods=["GET"])
    @auth.login_required
    def studio_capabilities():
        return jsonify({"capabilities": provider_registry.list_capabilities()})

    @app.route("/api/studio/presets", methods=["GET"])
    @auth.login_required
    def studio_presets():
        return jsonify(prompt_composer.get_studio_presets())

    @app.route("/api/studio/portfolio", methods=["GET"])
    @auth.login_required
    def studio_portfolio():
        """Return all generated works for the current user across sessions for Portfolio Gallery view."""
        category = (request.args.get("category") or "all").strip()
        q = (request.args.get("q") or "").strip().lower()
        limit = max(1, min(200, int(request.args.get("limit", 80))))

        with db.db_session() as conn:
            rows = conn.execute(
                """
                SELECT m.id AS message_id, m.session_id, m.turn_index, m.mode, m.prompt, m.display_prompt, m.created_at,
                       s.title AS session_title, t.model_id, t.provider, t.duration_ms,
                       ma.id AS media_id, ma.media_type, ma.filename, ma.mime_type, ma.size_bytes,
                       ma.storage_type, ma.thumb_path
                FROM session_messages m
                JOIN sessions s ON s.id = m.session_id
                JOIN media_assets ma ON ma.id = m.media_id
                LEFT JOIN generation_tasks t ON t.id = m.task_id
                WHERE s.user_id = ? AND m.media_id IS NOT NULL
                ORDER BY m.created_at DESC
                LIMIT ?
                """,
                (auth.get_effective_read_user_id(g.current_user), limit),
            ).fetchall()

        items = []
        for r in rows:
            d = dict(r)
            mode = d["mode"] or ""
            mtype = d["media_type"] or "image"
            if category == "video" and mtype != "video":
                continue
            if category == "image" and mtype != "image":
                continue
            if category == "commercial" and mode not in ("tvc", "ecommerce"):
                continue
            if q and q not in (d["prompt"] or "").lower() and q not in (d["session_title"] or "").lower() and q not in (d["model_id"] or "").lower():
                continue
            items.append(
                {
                    "message_id": d["message_id"],
                    "session_id": d["session_id"],
                    "session_title": d["session_title"],
                    "turn_index": d["turn_index"],
                    "mode": mode,
                    "prompt": (d.get("display_prompt") or "").strip() or d["prompt"],
                    "compiled_prompt": d["prompt"],
                    "model_id": d["model_id"] or "",
                    "provider": d["provider"] or "",
                    "duration_ms": d["duration_ms"] or 0,
                    "created_at": d["created_at"],
                    "media": {
                        "id": d["media_id"],
                        "media_type": mtype,
                        "filename": d["filename"],
                        "mime_type": d["mime_type"],
                        "size_bytes": d["size_bytes"],
                        "storage_type": d["storage_type"],
                        "thumb_url": f"/api/media/{d['media_id']}/thumb" if d["thumb_path"] else None,
                        "file_url": f"/api/media/{d['media_id']}/file",
                        "hls_url": f"/api/media/{d['media_id']}/hls/index.m3u8" if mtype == "video" else None,
                    },
                }
            )
        return jsonify({"items": items, "total": len(items)})

    @app.route("/api/models", methods=["GET"])
    @auth.login_required
    def list_available_models():
        capability = (request.args.get("capability") or "").strip() or None
        accounts = db.list_provider_accounts(include_secrets=False)
        if capability == "text_chat":
            picked = provider_registry.select_priority_text_model(accounts)
            return jsonify({
                "capability": capability,
                "models": [picked] if picked else [],
                "auto_routed": True,
            })
        models = provider_registry.filter_models_for_accounts(accounts, capability=capability)
        supported_caps = sorted({c for m in models for c in (m.get("capabilities") or [])})
        return jsonify({
            "capability": capability,
            "models": models,
            "supported_capabilities": supported_caps,
            "auto_routed": False,
        })

    # ------------------------------------------------------------------
    # Media Upload, Programmatic Thumbnails & WebDAV Transparent Fetch
    # ------------------------------------------------------------------
    @app.route("/api/media/upload", methods=["POST"])
    @auth.login_required
    def upload_media():
        file = request.files.get("file") or request.files.get("image")
        if not file or not file.filename:
            return jsonify({"error": "请选择要上传的文件"}), 400
        mime_type = file.mimetype or "application/octet-stream"
        media_type = "image"
        if mime_type.startswith("video/"):
            media_type = "video"
        elif mime_type.startswith("audio/"):
            media_type = "audio"
        ext = os.path.splitext(file.filename)[1].lower()
        content = file.read()
        if not content:
            return jsonify({"error": "上传文件内容为空"}), 400
        session_id = request.form.get("session_id") or None
        saved = media_service.save_media_bytes(
            user_id=g.current_user["id"],
            content=content,
            media_type=media_type,
            mime_type=mime_type,
            ext=ext or None,
            session_id=session_id,
            asset_source="attachment",
            original_filename=file.filename,
        )
        return jsonify({"media": saved}), 201

    @app.route("/api/media/library", methods=["GET"])
    @auth.login_required
    def list_user_media_library():
        """List user's uploaded attachments and generated assets for @ mention picker."""
        read_uid = auth.get_effective_read_user_id(g.current_user)
        mtype = (request.args.get("media_type") or "").strip().lower()
        asset_source = (request.args.get("asset_source") or "").strip().lower()
        q = (request.args.get("q") or "").strip().lower()
        limit = max(1, min(100, int(request.args.get("limit", 40))))

        clauses = ["user_id = ?"]
        params = [read_uid]
        if mtype in ("image", "video", "audio"):
            clauses.append("media_type = ?")
            params.append(mtype)
        if asset_source in ("attachment", "generated"):
            clauses.append("asset_source = ?")
            params.append(asset_source)
        if q:
            clauses.append("LOWER(filename) LIKE ?")
            params.append(f"%{q}%")

        where_sql = " AND ".join(clauses)
        with db.db_session() as conn:
            rows = conn.execute(
                f"SELECT * FROM media_assets WHERE {where_sql} ORDER BY created_at DESC LIMIT ?",
                params + [limit],
            ).fetchall()
        items = [media_service.format_media_record(dict(r)) for r in rows]
        return jsonify({"items": items, "total": len(items)})

    @app.route("/api/media/<media_id>/hls/<path:filename>", methods=["GET"])
    @auth.login_required
    def get_media_hls(media_id: str, filename: str):
        safe_name = os.path.basename(filename)
        if not safe_name or safe_name != filename or ".." in filename:
            return jsonify({"error": "无效的分段路径"}), 400
        try:
            hls_dir, _rec = media_service.ensure_hls_stream(media_id)
        except FileNotFoundError:
            return jsonify({"error": "视频资源不存在"}), 404
        except Exception as exc:
            return jsonify({"error": f"视频分段流准备失败: {exc}"}), 502

        target = os.path.join(hls_dir, safe_name)
        if not os.path.exists(target):
            return jsonify({"error": "分段文件不存在"}), 404

        if safe_name.endswith(".m3u8"):
            mime = "application/vnd.apple.mpegurl"
            cache_hdr = "public, max-age=3600"
        else:
            mime = "video/mp4"
            cache_hdr = "public, max-age=31536000, immutable"

        resp = send_file(target, mimetype=mime, conditional=True)
        resp.headers["Cache-Control"] = cache_hdr
        return resp

    @app.route("/api/media/<media_id>/thumb", methods=["GET"])
    @auth.login_required
    def get_media_thumb(media_id: str):
        rec = media_service.get_media_record(media_id)
        if not rec or not rec.get("thumb_path") or not os.path.exists(rec["thumb_path"]):
            return jsonify({"error": "缩略图不存在"}), 404
        resp = send_file(rec["thumb_path"], mimetype="image/webp")
        resp.headers["Cache-Control"] = "public, max-age=86400, immutable"
        return resp

    @app.route("/api/media/<media_id>/file", methods=["GET"])
    @auth.login_required
    def get_media_file(media_id: str):
        try:
            local_path, rec = media_service.ensure_local_file(media_id)
        except FileNotFoundError:
            return jsonify({"error": "媒体文件不存在"}), 404
        except Exception as exc:
            return jsonify({"error": f"拉取媒体文件失败: {exc}"}), 502
        as_attachment = request.args.get("download") == "1"
        return send_file(
            local_path,
            mimetype=rec["mime_type"],
            as_attachment=as_attachment,
            download_name=rec["filename"],
            conditional=True,
        )

    # ------------------------------------------------------------------
    # Multi-Session Management (Context & Summarization Run Silently via Env)
    # ------------------------------------------------------------------
    @app.route("/api/sessions", methods=["GET"])
    @auth.login_required
    def list_sessions():
        items = [session_service.sanitize_session_for_ui(s) for s in session_service.list_sessions(auth.get_effective_read_user_id(g.current_user))]
        return jsonify({"sessions": items})

    @app.route("/api/sessions", methods=["POST"])
    @auth.login_required
    def create_session():
        body = request.get_json(silent=True) or {}
        sess = session_service.create_session(
            user_id=g.current_user["id"],
            title=body.get("title") or "新创作会话",
            mode=body.get("mode") or "text2video",
        )
        return jsonify({"session": session_service.sanitize_session_for_ui(sess)}), 201

    @app.route("/api/sessions/<session_id>", methods=["GET"])
    @auth.login_required
    def get_session_detail(session_id: str):
        sess = session_service.get_session(session_id, auth.get_effective_read_user_id(g.current_user))
        if not sess:
            return jsonify({"error": "会话不存在"}), 404
        messages = session_service.get_session_messages(session_id)
        return jsonify({"session": session_service.sanitize_session_for_ui(sess), "messages": messages})

    @app.route("/api/sessions/<session_id>", methods=["PATCH"])
    @auth.login_required
    def rename_session(session_id: str):
        body = request.get_json(silent=True) or {}
        sess = session_service.update_session_title(session_id, g.current_user["id"], body.get("title") or "")
        if not sess:
            return jsonify({"error": "会话不存在"}), 404
        return jsonify({"session": session_service.sanitize_session_for_ui(sess)})

    @app.route("/api/sessions/<session_id>", methods=["DELETE"])
    @auth.login_required
    def delete_session(session_id: str):
        ok = session_service.delete_session(session_id, g.current_user["id"])
        if not ok:
            return jsonify({"error": "会话不存在"}), 404
        return jsonify({"ok": True})

    # ------------------------------------------------------------------
    # Unified Generation Endpoint (All 7 Studio Modes)
    # ------------------------------------------------------------------
    @app.route("/api/generate", methods=["POST"])
    @auth.login_required
    def generate():
        body = request.get_json(silent=True) or {}
        mode = (body.get("mode") or "text2video").strip()
        account_id = (body.get("account_id") or "").strip()
        model_id = (body.get("model_id") or "").strip()
        session_id = (body.get("session_id") or "").strip()

        if mode == "text_chat":
            # Text models are strictly routed by backend channel priority (not manually selectable)
            picked_text = provider_registry.select_priority_text_model(
                db.list_provider_accounts(include_secrets=False)
            )
            if not picked_text:
                return jsonify({"error": "后台尚未配置并启用可用的文本对话模型，请前往「模型管理」启用文本模型"}), 400
            account_id = picked_text["account_id"]
            model_id = picked_text["model_id"]
        elif not account_id or not model_id:
            return jsonify({"error": "请先选择可用的服务商与模型"}), 400

        if not session_id:
            sess = session_service.create_session(g.current_user["id"], mode=mode)
            session_id = sess["id"]
        else:
            sess = session_service.get_session(session_id, g.current_user["id"])
            if not sess:
                return jsonify({"error": "指定会话不存在"}), 404

        structured = dict(body.get("structured") or {})
        raw_user_prompt = (body.get("prompt") or "").strip()
        prompt = raw_user_prompt
        display_prompt = raw_user_prompt
        negative_prompt = (body.get("negative_prompt") or "").strip()
        default_ar = "match_input" if mode in ("image_edit", "video_edit") else "16:9"
        aspect_ratio = (body.get("aspect_ratio") or default_ar).strip()
        duration_sec = int(body.get("duration_sec") or 5)
        resolution = (body.get("resolution") or "").strip()
        ref_media_ids = list(body.get("reference_media_ids") or [])
        source_media_id = body.get("source_media_id") or None
        last_frame_media_id = body.get("last_frame_media_id") or None
        mask_media_id = body.get("mask_media_id") or None
        input_media_entries = []

        try:
            if mode == "tvc":
                prompt, tvc_neg, tvc_meta = prompt_composer.compose_tvc_prompt(structured)
                negative_prompt = ", ".join(p for p in [negative_prompt, tvc_neg] if p)
                aspect_ratio = tvc_meta["aspect_ratio"]
                # Keep user-facing display clean (structured fields + uploads only, no compiled preset wall)
                display_prompt = ""
                for key, lbl in [
                    ("product_image_id", "产品主图"),
                    ("spokesperson_image_id", "代言人参考"),
                    ("scene_image_id", "场景参考"),
                ]:
                    if structured.get(key):
                        input_media_entries.append({"id": structured[key], "label": lbl})
                ref_media_ids = [e["id"] for e in input_media_entries]
            elif mode == "ecommerce":
                prompt, eco_neg, eco_meta = prompt_composer.compose_ecommerce_prompt(structured)
                negative_prompt = ", ".join(p for p in [negative_prompt, eco_neg] if p)
                aspect_ratio = eco_meta["aspect_ratio"]
                display_prompt = ""
                for key, lbl in [
                    ("product_image_id", "产品主图"),
                    ("model_image_id", "模特参考"),
                    ("composition_ref_id", "构图参考"),
                ]:
                    if structured.get(key):
                        input_media_entries.append({"id": structured[key], "label": lbl})
                ref_media_ids = [e["id"] for e in input_media_entries]
            elif mode == "text_chat":
                if not prompt:
                    return jsonify({"error": "请输入对话内容"}), 400
                dedup_refs = []
                for mid in ref_media_ids:
                    if mid and mid not in dedup_refs:
                        dedup_refs.append(mid)
                ref_media_ids = dedup_refs
                for mid in ref_media_ids:
                    input_media_entries.append({"id": mid, "label": "参考图"})
            elif mode in ("video_edit", "video_extend"):
                if not source_media_id:
                    return jsonify({"error": "视频编辑/续写模式必须先选择源视频"}), 400
                if not prompt:
                    display_prompt = "（自动识别视频修改意图）" if mode == "video_edit" else "（自动识别视频续写意图）"
                input_media_entries.append({"id": source_media_id, "label": "源视频"})
                if last_frame_media_id:
                    input_media_entries.append({"id": last_frame_media_id, "label": "目标尾帧"})
                dedup_refs = []
                for mid in ref_media_ids:
                    if mid and mid != source_media_id and mid not in dedup_refs:
                        dedup_refs.append(mid)
                        input_media_entries.append({"id": mid, "label": "参考素材"})
                ref_media_ids = dedup_refs
            elif mode == "image_edit":
                dedup_refs = []
                for mid in ref_media_ids:
                    if mid and mid not in dedup_refs:
                        dedup_refs.append(mid)
                ref_media_ids = dedup_refs
                if not source_media_id and ref_media_ids:
                    source_media_id = ref_media_ids[0]
                    ref_media_ids = ref_media_ids[1:]
                if not source_media_id and not ref_media_ids:
                    return jsonify({"error": "图片编辑模式必须先选择要编辑的源图片"}), 400
                if not prompt:
                    display_prompt = "（自动识别图片修改意图）"
                if source_media_id:
                    input_media_entries.append({"id": source_media_id, "label": "待修原图"})
                if mask_media_id:
                    input_media_entries.append({"id": mask_media_id, "label": "画笔蒙版"})
                for mid in ref_media_ids:
                    if mid and mid != source_media_id:
                        input_media_entries.append({"id": mid, "label": "融合参考图"})
            else:
                if not prompt:
                    return jsonify({"error": "请输入创作提示词"}), 400
                dedup_refs = []
                for mid in ref_media_ids:
                    if mid and mid not in dedup_refs:
                        dedup_refs.append(mid)
                ref_media_ids = dedup_refs
                if last_frame_media_id and mode == "first_last_frame":
                    if not any(e.get("id") == last_frame_media_id for e in input_media_entries):
                        input_media_entries.append({"id": last_frame_media_id, "label": "尾帧图片"})
                for idx, mid in enumerate(ref_media_ids):
                    if mode in ("img2video", "first_last_frame") and idx == 0:
                        lbl = "首帧图片"
                    elif mode == "ref2image":
                        lbl = "参考图"
                    elif mode == "ref2video":
                        lbl = "参考素材"
                    else:
                        lbl = "参考素材"
                    input_media_entries.append({"id": mid, "label": lbl})

            # Merge @-mentioned media assets into references and inject explicit mapping context
            mentioned_media = list(body.get("mentioned_media") or [])
            if mentioned_media:
                mention_notes = []
                for idx_m, mm in enumerate(mentioned_media, start=1):
                    if not isinstance(mm, dict):
                        continue
                    mid = str(mm.get("media_id") or mm.get("id") or "").strip()
                    tag = str(mm.get("ref_tag") or mm.get("tag") or f"@素材{idx_m}").strip()
                    fname = str(mm.get("name") or mm.get("filename") or "").strip()
                    if mid:
                        if mid != source_media_id and mid not in ref_media_ids:
                            ref_media_ids.append(mid)
                        if not any(e.get("id") == mid for e in input_media_entries):
                            input_media_entries.append({"id": mid, "label": tag})
                        ref_num = (ref_media_ids.index(mid) + 1) if mid in ref_media_ids else 1
                        mention_notes.append(f"{tag} -> Reference Asset #{ref_num} ({fname or mid[:8]})")
                if mention_notes:
                    prefix = f"{prompt}\n" if prompt else ""
                    prompt = f"{prefix}[Referenced Assets Mapping: {'; '.join(mention_notes)}]"

            # For template modes (tvc / ecommerce), inject explicit index-to-role mapping for models lacking native named slots
            if mode in ("tvc", "ecommerce") and input_media_entries:
                role_map = "; ".join(f"Reference Image #{i + 1}: {e['label']}" for i, e in enumerate(input_media_entries))
                prompt = f"{prompt} [Reference Image Roles: {role_map}]"

            # Dual-mode canvas inpaint: when using composite_inpaint (highlighted region merged onto source image)
            if mode == "image_edit" and body.get("composite_inpaint") and not mask_media_id:
                eff_edit = prompt or "Modify the highlighted region naturally and seamlessly."
                prompt = (
                    "The attached image contains a semi-transparent blue/violet brush highlight marking the exact target region to modify. "
                    "Edit ONLY the highlighted region according to the instruction below, seamlessly blend lighting and edges, "
                    "remove the highlight overlay completely in the output, and keep all unhighlighted areas identical to the original image. "
                    f"Edit instruction: {eff_edit}"
                )

            # Preserve aspect_ratio & duration in structured metadata for waterfall display
            structured.setdefault("_aspect_ratio", aspect_ratio)
            if mode in ("text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend", "tvc"):
                structured.setdefault("_duration_sec", duration_sec)
                if resolution:
                    structured.setdefault("_resolution", resolution)

            # Context memory is controlled strictly via deployment env vars
            env_ctx_cfg = session_service.get_context_summary_env_config()
            task = task_runner.submit_task(
                user=g.current_user,
                client_ip=auth.get_client_ip(),
                session_id=session_id,
                mode=mode,
                account_id=account_id,
                model_id=model_id,
                prompt=prompt,
                display_prompt=display_prompt,
                input_media_ids=input_media_entries,
                negative_prompt=negative_prompt,
                aspect_ratio=aspect_ratio,
                duration_sec=duration_sec,
                resolution=resolution,
                reference_media_ids=ref_media_ids,
                source_media_id=source_media_id,
                last_frame_media_id=last_frame_media_id,
                mask_media_id=mask_media_id,
                structured_input=structured,
                use_session_context=env_ctx_cfg["memory_enabled"],
            )
            return jsonify({"task": task, "session_id": session_id}), 202
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400

    @app.route("/api/tasks/<task_id>", methods=["GET"])
    @auth.login_required
    def get_task_status(task_id: str):
        uid = None if g.current_user["role"] == "admin" else g.current_user["id"]
        task = task_runner.get_task(task_id, user_id=uid)
        if not task:
            return jsonify({"error": "任务不存在"}), 404
        return jsonify({"task": task})

    # ------------------------------------------------------------------
    # Admin Console — Providers & Accounts
    # ------------------------------------------------------------------
    @app.route("/api/admin/providers/catalog", methods=["GET"])
    @auth.admin_required
    def admin_providers_catalog():
        return jsonify(provider_registry.load_providers_config())

    @app.route("/api/admin/providers/fetch-models", methods=["POST"])
    @auth.admin_required
    def admin_fetch_live_models():
        body = request.get_json(silent=True) or {}
        variant_id = (body.get("variant_id") or "").strip()
        credentials = body.get("credentials") or {}
        variant = provider_registry.get_variant(variant_id)
        if not variant:
            return jsonify({"ok": False, "error": f"无效的服务商变体: {variant_id}"}), 400
        res = provider_registry.fetch_live_models_from_api(variant, credentials)
        return jsonify(res), 200


    @app.route("/api/admin/providers/test-connection", methods=["POST"])
    @auth.admin_required
    def admin_test_provider_draft():
        body = request.get_json(silent=True) or {}
        variant_id = (body.get("variant_id") or "").strip()
        variant = provider_registry.get_variant(variant_id)
        if not variant:
            return jsonify({"ok": False, "message": f"无效的服务商变体: {variant_id}"}), 400
        creds = dict(body.get("credentials") or {})
        extra_config = body.get("extra_config") or {}
        if isinstance(extra_config, dict) and extra_config.get("base_url_override"):
            creds["custom_base_url"] = str(extra_config["base_url_override"]).strip()
        adapter = create_adapter(variant, creds)
        try:
            res = adapter.test_connection()
            return jsonify(res)
        except Exception as exc:
            return jsonify({"ok": False, "message": str(exc)}), 200

    @app.route("/api/admin/accounts", methods=["GET"])
    @auth.admin_required
    def admin_list_accounts():
        accounts = db.list_provider_accounts(include_secrets=False)
        for acc in accounts:
            variant = provider_registry.get_variant(acc["variant_id"])
            if variant:
                acc["models_catalog"] = provider_registry.get_account_models_catalog(acc, variant)
        active_text = provider_registry.select_priority_text_model(accounts)
        return jsonify({"accounts": accounts, "active_text_model": active_text})

    @app.route("/api/admin/accounts", methods=["POST"])
    @auth.admin_required
    def admin_create_account():
        body = request.get_json(silent=True) or {}
        name = (body.get("name") or "").strip()
        variant_id = (body.get("variant_id") or "").strip()
        credentials = body.get("credentials") or {}
        enabled_models = body.get("enabled_models") or []
        models_catalog = body.get("models_catalog") or []
        extra_config = dict(body.get("extra_config") or {}) if isinstance(body.get("extra_config"), dict) else {}
        is_enabled = bool(body.get("is_enabled", True))
        priority = int(body.get("priority", 100))

        variant = provider_registry.get_variant(variant_id)
        if not variant:
            return jsonify({"error": f"无效的服务商变体: {variant_id}"}), 400
        if not name:
            name = variant["name"]

        credentials = dict(credentials)
        if "base_url_override" in extra_config:
            override_url = str(extra_config.get("base_url_override") or "").strip()
            if override_url:
                credentials["custom_base_url"] = override_url
            else:
                credentials.pop("custom_base_url", None)

        for field in variant.get("config_fields", []):
            if field.get("required") and not str(credentials.get(field["key"], "")).strip():
                return jsonify({"error": f"缺少必填配置字段: {field['label']}"}), 400

        # Build models_catalog from live-fetched metadata or infer from enabled_models
        normalized_catalog = []
        seen_ids = set()
        for item in models_catalog:
            if isinstance(item, dict) and item.get("id"):
                mid = str(item["id"]).strip()
                if mid and mid not in seen_ids:
                    seen_ids.add(mid)
                    normalized_catalog.append(provider_registry.normalize_model_meta(variant, item))
        for mid in enabled_models:
            mid = str(mid).strip()
            if mid and mid not in seen_ids:
                seen_ids.add(mid)
                normalized_catalog.append(provider_registry.infer_model_meta(variant, mid))

        if not enabled_models and normalized_catalog:
            enabled_models = [m["id"] for m in normalized_catalog]

        acc_id = str(uuid.uuid4())
        now = db.utc_now_iso()
        with db.db_session() as conn:
            conn.execute(
                """
                INSERT INTO provider_accounts (
                    id, name, provider, variant_id, credentials_json, enabled_models_json,
                    models_catalog_json, extra_config_json, is_enabled, priority, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    acc_id,
                    name,
                    variant["vendor"],
                    variant_id,
                    json.dumps(credentials, ensure_ascii=False),
                    json.dumps(enabled_models, ensure_ascii=False),
                    json.dumps(normalized_catalog, ensure_ascii=False),
                    json.dumps(extra_config, ensure_ascii=False),
                    1 if is_enabled else 0,
                    priority,
                    now,
                    now,
                ),
            )
        return jsonify({"id": acc_id, "ok": True, "account": db.get_provider_account(acc_id, include_secrets=False)}), 201

    @app.route("/api/admin/accounts/<account_id>", methods=["GET"])
    @auth.admin_required
    def admin_get_account(account_id: str):
        acc = db.get_provider_account(account_id, include_secrets=False)
        if not acc:
            return jsonify({"error": "服务商账号不存在"}), 404
        variant = provider_registry.get_variant(acc["variant_id"])
        if variant:
            acc["models_catalog"] = provider_registry.get_account_models_catalog(acc, variant)
        return jsonify({"account": acc})

    @app.route("/api/admin/accounts/<account_id>", methods=["PUT"])
    @auth.admin_required
    def admin_update_account(account_id: str):
        existing = db.get_provider_account(account_id, include_secrets=True)
        if not existing:
            return jsonify({"error": "服务商账号不存在"}), 404
        body = request.get_json(silent=True) or {}
        name = (body.get("name") or existing["name"]).strip()
        variant_id = (body.get("variant_id") or existing["variant_id"]).strip()
        variant = provider_registry.get_variant(variant_id)
        if not variant:
            return jsonify({"error": f"无效的服务商变体: {variant_id}"}), 400
        provider_vendor = variant["vendor"]

        is_enabled = bool(body.get("is_enabled", existing["is_enabled"]))
        priority = int(body.get("priority", existing["priority"]))
        enabled_models = body.get("enabled_models", existing["enabled_models"])
        models_catalog = body.get("models_catalog", existing.get("models_catalog") or [])
        extra_config = dict(existing.get("extra_config") or {})
        if isinstance(body.get("extra_config"), dict):
            extra_config.update(body["extra_config"])

        new_creds = dict(existing["credentials"])
        for k, v in (body.get("credentials") or {}).items():
            if isinstance(v, str) and ("****" in v or (v == "" and any(s in k.lower() for s in ("key", "token", "secret", "password")))):
                continue
            if v is not None:
                new_creds[k] = v

        # Sync custom_base_url if provided in extra_config
        if "base_url_override" in extra_config:
            override_url = str(extra_config.get("base_url_override") or "").strip()
            if override_url:
                new_creds["custom_base_url"] = override_url
            else:
                new_creds.pop("custom_base_url", None)

        # Preserve previously persisted official_meta when saving account updates
        existing_catalog_by_id = {
            str(m.get("id") or "").strip(): m
            for m in (existing.get("models_catalog") or [])
            if isinstance(m, dict) and m.get("id")
        }

        # Normalize models_catalog so every enabled model has metadata
        normalized_catalog = []
        seen_ids = set()
        for item in (models_catalog or []):
            if isinstance(item, dict) and item.get("id"):
                mid = str(item["id"]).strip()
                if mid and mid not in seen_ids:
                    seen_ids.add(mid)
                    item_copy = dict(item)
                    if not item_copy.get("is_custom") and not item_copy.get("official_meta") and not item_copy.get("_raw_api_meta"):
                        prev = existing_catalog_by_id.get(mid)
                        if prev and prev.get("official_meta"):
                            item_copy["official_meta"] = prev["official_meta"]
                    normalized_catalog.append(provider_registry.normalize_model_meta(variant, item_copy))
        for mid in (enabled_models or []):
            mid = str(mid).strip()
            if mid and mid not in seen_ids:
                seen_ids.add(mid)
                prev = existing_catalog_by_id.get(mid)
                if prev and prev.get("official_meta"):
                    normalized_catalog.append(
                        provider_registry.infer_model_meta(variant, mid, raw_api_meta=prev["official_meta"])
                    )
                else:
                    normalized_catalog.append(provider_registry.infer_model_meta(variant, mid))

        now = db.utc_now_iso()
        with db.db_session() as conn:
            conn.execute(
                """
                UPDATE provider_accounts
                SET name = ?, provider = ?, variant_id = ?, credentials_json = ?,
                    enabled_models_json = ?, models_catalog_json = ?, extra_config_json = ?,
                    is_enabled = ?, priority = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    name,
                    provider_vendor,
                    variant_id,
                    json.dumps(new_creds, ensure_ascii=False),
                    json.dumps(enabled_models, ensure_ascii=False),
                    json.dumps(normalized_catalog, ensure_ascii=False),
                    json.dumps(extra_config, ensure_ascii=False),
                    1 if is_enabled else 0,
                    priority,
                    now,
                    account_id,
                ),
            )
        return jsonify({"ok": True, "account": db.get_provider_account(account_id, include_secrets=False)})

    @app.route("/api/admin/accounts/<account_id>", methods=["DELETE"])
    @auth.admin_required
    def admin_delete_account(account_id: str):
        with db.db_session() as conn:
            cur = conn.execute("DELETE FROM provider_accounts WHERE id = ?", (account_id,))
        if cur.rowcount == 0:
            return jsonify({"error": "服务商账号不存在"}), 404
        return jsonify({"ok": True})

    @app.route("/api/admin/accounts/<account_id>/test", methods=["POST"])
    @auth.admin_required
    def admin_test_account(account_id: str):
        acc = db.get_provider_account(account_id, include_secrets=True)
        if not acc:
            return jsonify({"error": "服务商账号不存在"}), 404
        body = request.get_json(silent=True) or {}
        variant_id = (body.get("variant_id") or acc["variant_id"]).strip()
        variant = provider_registry.get_variant(variant_id) or provider_registry.get_variant(acc["variant_id"])
        merged_creds = dict(acc["credentials"])
        for k, v in (body.get("credentials") or {}).items():
            if isinstance(v, str) and ("****" in v or (v == "" and any(s in k.lower() for s in ("key", "token", "secret", "password")))):
                continue
            if v is not None:
                merged_creds[k] = v
        adapter = create_adapter(variant, merged_creds)
        try:
            res = adapter.test_connection()
            return jsonify(res)
        except Exception as exc:
            return jsonify({"ok": False, "message": str(exc)}), 200

    @app.route("/api/admin/accounts/<account_id>/sync-models", methods=["POST"])
    @auth.admin_required
    def admin_sync_account_models(account_id: str):
        acc = db.get_provider_account(account_id)
        if not acc:
            return jsonify({"ok": False, "error": "服务商账号不存在"}), 404
        variant = provider_registry.get_variant(acc["variant_id"])
        if not variant:
            return jsonify({"ok": False, "error": "服务商变体配置不存在"}), 400
        res = provider_registry.fetch_live_models_from_api(variant, acc["credentials"])
        if not res.get("ok"):
            return jsonify(res), 200
        fetched_models = res.get("models") or []
        prev_catalog = acc.get("models_catalog") or []
        prev_by_id = {
            str(m.get("id") or "").strip(): m
            for m in prev_catalog
            if isinstance(m, dict) and m.get("id")
        }
        prev_enabled = set(acc.get("enabled_models") or [])

        # Refresh official models while preserving admin alias/cost tweaks
        merged_models = []
        merged_ids = set()
        for fm in fetched_models:
            mid = str(fm.get("id") or "").strip()
            if not mid or mid in merged_ids:
                continue
            merged_ids.add(mid)
            item = dict(fm)
            prev = prev_by_id.get(mid)
            if prev and not prev.get("is_custom"):
                if prev.get("name") and prev["name"] != mid and prev["name"] != item.get("name"):
                    item["name"] = prev["name"]
                if prev.get("estimated_cost_usd") is not None:
                    try:
                        item["estimated_cost_usd"] = float(prev["estimated_cost_usd"])
                    except (TypeError, ValueError):
                        pass
            merged_models.append(item)

        # CRITICAL: Never wipe out user-added custom models (is_custom=True) when syncing official models
        preserved_custom_ids = []
        for pm in prev_catalog:
            if isinstance(pm, dict) and pm.get("is_custom") and pm.get("id"):
                cid = str(pm["id"]).strip()
                if cid and cid not in merged_ids:
                    merged_ids.add(cid)
                    merged_models.append(provider_registry.normalize_model_meta(variant, pm))
                    preserved_custom_ids.append(cid)

        all_ids = [m["id"] for m in merged_models]
        new_enabled = [mid for mid in all_ids if mid in prev_enabled]
        if not new_enabled:
            new_enabled = [m["id"] for m in merged_models if m.get("recommended_media")] or all_ids
        with db.db_session() as conn:
            conn.execute(
                "UPDATE provider_accounts SET models_catalog_json = ?, enabled_models_json = ?, updated_at = ? WHERE id = ?",
                (
                    json.dumps(merged_models, ensure_ascii=False),
                    json.dumps(new_enabled, ensure_ascii=False),
                    db.utc_now_iso(),
                    account_id,
                ),
            )
        res["models"] = merged_models
        res["enabled_models"] = new_enabled
        res["preserved_custom_count"] = len(preserved_custom_ids)
        return jsonify(res), 200

    @app.route("/api/admin/accounts/<account_id>/models/<path:model_id>", methods=["PUT"])
    @auth.admin_required
    def admin_update_single_model(account_id: str, model_id: str):
        acc = db.get_provider_account(account_id, include_secrets=False)
        if not acc:
            return jsonify({"error": "服务商账号不存在"}), 404
        variant = provider_registry.get_variant(acc["variant_id"])
        if not variant:
            return jsonify({"error": "服务商变体配置不存在"}), 400
        body = request.get_json(silent=True) or {}
        mid = model_id.strip()
        catalog = provider_registry.get_account_models_catalog(acc, variant)
        enabled_list = list(acc.get("enabled_models") or [])

        if "enabled" in body:
            want_enabled = bool(body.get("enabled"))
            if want_enabled and mid not in enabled_list:
                enabled_list.append(mid)
            elif not want_enabled and mid in enabled_list:
                enabled_list = [x for x in enabled_list if x != mid]

        target_idx = next((i for i, m in enumerate(catalog) if m.get("id") == mid), None)
        base_meta = dict(catalog[target_idx]) if target_idx is not None else provider_registry.infer_model_meta(variant, mid)
        is_custom_model = bool(base_meta.get("is_custom", False))

        # CRITICAL INVARIANT:
        # Custom models (is_custom=True) allow full parameter/capability editing.
        # Official synced models (is_custom=False) only allow display alias & cost edits;
        # their official capabilities, media_type, aspect_ratios, durations remain read-only.
        if is_custom_model:
            editable_fields = (
                "name",
                "media_type",
                "capabilities",
                "aspect_ratios",
                "durations",
                "supports_canvas_edit",
                "supports_negative_prompt",
                "estimated_cost_usd",
                "api_protocol",
            )
        else:
            editable_fields = ("name", "estimated_cost_usd")

        has_meta_edit = any(k in body for k in editable_fields)
        if has_meta_edit:
            for k in editable_fields:
                if k in body and body[k] is not None:
                    base_meta[k] = body[k]
            base_meta["is_custom"] = is_custom_model
            updated_meta = provider_registry.normalize_model_meta(variant, base_meta)
            if target_idx is not None:
                catalog[target_idx] = updated_meta
            else:
                catalog.append(updated_meta)
        elif target_idx is None:
            catalog.append(base_meta)

        now = db.utc_now_iso()
        with db.db_session() as conn:
            conn.execute(
                "UPDATE provider_accounts SET enabled_models_json = ?, models_catalog_json = ?, updated_at = ? WHERE id = ?",
                (
                    json.dumps(enabled_list, ensure_ascii=False),
                    json.dumps(catalog, ensure_ascii=False),
                    now,
                    account_id,
                ),
            )
        refreshed = db.get_provider_account(account_id, include_secrets=False)
        if refreshed:
            refreshed["models_catalog"] = provider_registry.get_account_models_catalog(refreshed, variant)
        return jsonify({"ok": True, "account": refreshed, "model": next((m for m in catalog if m.get("id") == mid), base_meta)})


    # ------------------------------------------------------------------
    # Admin Console — Global Media Library
    # ------------------------------------------------------------------
    @app.route("/api/admin/media", methods=["GET"])
    @auth.admin_required
    def admin_list_media():
        user_id = (request.args.get("user_id") or "").strip()
        storage_type = (request.args.get("storage_type") or "").strip()
        media_type = (request.args.get("media_type") or "").strip()
        asset_source = (request.args.get("asset_source") or "").strip()
        q = (request.args.get("q") or "").strip().lower()
        page = max(1, int(request.args.get("page", 1)))
        page_size = max(1, min(100, int(request.args.get("page_size", request.args.get("limit", 15)))))
        offset = (page - 1) * page_size

        clauses, params = [], []
        if user_id:
            clauses.append("ma.user_id = ?")
            params.append(user_id)
        if storage_type in ("local", "webdav"):
            clauses.append("ma.storage_type = ?")
            params.append(storage_type)
        if media_type == "attachment":
            clauses.append("ma.asset_source = 'attachment'")
        elif media_type in ("image", "video", "audio"):
            clauses.append("ma.media_type = ?")
            params.append(media_type)
        if asset_source in ("generated", "attachment"):
            clauses.append("ma.asset_source = ?")
            params.append(asset_source)
        if q:
            clauses.append("(LOWER(ma.filename) LIKE ? OR LOWER(u.username) LIKE ?)")
            params.extend([f"%{q}%", f"%{q}%"])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with db.db_session() as conn:
            total = conn.execute(
                f"SELECT COUNT(*) AS c FROM media_assets ma LEFT JOIN users u ON u.id = ma.user_id {where_sql}",
                params,
            ).fetchone()["c"]
            rows = conn.execute(
                f"""
                SELECT ma.*, u.username, u.display_name
                FROM media_assets ma
                LEFT JOIN users u ON u.id = ma.user_id
                {where_sql}
                ORDER BY ma.created_at DESC
                LIMIT ? OFFSET ?
                """,
                params + [page_size, offset],
            ).fetchall()

        items = []
        for r in rows:
            d = dict(r)
            is_vid = d["media_type"] == "video"
            items.append(
                {
                    "id": d["id"],
                    "user_id": d["user_id"],
                    "username": d.get("username") or "unknown",
                    "display_name": d.get("display_name") or d.get("username") or "unknown",
                    "media_type": d["media_type"],
                    "asset_source": d.get("asset_source") or "generated",
                    "filename": d["filename"],
                    "mime_type": d["mime_type"],
                    "size_bytes": d["size_bytes"],
                    "storage_type": d["storage_type"],
                    "thumb_url": f"/api/media/{d['id']}/thumb" if d.get("thumb_path") else None,
                    "file_url": f"/api/media/{d['id']}/file",
                    "hls_url": f"/api/media/{d['id']}/hls/index.m3u8" if is_vid else None,
                    "created_at": d["created_at"],
                }
            )
        total_pages = max(1, math.ceil(total / page_size))
        return jsonify(
            {
                "items": items,
                "total": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
            }
        )

    @app.route("/api/admin/media/<media_id>", methods=["DELETE"])
    @auth.admin_required
    def admin_delete_media(media_id: str):
        rec = media_service.get_media_record(media_id)
        if not rec:
            return jsonify({"error": "媒体记录不存在"}), 404
        media_service.delete_media_files(rec)
        with db.db_session() as conn:
            conn.execute("DELETE FROM media_assets WHERE id = ?", (media_id,))
        return jsonify({"ok": True})

    # ------------------------------------------------------------------
    # Admin Console — WebDAV & General Settings (Summarizer is Env-Only)
    # ------------------------------------------------------------------
    @app.route("/api/admin/settings", methods=["GET"])
    @auth.admin_required
    def admin_get_settings():
        webdav = db.get_setting("webdav")
        general = db.get_setting("general")
        if webdav.get("password"):
            webdav["password"] = "****"
        return jsonify({"webdav": webdav, "general": general})

    @app.route("/api/admin/settings/webdav", methods=["PUT"])
    @auth.admin_required
    def admin_update_webdav():
        body = request.get_json(silent=True) or {}
        curr = db.get_setting("webdav")
        pwd = body.get("password", "")
        if pwd == "****":
            pwd = curr.get("password", "")
        updated = {
            "enabled": bool(body.get("enabled", curr.get("enabled", False))),
            "url": (body.get("url") or "").strip(),
            "username": (body.get("username") or "").strip(),
            "password": pwd,
            "remote_dir": (body.get("remote_dir") or "/aiveo3_media").strip(),
            "threshold_mb": max(0.1, float(body.get("threshold_mb", curr.get("threshold_mb", 10.0)))),
            "delete_local_after_upload": bool(body.get("delete_local_after_upload", True)),
            "cache_ttl_minutes": int(body.get("cache_ttl_minutes", 60)),
        }
        db.set_setting("webdav", updated)
        return jsonify({"ok": True})

    @app.route("/api/admin/settings/webdav/test", methods=["POST"])
    @auth.admin_required
    def admin_test_webdav():
        cfg = db.get_setting("webdav")
        if not cfg.get("url"):
            return jsonify({"ok": False, "message": "请先填写 WebDAV 地址"})
        client = WebDAVClient(cfg["url"], cfg.get("username", ""), cfg.get("password", ""))
        return jsonify(client.test_connection(cfg.get("remote_dir", "/")))

    @app.route("/api/admin/settings/general", methods=["PUT"])
    @auth.admin_required
    def admin_update_general():
        body = request.get_json(silent=True) or {}
        curr = db.get_setting("general")
        curr.update(
            {
                "site_name": (body.get("site_name") or curr.get("site_name", "AIVeo3 Studio")).strip(),
                "poll_interval_sec": max(2, int(body.get("poll_interval_sec", curr.get("poll_interval_sec", 5)))),
                "task_timeout_sec": max(60, int(body.get("task_timeout_sec", curr.get("task_timeout_sec", 600)))),
                "thumbnail_max_width": max(160, min(1024, int(body.get("thumbnail_max_width", curr.get("thumbnail_max_width", 480))))),
                "thumbnail_quality": max(40, min(95, int(body.get("thumbnail_quality", curr.get("thumbnail_quality", 76))))),
                "video_decode_mode": body.get("video_decode_mode") if body.get("video_decode_mode") in ("hardware", "software") else curr.get("video_decode_mode", "hardware"),
            }
        )
        db.set_setting("general", curr)
        return jsonify({"ok": True})

    # ------------------------------------------------------------------
    # Admin Console — User Account Management
    # ------------------------------------------------------------------
    @app.route("/api/admin/users", methods=["GET"])
    @auth.admin_required
    def admin_list_users():
        with db.db_session() as conn:
            rows = conn.execute(
                "SELECT id, username, role, display_name, is_active, created_at, last_login_at FROM users ORDER BY created_at DESC"
            ).fetchall()
        return jsonify({"users": [dict(r) for r in rows]})

    @app.route("/api/admin/users", methods=["POST"])
    @auth.admin_required
    def admin_create_user():
        body = request.get_json(silent=True) or {}
        username = (body.get("username") or "").strip()
        password = body.get("password") or ""
        role = body.get("role") if body.get("role") in ("admin", "user") else "user"
        display_name = (body.get("display_name") or username).strip()
        if not username or len(password) < 6:
            return jsonify({"error": "用户名不能为空且密码至少 6 位"}), 400
        uid = str(uuid.uuid4())
        now = db.utc_now_iso()
        try:
            with db.db_session() as conn:
                conn.execute(
                    """
                    INSERT INTO users (id, username, password_hash, role, display_name, is_active, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
                    """,
                    (uid, username, generate_password_hash(password), role, display_name, now, now),
                )
        except Exception:
            return jsonify({"error": f"用户名 '{username}' 已存在"}), 409
        return jsonify({"id": uid, "ok": True}), 201

    @app.route("/api/admin/users/<user_id>", methods=["PUT"])
    @auth.admin_required
    def admin_update_user(user_id: str):
        body = request.get_json(silent=True) or {}
        now = db.utc_now_iso()
        with db.db_session() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                return jsonify({"error": "用户不存在"}), 404
            role = body.get("role") if body.get("role") in ("admin", "user") else row["role"]
            display_name = (body.get("display_name") or row["display_name"]).strip()
            is_active = 1 if body.get("is_active", bool(row["is_active"])) else 0
            pwd_hash = row["password_hash"]
            if body.get("password"):
                if len(body["password"]) < 6:
                    return jsonify({"error": "新密码至少 6 位"}), 400
                pwd_hash = generate_password_hash(body["password"])
            conn.execute(
                "UPDATE users SET role = ?, display_name = ?, is_active = ?, password_hash = ?, updated_at = ? WHERE id = ?",
                (role, display_name, is_active, pwd_hash, now, user_id),
            )
        return jsonify({"ok": True})

    @app.route("/api/admin/users/<user_id>", methods=["DELETE"])
    @auth.admin_required
    def admin_delete_user(user_id: str):
        if user_id == g.current_user["id"]:
            return jsonify({"error": "不能删除当前正在登录的管理员账号"}), 400
        with db.db_session() as conn:
            cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        if cur.rowcount == 0:
            return jsonify({"error": "用户不存在"}), 404
        return jsonify({"ok": True})

    # ------------------------------------------------------------------
    # Admin Console — LLM Observability Logs & Metrics
    # ------------------------------------------------------------------
    @app.route("/api/admin/logs", methods=["GET"])
    @auth.admin_required
    def admin_logs():
        return jsonify(
            telemetry.query_api_logs(
                page=int(request.args.get("page", 1)),
                limit=int(request.args.get("page_size", request.args.get("limit", 15))),
                provider=request.args.get("provider"),
                model_id=request.args.get("model_id"),
                status=request.args.get("status"),
                client_ip=request.args.get("client_ip"),
                search=request.args.get("search"),
            )
        )

    @app.route("/api/admin/metrics", methods=["GET"])
    @auth.admin_required
    def admin_metrics():
        return jsonify(telemetry.get_metrics_summary())

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    host = os.getenv("HOST", "0.0.0.0")
    app.run(host=host, port=port, debug=os.getenv("FLASK_DEBUG", "0") == "1")
