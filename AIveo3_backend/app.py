"""AIVeo3 Studio Backend — Multi-Provider AI Video/Image Platform & Admin Console."""

import json
import os
import time
import uuid

import requests
from dotenv import load_dotenv
from flask import Flask, g, jsonify, make_response, request, send_file, send_from_directory
from werkzeug.security import generate_password_hash

import auth
import db
import provider_registry
from adapters import create_adapter
from services import media_service, prompt_composer, session_service, task_runner, telemetry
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
    auth.ensure_admin_account()

    @app.after_request
    def _cors_and_security_headers(resp):
        origin = request.headers.get("Origin")
        if origin:
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Access-Control-Allow-Credentials"] = "true"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        return resp

    @app.route("/api/<path:_any>", methods=["OPTIONS"])
    def _options_ok(_any):
        return ("", 204)

    @app.route("/api/health", methods=["GET"])
    def health():
        return jsonify({"status": "ok", "version": "2.0.0", "time": db.utc_now_iso()})

    @app.route("/", methods=["GET"])
    def serve_index():
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.route("/assets/logo.png", methods=["GET"])
    def serve_logo():
        logo_path = os.path.join(PROJECT_ROOT, "AIveo3_Logo.png")
        if os.path.exists(logo_path):
            return send_file(logo_path, mimetype="image/png")
        return ("", 404)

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

    @app.route("/api/auth/logout", methods=["POST"])
    def logout():
        resp = make_response(jsonify({"ok": True}))
        resp.delete_cookie("aiveo3_token")
        return resp

    @app.route("/api/auth/me", methods=["GET"])
    @auth.login_required
    def me():
        general = db.get_setting("general")
        return jsonify({"user": g.current_user, "site_name": general.get("site_name", "AIVeo3 Studio")})

    @app.route("/api/studio/capabilities", methods=["GET"])
    @auth.login_required
    def studio_capabilities():
        return jsonify({"capabilities": provider_registry.list_capabilities()})

    @app.route("/api/studio/presets", methods=["GET"])
    @auth.login_required
    def studio_presets():
        return jsonify(prompt_composer.get_studio_presets())

    @app.route("/api/models", methods=["GET"])
    @auth.login_required
    def list_available_models():
        capability = (request.args.get("capability") or "").strip() or None
        accounts = db.list_provider_accounts(include_secrets=False)
        models = provider_registry.filter_models_for_accounts(accounts, capability=capability)
        return jsonify({"capability": capability, "models": models})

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
        )
        return jsonify({"media": saved}), 201

    @app.route("/api/media/<media_id>/thumb", methods=["GET"])
    @auth.login_required
    def get_media_thumb(media_id: str):
        rec = media_service.get_media_record(media_id)
        if not rec or not rec.get("thumb_path") or not os.path.exists(rec["thumb_path"]):
            return jsonify({"error": "缩略图不存在"}), 404
        resp = send_file(rec["thumb_path"], mimetype="image/webp")
        resp.headers["Cache-Control"] = "public, max-age=86400"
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

    @app.route("/api/sessions", methods=["GET"])
    @auth.login_required
    def list_sessions():
        items = session_service.list_sessions(g.current_user["id"])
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
        return jsonify({"session": sess}), 201

    @app.route("/api/sessions/<session_id>", methods=["GET"])
    @auth.login_required
    def get_session_detail(session_id: str):
        sess = session_service.get_session(session_id, g.current_user["id"])
        if not sess:
            return jsonify({"error": "会话不存在"}), 404
        messages = session_service.get_session_messages(session_id)
        return jsonify({"session": sess, "messages": messages})

    @app.route("/api/sessions/<session_id>", methods=["PATCH"])
    @auth.login_required
    def rename_session(session_id: str):
        body = request.get_json(silent=True) or {}
        sess = session_service.update_session_title(session_id, g.current_user["id"], body.get("title") or "")
        if not sess:
            return jsonify({"error": "会话不存在"}), 404
        return jsonify({"session": sess})

    @app.route("/api/sessions/<session_id>", methods=["DELETE"])
    @auth.login_required
    def delete_session(session_id: str):
        ok = session_service.delete_session(session_id, g.current_user["id"])
        if not ok:
            return jsonify({"error": "会话不存在"}), 404
        return jsonify({"ok": True})

    @app.route("/api/sessions/<session_id>/summarize", methods=["POST"])
    @auth.login_required
    def trigger_session_summary(session_id: str):
        sess = session_service.get_session(session_id, g.current_user["id"])
        if not sess:
            return jsonify({"error": "会话不存在"}), 404
        res = session_service.maybe_summarize_session(
            session_id,
            force=True,
            client_ip=auth.get_client_ip(),
            user_id=g.current_user["id"],
            username=g.current_user["username"],
        )
        return jsonify(res)

    @app.route("/api/generate", methods=["POST"])
    @auth.login_required
    def generate():
        body = request.get_json(silent=True) or {}
        mode = (body.get("mode") or "text2video").strip()
        account_id = (body.get("account_id") or "").strip()
        model_id = (body.get("model_id") or "").strip()
        session_id = (body.get("session_id") or "").strip()

        if not account_id or not model_id:
            return jsonify({"error": "请先选择可用的服务商与模型"}), 400

        if not session_id:
            sess = session_service.create_session(g.current_user["id"], mode=mode)
            session_id = sess["id"]
        else:
            sess = session_service.get_session(session_id, g.current_user["id"])
            if not sess:
                return jsonify({"error": "指定会话不存在"}), 404

        structured = body.get("structured") or {}
        prompt = (body.get("prompt") or "").strip()
        negative_prompt = (body.get("negative_prompt") or "").strip()
        aspect_ratio = (body.get("aspect_ratio") or "16:9").strip()
        duration_sec = int(body.get("duration_sec") or 5)
        ref_media_ids = list(body.get("reference_media_ids") or [])
        source_media_id = body.get("source_media_id") or None
        last_frame_media_id = body.get("last_frame_media_id") or None

        try:
            if mode == "tvc":
                prompt, tvc_neg, tvc_meta = prompt_composer.compose_tvc_prompt(structured)
                negative_prompt = ", ".join(p for p in [negative_prompt, tvc_neg] if p)
                aspect_ratio = tvc_meta["aspect_ratio"]
                ref_media_ids = [
                    x
                    for x in [
                        structured.get("product_image_id"),
                        structured.get("spokesperson_image_id"),
                        structured.get("scene_image_id"),
                    ]
                    if x
                ]
            elif mode == "ecommerce":
                prompt, eco_neg, eco_meta = prompt_composer.compose_ecommerce_prompt(structured)
                negative_prompt = ", ".join(p for p in [negative_prompt, eco_neg] if p)
                aspect_ratio = eco_meta["aspect_ratio"]
                ref_media_ids = [
                    x
                    for x in [
                        structured.get("product_image_id"),
                        structured.get("model_image_id"),
                        structured.get("composition_ref_id"),
                    ]
                    if x
                ]
            elif mode == "video_edit":
                if not source_media_id:
                    return jsonify({"error": "视频编辑模式必须先选择要编辑的源视频"}), 400
                if not prompt:
                    return jsonify({"error": "请输入视频编辑指令"}), 400
            elif mode == "image_edit":
                if not source_media_id and not ref_media_ids:
                    return jsonify({"error": "图片编辑模式必须先选择要编辑的源图片"}), 400
                if not prompt:
                    return jsonify({"error": "请输入图片编辑指令"}), 400
            else:
                if not prompt:
                    return jsonify({"error": "请输入创作提示词"}), 400

            task = task_runner.submit_task(
                user=g.current_user,
                client_ip=auth.get_client_ip(),
                session_id=session_id,
                mode=mode,
                account_id=account_id,
                model_id=model_id,
                prompt=prompt,
                negative_prompt=negative_prompt,
                aspect_ratio=aspect_ratio,
                duration_sec=duration_sec,
                reference_media_ids=ref_media_ids,
                source_media_id=source_media_id,
                last_frame_media_id=last_frame_media_id,
                structured_input=structured,
                use_session_context=bool(body.get("use_session_context", True)),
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

    @app.route("/api/admin/providers/catalog", methods=["GET"])
    @auth.admin_required
    def admin_providers_catalog():
        return jsonify(provider_registry.load_providers_config())

    @app.route("/api/admin/accounts", methods=["GET"])
    @auth.admin_required
    def admin_list_accounts():
        return jsonify({"accounts": db.list_provider_accounts(include_secrets=False)})

    @app.route("/api/admin/accounts", methods=["POST"])
    @auth.admin_required
    def admin_create_account():
        body = request.get_json(silent=True) or {}
        name = (body.get("name") or "").strip()
        variant_id = (body.get("variant_id") or "").strip()
        credentials = body.get("credentials") or {}
        enabled_models = body.get("enabled_models") or []
        is_enabled = bool(body.get("is_enabled", True))
        priority = int(body.get("priority", 100))

        variant = provider_registry.get_variant(variant_id)
        if not variant:
            return jsonify({"error": f"无效的服务商变体: {variant_id}"}), 400
        if not name:
            name = variant["name"]

        for field in variant.get("config_fields", []):
            if field.get("required") and not str(credentials.get(field["key"], "")).strip():
                return jsonify({"error": f"缺少必填配置字段: {field['label']}"}), 400

        if not enabled_models:
            enabled_models = [m["id"] for m in variant.get("models", [])]

        acc_id = str(uuid.uuid4())
        now = db.utc_now_iso()
        with db.db_session() as conn:
            conn.execute(
                """
                INSERT INTO provider_accounts (
                    id, name, provider, variant_id, credentials_json, enabled_models_json,
                    is_enabled, priority, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    acc_id,
                    name,
                    variant["vendor"],
                    variant_id,
                    json.dumps(credentials, ensure_ascii=False),
                    json.dumps(enabled_models, ensure_ascii=False),
                    1 if is_enabled else 0,
                    priority,
                    now,
                    now,
                ),
            )
        return jsonify({"id": acc_id, "ok": True}), 201

    @app.route("/api/admin/accounts/<account_id>", methods=["PUT"])
    @auth.admin_required
    def admin_update_account(account_id: str):
        existing = db.get_provider_account(account_id)
        if not existing:
            return jsonify({"error": "服务商账号不存在"}), 404
        body = request.get_json(silent=True) or {}
        name = (body.get("name") or existing["name"]).strip()
        is_enabled = bool(body.get("is_enabled", existing["is_enabled"]))
        priority = int(body.get("priority", existing["priority"]))
        enabled_models = body.get("enabled_models", existing["enabled_models"])

        new_creds = dict(existing["credentials"])
        for k, v in (body.get("credentials") or {}).items():
            if isinstance(v, str) and "****" in v:
                continue
            if v is not None:
                new_creds[k] = v

        now = db.utc_now_iso()
        with db.db_session() as conn:
            conn.execute(
                """
                UPDATE provider_accounts
                SET name = ?, credentials_json = ?, enabled_models_json = ?, is_enabled = ?, priority = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    name,
                    json.dumps(new_creds, ensure_ascii=False),
                    json.dumps(enabled_models, ensure_ascii=False),
                    1 if is_enabled else 0,
                    priority,
                    now,
                    account_id,
                ),
            )
        return jsonify({"ok": True})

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
        acc = db.get_provider_account(account_id)
        if not acc:
            return jsonify({"error": "服务商账号不存在"}), 404
        variant = provider_registry.get_variant(acc["variant_id"])
        adapter = create_adapter(variant, acc["credentials"])
        try:
            res = adapter.test_connection()
            return jsonify(res)
        except Exception as exc:
            return jsonify({"ok": False, "message": str(exc)}), 200

    @app.route("/api/admin/settings", methods=["GET"])
    @auth.admin_required
    def admin_get_settings():
        summarizer = db.get_setting("summarizer")
        webdav = db.get_setting("webdav")
        general = db.get_setting("general")
        if summarizer.get("api_key"):
            summarizer["api_key"] = summarizer["api_key"][:4] + "****"
        if webdav.get("password"):
            webdav["password"] = "****"
        return jsonify({"summarizer": summarizer, "webdav": webdav, "general": general})

    @app.route("/api/admin/settings/summarizer", methods=["PUT"])
    @auth.admin_required
    def admin_update_summarizer():
        body = request.get_json(silent=True) or {}
        curr = db.get_setting("summarizer")
        api_key = body.get("api_key", "")
        if "****" in str(api_key):
            api_key = curr.get("api_key", "")
        max_turns = max(2, min(10, int(body.get("max_turns_before_summary", curr.get("max_turns_before_summary", 10)))))
        updated = {
            "enabled": bool(body.get("enabled", curr.get("enabled", False))),
            "base_url": (body.get("base_url") or curr.get("base_url", "https://api.openai.com/v1")).strip(),
            "api_key": api_key.strip(),
            "model": (body.get("model") or curr.get("model", "gpt-4o-mini")).strip(),
            "max_turns_before_summary": max_turns,
            "system_prompt": body.get("system_prompt") or curr.get("system_prompt", ""),
        }
        db.set_setting("summarizer", updated)
        return jsonify({"ok": True})

    @app.route("/api/admin/settings/summarizer/test", methods=["POST"])
    @auth.admin_required
    def admin_test_summarizer():
        cfg = db.get_setting("summarizer")
        if not cfg.get("base_url") or not cfg.get("api_key") or not cfg.get("model"):
            return jsonify({"ok": False, "message": "请先配置总结模型的 Base URL、API Key 与 Model"})
        url = cfg["base_url"].rstrip("/")
        if not url.endswith("/chat/completions"):
            url += "/chat/completions"
        t0 = time.time()
        try:
            r = requests.post(
                url,
                headers={"Authorization": f"Bearer {cfg['api_key']}", "Content-Type": "application/json"},
                json={"model": cfg["model"], "messages": [{"role": "user", "content": "ping"}], "max_tokens": 8},
                timeout=20,
            )
            ms = int((time.time() - t0) * 1000)
            if r.status_code < 400:
                return jsonify({"ok": True, "latency_ms": ms, "message": "总结模型连通测试成功"})
            return jsonify({"ok": False, "latency_ms": ms, "message": f"HTTP {r.status_code}: {r.text[:220]}"})
        except Exception as exc:
            return jsonify({"ok": False, "message": str(exc)})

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
            }
        )
        db.set_setting("general", curr)
        return jsonify({"ok": True})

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

    @app.route("/api/admin/logs", methods=["GET"])
    @auth.admin_required
    def admin_logs():
        res = telemetry.query_logs(
            limit=int(request.args.get("limit", 50)),
            offset=int(request.args.get("offset", 0)),
            provider=request.args.get("provider") or None,
            model_id=request.args.get("model_id") or None,
            status=request.args.get("status") or None,
            client_ip=request.args.get("client_ip") or None,
            search=request.args.get("search") or None,
        )
        return jsonify(res)

    @app.route("/api/admin/metrics", methods=["GET"])
    @auth.admin_required
    def admin_metrics():
        return jsonify(telemetry.get_metrics_summary())

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    host = os.getenv("HOST", "0.0.0.0")
    debug = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    app.run(host=host, port=port, debug=debug)
