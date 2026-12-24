"""Authentication, environment-driven admin bootstrap, and role-based access control."""

import functools
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt
from flask import g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

import db


def get_jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET") or os.getenv("AIVEO3_JWT_SECRET")
    if secret:
        return secret
    # Persist a generated secret in system_settings so restarts keep tokens valid
    cfg = db.get_setting("auth_secret")
    if cfg.get("secret"):
        return cfg["secret"]
    generated = secrets.token_hex(32)
    db.set_setting("auth_secret", {"secret": generated})
    return generated


def ensure_admin_account() -> Dict[str, Any]:
    """Create or sync the initial admin user from ADMIN_USERNAME / ADMIN_PASSWORD env vars."""
    username = os.getenv("ADMIN_USERNAME", "admin").strip() or "admin"
    env_password = os.getenv("ADMIN_PASSWORD", "").strip()
    now = db.utc_now_iso()

    with db.db_session() as conn:
        existing = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        if existing:
            if env_password and os.getenv("ADMIN_SYNC_PASSWORD", "true").lower() == "true":
                conn.execute(
                    "UPDATE users SET password_hash = ?, role = 'admin', is_active = 1, updated_at = ? WHERE id = ?",
                    (generate_password_hash(env_password), now, existing["id"]),
                )
            return {
                "id": existing["id"],
                "username": username,
                "role": "admin",
                "bootstrap_password": None,
            }

        password = env_password or "AIVeo3@Admin2026"
        uid = str(uuid.uuid4())
        conn.execute(
            """
            INSERT INTO users (id, username, password_hash, role, display_name, is_active, created_at, updated_at)
            VALUES (?, ?, ?, 'admin', 'Administrator', 1, ?, ?)
            """,
            (uid, username, generate_password_hash(password), now, now),
        )
        if not env_password:
            print(
                f"[AIVeo3] WARNING: ADMIN_PASSWORD not set. Created default admin '{username}' "
                f"with password '{password}'. Please set ADMIN_PASSWORD in .env!"
            )
        return {
            "id": uid,
            "username": username,
            "role": "admin",
            "bootstrap_password": None if env_password else password,
        }


def create_access_token(user: Dict[str, Any], expire_hours: int = 72) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user["id"],
        "username": user["username"],
        "role": user["role"],
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=expire_hours)).timestamp()),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm="HS256")



GUEST_USER = {
    "id": "guest",
    "username": "guest",
    "role": "guest",
    "display_name": "访客体验",
    "is_active": True,
}


def create_guest_token(expire_hours: int = 24) -> str:
    return create_access_token(GUEST_USER, expire_hours=expire_hours)


def get_showcase_user_id() -> Optional[str]:
    """Return primary admin user id for read-only guest showcase viewing."""
    with db.db_session() as conn:
        row = conn.execute(
            "SELECT id FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY created_at ASC LIMIT 1"
        ).fetchone()
    return row["id"] if row else None


def get_effective_read_user_id(user: Dict[str, Any]) -> str:
    if user.get("role") == "guest":
        return get_showcase_user_id() or user["id"]
    return user["id"]


def verify_access_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        return jwt.decode(token, get_jwt_secret(), algorithms=["HS256"])
    except jwt.PyJWTError:
        return None


def extract_token_from_request() -> Optional[str]:
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    cookie_token = request.cookies.get("aiveo3_token")
    if cookie_token:
        return cookie_token
    query_token = request.args.get("token")
    if query_token:
        return query_token
    return None


def get_client_ip() -> str:
    xff = request.headers.get("X-Forwarded-For", "")
    if xff:
        return xff.split(",")[0].strip()
    xri = request.headers.get("X-Real-IP", "")
    if xri:
        return xri.strip()
    return request.remote_addr or "127.0.0.1"


def authenticate_user(username: str, password: str) -> Optional[Dict[str, Any]]:
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        if not row or not row["is_active"]:
            return None
        if not check_password_hash(row["password_hash"], password):
            return None
        now = db.utc_now_iso()
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, row["id"]))
        return {
            "id": row["id"],
            "username": row["username"],
            "role": row["role"],
            "display_name": row["display_name"] or row["username"],
            "is_active": bool(row["is_active"]),
            "last_login_at": now,
        }


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    with db.db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row or not row["is_active"]:
            return None
        return {
            "id": row["id"],
            "username": row["username"],
            "role": row["role"],
            "display_name": row["display_name"] or row["username"],
            "is_active": bool(row["is_active"]),
            "created_at": row["created_at"],
            "last_login_at": row["last_login_at"],
        }


def login_required(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        token = extract_token_from_request()
        if not token:
            return jsonify({"error": "未登录或登录已过期，请先登录", "code": "UNAUTHORIZED"}), 401
        payload = verify_access_token(token)
        if not payload:
            return jsonify({"error": "登录令牌无效或已过期", "code": "INVALID_TOKEN"}), 401
        if payload.get("role") == "guest":
            user = dict(GUEST_USER)
        else:
            user = get_user_by_id(payload["sub"])
        if not user:
            return jsonify({"error": "账号不存在或已被禁用", "code": "USER_DISABLED"}), 401
        g.current_user = user
        return fn(*args, **kwargs)

    return wrapper


def admin_required(fn):
    @functools.wraps(fn)
    @login_required
    def wrapper(*args, **kwargs):
        if g.current_user.get("role") != "admin":
            return jsonify({"error": "仅管理员可访问此接口", "code": "FORBIDDEN"}), 403
        return fn(*args, **kwargs)

    return wrapper
