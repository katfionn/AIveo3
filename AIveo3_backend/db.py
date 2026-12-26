"""SQLite persistence layer for AIVeo3 (users, providers, settings, sessions, media, tasks, logs)."""

import json
import os
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DATA_DIR = os.getenv("AIVEO3_DATA_DIR", os.path.join(BASE_DIR, "data"))
DB_PATH = os.getenv("AIVEO3_DB_PATH", os.path.join(DEFAULT_DATA_DIR, "aiveo3.db"))

_LOCK = threading.RLock()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_db_path() -> str:
    return os.getenv("AIVEO3_DB_PATH", DB_PATH)


def _connect() -> sqlite3.Connection:
    path = get_db_path()
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    conn = sqlite3.connect(path, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session():
    with _LOCK:
        conn = _connect()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()



def _ensure_column(conn: sqlite3.Connection, table: str, column: str, ddl: str) -> None:
    cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        try:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")
        except sqlite3.OperationalError as exc:
            if "duplicate column name" not in str(exc).lower():
                raise


def _run_schema_migrations(conn: sqlite3.Connection) -> None:
    """Upgrade older SQLite databases in-place without dropping legacy rows."""
    _ensure_column(conn, "provider_accounts", "models_catalog_json", "TEXT NOT NULL DEFAULT '[]'")
    _ensure_column(conn, "api_logs", "trace_id", "TEXT NOT NULL DEFAULT 'legacy'")
    _ensure_column(conn, "api_logs", "client_ip", "TEXT NOT NULL DEFAULT '127.0.0.1'")
    _ensure_column(conn, "api_logs", "variant_id", "TEXT DEFAULT ''")
    _ensure_column(conn, "api_logs", "account_name", "TEXT DEFAULT ''")
    _ensure_column(conn, "api_logs", "endpoint_url", "TEXT DEFAULT ''")
    _ensure_column(conn, "api_logs", "ttft_ms", "INTEGER DEFAULT 0")
    _ensure_column(conn, "api_logs", "prompt_tokens", "INTEGER DEFAULT 0")
    _ensure_column(conn, "api_logs", "completion_tokens", "INTEGER DEFAULT 0")
    _ensure_column(conn, "api_logs", "total_tokens", "INTEGER DEFAULT 0")
    _ensure_column(conn, "api_logs", "estimated_cost_usd", "REAL DEFAULT 0.0")
    _ensure_column(conn, "api_logs", "error_detail", "TEXT")
    _ensure_column(conn, "sessions", "context_summary", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "sessions", "summarized_turn_count", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "sessions", "total_turn_count", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "session_messages", "summary_included", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "media_assets", "storage_type", "TEXT NOT NULL DEFAULT 'local'")
    _ensure_column(conn, "media_assets", "webdav_path", "TEXT")
    _ensure_column(conn, "session_messages", "display_prompt", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "session_messages", "input_media_ids_json", "TEXT NOT NULL DEFAULT '[]'")
    _ensure_column(conn, "provider_accounts", "extra_config_json", "TEXT NOT NULL DEFAULT '{}'")
    _ensure_column(conn, "media_assets", "asset_source", "TEXT NOT NULL DEFAULT 'generated'")
    _ensure_column(conn, "media_assets", "hls_dir", "TEXT")
    _ensure_column(conn, "media_assets", "hls_status", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "generation_tasks", "result_text", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "session_messages", "assistant_text", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "media_assets", "sha1", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "api_logs", "request_payload_json", "TEXT NOT NULL DEFAULT '{}'")
    _ensure_column(conn, "api_logs", "response_payload_json", "TEXT NOT NULL DEFAULT '{}'")


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                display_name TEXT NOT NULL DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                last_login_at TEXT
            );

            CREATE TABLE IF NOT EXISTS provider_accounts (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                provider TEXT NOT NULL,
                variant_id TEXT NOT NULL,
                credentials_json TEXT NOT NULL DEFAULT '{}',
                enabled_models_json TEXT NOT NULL DEFAULT '[]',
                models_catalog_json TEXT NOT NULL DEFAULT '[]',
                extra_config_json TEXT NOT NULL DEFAULT '{}',
                is_enabled INTEGER NOT NULL DEFAULT 1,
                priority INTEGER NOT NULL DEFAULT 100,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS system_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'text2video',
                context_summary TEXT NOT NULL DEFAULT '',
                summarized_turn_count INTEGER NOT NULL DEFAULT 0,
                total_turn_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS media_assets (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                session_id TEXT,
                media_type TEXT NOT NULL,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                local_path TEXT,
                thumb_path TEXT,
                storage_type TEXT NOT NULL DEFAULT 'local',
                webdav_path TEXT,
                width INTEGER,
                height INTEGER,
                duration_sec REAL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS generation_tasks (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                session_id TEXT NOT NULL,
                mode TEXT NOT NULL,
                provider TEXT NOT NULL,
                variant_id TEXT NOT NULL,
                account_id TEXT NOT NULL,
                model_id TEXT NOT NULL,
                prompt TEXT NOT NULL,
                structured_input_json TEXT NOT NULL DEFAULT '{}',
                status TEXT NOT NULL DEFAULT 'queued',
                progress INTEGER NOT NULL DEFAULT 0,
                error_message TEXT,
                result_media_id TEXT,
                assistant_text TEXT NOT NULL DEFAULT '',
                result_text TEXT NOT NULL DEFAULT '',
                source_media_id TEXT,
                started_at TEXT,
                finished_at TEXT,
                duration_ms INTEGER,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS session_messages (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                turn_index INTEGER NOT NULL,
                role TEXT NOT NULL,
                mode TEXT NOT NULL,
                prompt TEXT NOT NULL,
                display_prompt TEXT NOT NULL DEFAULT '',
                input_media_ids_json TEXT NOT NULL DEFAULT '[]',
                structured_payload_json TEXT NOT NULL DEFAULT '{}',
                task_id TEXT,
                media_id TEXT,
                summary_included INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS api_logs (
                id TEXT PRIMARY KEY,
                trace_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                client_ip TEXT NOT NULL DEFAULT '',
                user_id TEXT,
                username TEXT,
                session_id TEXT,
                task_id TEXT,
                mode TEXT,
                provider TEXT,
                variant_id TEXT,
                account_name TEXT,
                model_id TEXT,
                endpoint_url TEXT,
                request_summary TEXT,
                response_summary TEXT,
                http_status INTEGER,
                status TEXT NOT NULL DEFAULT 'success',
                latency_ms INTEGER DEFAULT 0,
                ttft_ms INTEGER DEFAULT 0,
                prompt_tokens INTEGER DEFAULT 0,
                completion_tokens INTEGER DEFAULT 0,
                total_tokens INTEGER DEFAULT 0,
                estimated_cost_usd REAL DEFAULT 0.0,
                error_detail TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_messages_session ON session_messages(session_id, turn_index ASC);
            CREATE INDEX IF NOT EXISTS idx_tasks_session ON generation_tasks(session_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_logs_created ON api_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_logs_model ON api_logs(model_id);
            CREATE INDEX IF NOT EXISTS idx_logs_ip ON api_logs(client_ip);
            """
        )
        _run_schema_migrations(conn)
        # Seed default system settings if absent
        defaults = {
            "summarizer": {
                "enabled": False,
                "base_url": "https://api.openai.com/v1",
                "api_key": "",
                "model": "gpt-4o-mini",
                "max_turns_before_summary": 10,
                "system_prompt": (
                    "你是专业的多模态创作上下文压缩助手。请将以下多轮视觉/视频创作对话浓缩为简洁、结构化的上下文摘要，"
                    "务必保留：主体特征、品牌与产品卖点、画风与镜头偏好、已确认的约束与修改历史。"
                ),
            },
            "webdav": {
                "enabled": False,
                "url": "",
                "username": "",
                "password": "",
                "remote_dir": "/aiveo3_media",
                "threshold_mb": 10.0,
                "delete_local_after_upload": True,
                "cache_ttl_minutes": 60,
            },
            "general": {
                "site_name": "AIVeo3 Studio",
                "poll_interval_sec": 5,
                "task_timeout_sec": 600,
                "thumbnail_max_width": 480,
                "thumbnail_quality": 76,
        "video_decode_mode": "hardware",
            },
        }
        now = utc_now_iso()
        for k, v in defaults.items():
            conn.execute(
                "INSERT OR IGNORE INTO system_settings (key, value_json, updated_at) VALUES (?, ?, ?)",
                (k, json.dumps(v, ensure_ascii=False), now),
            )


def get_setting(key: str, default: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT value_json FROM system_settings WHERE key = ?", (key,)).fetchone()
        if not row:
            return dict(default or {})
        return json.loads(row["value_json"])


def set_setting(key: str, value: Dict[str, Any]) -> Dict[str, Any]:
    now = utc_now_iso()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO system_settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
            """,
            (key, json.dumps(value, ensure_ascii=False), now),
        )
    return value


def list_provider_accounts(include_secrets: bool = False) -> List[Dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM provider_accounts ORDER BY priority ASC, created_at DESC"
        ).fetchall()
    items = []
    for r in rows:
        creds = json.loads(r["credentials_json"] or "{}")
        if not include_secrets:
            masked = {}
            for ck, cv in creds.items():
                if any(s in ck.lower() for s in ("key", "token", "secret", "password")) and isinstance(cv, str) and len(cv) > 8:
                    masked[ck] = cv[:4] + "****" + cv[-4:]
                elif any(s in ck.lower() for s in ("key", "token", "secret", "password")) and cv:
                    masked[ck] = "****"
                else:
                    masked[ck] = cv
            creds_out = masked
        else:
            creds_out = creds
        items.append(
            {
                "id": r["id"],
                "name": r["name"],
                "provider": r["provider"],
                "variant_id": r["variant_id"],
                "credentials": creds_out,
                "enabled_models": json.loads(r["enabled_models_json"] or "[]"),
                "models_catalog": json.loads(r["models_catalog_json"] or "[]") if "models_catalog_json" in r.keys() else [],
                "extra_config": json.loads(r["extra_config_json"] or "{}") if "extra_config_json" in r.keys() else {},
                "is_enabled": bool(r["is_enabled"]),
                "priority": r["priority"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
            }
        )
    return items


def _mask_credentials(creds: Dict[str, Any]) -> Dict[str, Any]:
    masked: Dict[str, Any] = {}
    for ck, cv in creds.items():
        if any(s in ck.lower() for s in ("key", "token", "secret", "password")) and isinstance(cv, str) and len(cv) > 8:
            masked[ck] = cv[:4] + "****" + cv[-4:]
        elif any(s in ck.lower() for s in ("key", "token", "secret", "password")) and cv:
            masked[ck] = "****"
        else:
            masked[ck] = cv
    return masked


def get_provider_account(account_id: str, include_secrets: bool = True) -> Optional[Dict[str, Any]]:
    with db_session() as conn:
        r = conn.execute("SELECT * FROM provider_accounts WHERE id = ?", (account_id,)).fetchone()
    if not r:
        return None
    creds = json.loads(r["credentials_json"] or "{}")
    return {
        "id": r["id"],
        "name": r["name"],
        "provider": r["provider"],
        "variant_id": r["variant_id"],
        "credentials": creds if include_secrets else _mask_credentials(creds),
        "enabled_models": json.loads(r["enabled_models_json"] or "[]"),
        "models_catalog": json.loads(r["models_catalog_json"] or "[]") if "models_catalog_json" in r.keys() else [],
        "extra_config": json.loads(r["extra_config_json"] or "{}") if "extra_config_json" in r.keys() else {},
        "is_enabled": bool(r["is_enabled"]),
        "priority": r["priority"],
        "created_at": r["created_at"],
        "updated_at": r["updated_at"],
    }
