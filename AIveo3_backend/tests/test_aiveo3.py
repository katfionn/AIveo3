"""Comprehensive automated test suite for AIVeo3 Studio v2.3."""

import base64
import io
import json
import os
import sys
import time
from unittest.mock import MagicMock, patch

import pytest
from PIL import Image

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _make_png_bytes(width: int = 320, height: int = 240, noisy: bool = False) -> bytes:
    buf = io.BytesIO()
    if noisy:
        raw = os.urandom(width * height * 3)
        img = Image.frombytes("RGB", (width, height), raw)
    else:
        img = Image.new("RGB", (width, height), color=(40, 120, 240))
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture()
def client(tmp_path, monkeypatch):
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("AIVEO3_DATA_DIR", str(data_dir))
    monkeypatch.setenv("AIVEO3_DB_PATH", str(data_dir / "test.db"))
    monkeypatch.setenv("AIVEO3_DISABLE_LEGACY_IMPORT", "1")
    monkeypatch.setenv("ADMIN_USERNAME", "testadmin")
    monkeypatch.setenv("ADMIN_PASSWORD", "SecretPass123!")
    monkeypatch.setenv("JWT_SECRET", "unit-test-jwt-secret-key-2026-super-long-32bytes")

    import app as app_module

    flask_app = app_module.create_app()
    flask_app.config["TESTING"] = True
    with flask_app.test_client() as c:
        yield c


def _login(client, username="testadmin", password="SecretPass123!"):
    resp = client.post("/api/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200
    token = resp.get_json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_pwa_and_auth_rbac(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.get_json()["version"] == "2.6.0"
    assert client.get("/api/auth/me").status_code == 401

    # Verify PWA endpoints
    manifest_resp = client.get("/manifest.webmanifest")
    assert manifest_resp.status_code == 200
    assert "application/manifest+json" in manifest_resp.content_type

    sw_resp = client.get("/sw.js")
    assert sw_resp.status_code == 200
    assert sw_resp.headers.get("Service-Worker-Allowed") == "/"

    admin_hdr = _login(client)
    me = client.get("/api/auth/me", headers=admin_hdr).get_json()
    assert me["user"]["username"] == "testadmin"
    assert me["user"]["role"] == "admin"

    # Admin settings must NOT expose context/summarizer UI configuration
    settings = client.get("/api/admin/settings", headers=admin_hdr).get_json()
    assert "summarizer" not in settings
    assert "webdav" in settings

    # Admin creates a regular user
    r = client.post(
        "/api/admin/users",
        headers=admin_hdr,
        json={"username": "creator1", "password": "UserPass123!", "role": "user", "display_name": "Creator"},
    )
    assert r.status_code == 201

    user_hdr = _login(client, "creator1", "UserPass123!")
    assert client.get("/api/admin/metrics", headers=user_hdr).status_code == 403
    assert client.get("/api/studio/capabilities", headers=user_hdr).status_code == 200


def test_dynamic_provider_catalog_variants_and_capability_filtering(client):
    import provider_registry

    admin_hdr = _login(client)
    catalog = client.get("/api/admin/providers/catalog", headers=admin_hdr).get_json()
    vendors = {p["vendor"] for p in catalog["providers"]}
    assert {"google", "openai", "aliyun", "bytedance", "kuaishou", "minimax", "runway", "vidu", "bfl", "tencent", "luma", "midjourney"}.issubset(vendors)

    variant_counts = {p["vendor"]: len(p["variants"]) for p in catalog["providers"]}
    assert variant_counts["google"] >= 2
    assert variant_counts["openai"] >= 3
    assert variant_counts["aliyun"] >= 4

    v_vertex = provider_registry.get_variant("google_vertex_ai")
    vertex_url = provider_registry.resolve_endpoint(
        v_vertex,
        {"project_id": "demo-proj", "location": "us-central1"},
        "video_generate",
        model="veo-3.1-generate-001",
    )
    assert "us-central1-aiplatform.googleapis.com/v1/projects/demo-proj/locations/us-central1" in vertex_url

    v_azure = provider_registry.get_variant("openai_azure")
    azure_url = provider_registry.resolve_endpoint(
        v_azure,
        {"resource_name": "my-res", "deployment_name": "gpt-img", "api_version": "2025-04-01-preview"},
        "image_generate",
    )
    assert "my-res.openai.azure.com/openai/deployments/gpt-img/images/generations?api-version=2025-04-01-preview" in azure_url

    v_maas = provider_registry.get_variant("aliyun_bailian_maas")
    maas_url = provider_registry.resolve_endpoint(
        v_maas,
        {"workspace_id": "ws-123", "region": "ap-southeast-1"},
        "video_text2video",
    )
    assert "ws-123.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis" in maas_url

    r1 = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "Google Main",
            "variant_id": "google_gemini_api",
            "credentials": {"api_key": "AIzaSy-test-key"},
            "enabled_models": ["veo-3.1-generate-001", "gemini-2.5-flash-image"],
        },
    )
    assert r1.status_code == 201

    r2 = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "OpenAI Main",
            "variant_id": "openai_official",
            "credentials": {"api_key": "sk-proj-test-key"},
            "enabled_models": ["gpt-image-1.5"],
        },
    )
    assert r2.status_code == 201

    vid_models = client.get("/api/models?capability=video_edit", headers=admin_hdr).get_json()["models"]
    assert len(vid_models) >= 1
    assert all("video_edit" in m["capabilities"] for m in vid_models)
    assert all(m["provider"] != "openai" for m in vid_models)

    eco_models = client.get("/api/models?capability=ecommerce", headers=admin_hdr).get_json()["models"]
    assert any(m["provider"] == "openai" for m in eco_models)
    assert all(("text2image" in m["capabilities"] or "image_edit" in m["capabilities"]) for m in eco_models)
    assert all("ecommerce" not in m["capabilities"] for m in eco_models)


def test_tvc_and_ecommerce_structured_validation_and_policies(client):
    admin_hdr = _login(client)
    presets = client.get("/api/studio/presets", headers=admin_hdr).get_json()
    assert len(presets["ecommerce"]["platforms"]) >= 8
    assert any(m["id"] == "ru_cis" for m in presets["ecommerce"]["markets"])
    assert any(m["id"] == "me_gcc" for m in presets["ecommerce"]["markets"])

    acc_id = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "Google",
            "variant_id": "google_gemini_api",
            "credentials": {"api_key": "k"},
            "enabled_models": ["veo-3.1-generate-001", "gemini-2.5-flash-image"],
        },
    ).get_json()["id"]

    bad_tvc = client.post(
        "/api/generate",
        headers=admin_hdr,
        json={"mode": "tvc", "account_id": acc_id, "model_id": "veo-3.1-generate-001", "structured": {}},
    )
    assert bad_tvc.status_code == 400
    assert "必填" in bad_tvc.get_json()["error"]

    bad_eco = client.post(
        "/api/generate",
        headers=admin_hdr,
        json={"mode": "ecommerce", "account_id": acc_id, "model_id": "gemini-2.5-flash-image", "structured": {}},
    )
    assert bad_eco.status_code == 400


def test_media_upload_thumbnail_webdav_and_admin_media_library(client):
    admin_hdr = _login(client)

    client.put(
        "/api/admin/settings/webdav",
        headers=admin_hdr,
        json={
            "enabled": True,
            "url": "https://dav.mock.local/dav",
            "username": "u",
            "password": "p",
            "remote_dir": "/aiveo3_test",
            "threshold_mb": 0.1,
            "delete_local_after_upload": True,
        },
    )

    png_bytes = _make_png_bytes(512, 512, noisy=True)
    assert len(png_bytes) > 120 * 1024
    mock_dav_store = {}

    def fake_upload(self, local_path, remote_path, mime_type="application/octet-stream"):
        with open(local_path, "rb") as f:
            mock_dav_store[remote_path] = f.read()
        return True

    def fake_download(self, remote_path, local_dest):
        with open(local_dest, "wb") as f:
            f.write(mock_dav_store[remote_path])
        return local_dest

    with patch("services.webdav_client.WebDAVClient.upload_file", new=fake_upload), patch(
        "services.webdav_client.WebDAVClient.download_file", new=fake_download
    ):
        up = client.post(
            "/api/media/upload",
            headers=admin_hdr,
            data={"file": (io.BytesIO(png_bytes), "product.png")},
            content_type="multipart/form-data",
        )
        assert up.status_code == 201
        media = up.get_json()["media"]
        assert media["storage_type"] == "webdav"
        assert media["thumb_url"] is not None

        thumb_resp = client.get(media["thumb_url"], headers=admin_hdr)
        assert thumb_resp.status_code == 200
        assert thumb_resp.mimetype == "image/webp"
        assert len(thumb_resp.data) < len(png_bytes)

        file_resp = client.get(media["file_url"], headers=admin_hdr)
        assert file_resp.status_code == 200
        assert file_resp.data == png_bytes

        # Admin Global Media Library lists the uploaded WebDAV asset
        lib = client.get("/api/admin/media?storage_type=webdav", headers=admin_hdr).get_json()
        assert lib["total"] >= 1
        assert any(item["id"] == media["id"] for item in lib["items"])


def test_end_to_end_generation_portfolio_and_env_context_summarization(client, monkeypatch):
    from services import session_service

    # Configure context summarization strictly via deployment env vars
    monkeypatch.setenv("CONTEXT_MEMORY_ENABLED", "true")
    monkeypatch.setenv("CONTEXT_SUMMARY_ENABLED", "true")
    monkeypatch.setenv("CONTEXT_SUMMARY_BASE_URL", "https://sum.mock.local/v1")
    monkeypatch.setenv("CONTEXT_SUMMARY_API_KEY", "sk-env-sum")
    monkeypatch.setenv("CONTEXT_SUMMARY_MODEL", "gpt-4o-mini")
    monkeypatch.setenv("CONTEXT_SUMMARY_MAX_TURNS", "2")

    admin_hdr = _login(client)
    acc_id = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "OpenAI",
            "variant_id": "openai_official",
            "credentials": {"api_key": "sk-test"},
            "enabled_models": ["gpt-image-1.5"],
        },
    ).get_json()["id"]

    sess_id = client.post("/api/sessions", headers=admin_hdr, json={"title": "测试会话"}).get_json()["session"]["id"]
    fake_png_b64 = base64.b64encode(_make_png_bytes(512, 512)).decode("ascii")

    def fake_requests_post(url, *args, **kwargs):
        resp = MagicMock()
        resp.status_code = 200
        if "images/generations" in url:
            resp.json.return_value = {
                "data": [{"b64_json": fake_png_b64}],
                "usage": {"input_tokens": 120, "output_tokens": 250, "total_tokens": 370},
            }
        elif "chat/completions" in url:
            resp.json.return_value = {
                "choices": [{"message": {"content": "摘要：用户正在创作赛博朋克玻璃质感产品海报。"}}],
                "usage": {"prompt_tokens": 80, "completion_tokens": 30, "total_tokens": 110},
            }
        else:
            resp.json.return_value = {}
        return resp

    with patch("requests.post", side_effect=fake_requests_post):
        for i in range(2):
            gen = client.post(
                "/api/generate",
                headers={**admin_hdr, "X-Forwarded-For": "203.0.113.42"},
                json={
                    "mode": "text2image",
                    "account_id": acc_id,
                    "model_id": "gpt-image-1.5",
                    "session_id": sess_id,
                    "prompt": f"第 {i+1} 轮：赛博朋克玻璃质感产品海报",
                },
            )
            assert gen.status_code == 202
            tid = gen.get_json()["task"]["id"]
            for _ in range(40):
                st = client.get(f"/api/tasks/{tid}", headers=admin_hdr).get_json()["task"]
                if st["status"] in ("succeeded", "failed"):
                    break
                time.sleep(0.05)
            assert st["status"] == "succeeded", f"Task failed: {st.get('error_message')}"
            assert st["media"]["thumb_url"] is not None

    # UI session response must NOT expose context_summary fields, and list includes first_prompt
    sess_ui = client.get(f"/api/sessions/{sess_id}", headers=admin_hdr).get_json()["session"]
    assert "context_summary" not in sess_ui
    sess_list = client.get("/api/sessions", headers=admin_hdr).get_json()["sessions"]
    assert any(s["id"] == sess_id and "赛博朋克" in (s.get("first_prompt") or "") for s in sess_list)

    # Backend DB silently summarized after 2 turns via env config
    raw_sess = session_service.get_session(sess_id)
    assert "赛博朋克" in raw_sess["context_summary"]
    assert raw_sess["summarized_turn_count"] == 2

    # Portfolio Gallery API returns generated works
    pf = client.get("/api/studio/portfolio?category=image", headers=admin_hdr).get_json()
    assert pf["total"] == 2

    # Verify telemetry logs & metrics recorded IP, tokens, and env summarizer call
    metrics = client.get("/api/admin/metrics", headers=admin_hdr).get_json()
    assert metrics["total_calls"] >= 3
    assert metrics["total_tokens"] == 370 * 2 + 110
    assert any(ip["ip"] == "203.0.113.42" for ip in metrics["top_ips"])


def test_live_model_fetch_unavailable_error_and_legacy_v1_compat(client, tmp_path):
    from services import legacy_compat

    admin_hdr = _login(client)

    # 1. Admin live API model fetching (mocking OpenAI /models)
    mock_models_resp = MagicMock()
    mock_models_resp.status_code = 200
    mock_models_resp.json.return_value = {
        "data": [
            {"id": "gpt-image-1.5", "object": "model"},
            {"id": "sora-2", "object": "model"},
        ]
    }
    with patch("requests.get", return_value=mock_models_resp):
        fetch_res = client.post(
            "/api/admin/providers/fetch-models",
            headers=admin_hdr,
            json={"variant_id": "openai_official", "credentials": {"api_key": "sk-live-test"}},
        )
        assert fetch_res.status_code == 200
        body = fetch_res.get_json()
        assert body["ok"] is True
        fetched_ids = {m["id"] for m in body["models"]}
        assert {"gpt-image-1.5", "sora-2"}.issubset(fetched_ids)

    # Save account with live-fetched models
    acc_id = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "OpenAI Live",
            "variant_id": "openai_official",
            "credentials": {"api_key": "sk-live-test"},
            "enabled_models": ["gpt-image-1.5"],
            "models_catalog": body["models"],
        },
    ).get_json()["id"]

    # 2. Requesting a model that is unavailable/disabled returns explicit Chinese error
    gen_bad = client.post(
        "/api/generate",
        headers=admin_hdr,
        json={
            "mode": "text2image",
            "account_id": acc_id,
            "model_id": "non-existent-model-xyz",
            "prompt": "test unavailable model",
        },
    )
    assert gen_bad.status_code == 400
    assert "当前不可用" in (gen_bad.get_json().get("error") or "")

    # 3. Legacy v1 history.json + logs/<task_id>/log.md idempotent import
    legacy_root = tmp_path / "legacy_v1"
    (legacy_root / "histories").mkdir(parents=True)
    (legacy_root / "logs" / "task-old-1").mkdir(parents=True)
    (legacy_root / "images").mkdir(parents=True)

    img_path = legacy_root / "images" / "old_demo.png"
    img_path.write_bytes(_make_png_bytes(160, 120))

    (legacy_root / "histories" / "history.json").write_text(
        json.dumps(
            [
                {
                    "task_id": "task-old-1",
                    "prompt": "旧版 v1 历史生图测试",
                    "model": "veo-3.0-generate-preview",
                    "status": "completed",
                    "timestamp": "2025-11-01T10:00:00Z",
                    "image_url": "/images/old_demo.png",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    (legacy_root / "logs" / "task-old-1" / "log.md").write_text(
        "# Task task-old-1\n- model: veo-3.0-generate-preview\n- prompt: 旧版 v1 历史生图测试\n- status: succeeded\n",
        encoding="utf-8",
    )

    stats1 = legacy_compat.import_legacy_v1_data(base_dir=str(legacy_root))
    assert stats1["imported_logs"] >= 1
    assert stats1["imported_history"] >= 1

    # Running again must be idempotent (zero duplicate imports)
    stats2 = legacy_compat.import_legacy_v1_data(base_dir=str(legacy_root))
    assert stats2["imported_logs"] == 0
    assert stats2["imported_history"] == 0

    # Verify /api/admin/logs returns normalized legacy row with is_legacy=True
    logs_res = client.get("/api/admin/logs?limit=20", headers=admin_hdr)
    assert logs_res.status_code == 200
    items = logs_res.get_json()["items"]
    assert any(lg.get("is_legacy") is True for lg in items)


def test_v23_provider_edit_secret_preservation_and_model_mapping(client):
    import db

    admin_hdr = _login(client)
    create_res = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "OpenAI Primary",
            "variant_id": "openai_official",
            "credentials": {"api_key": "sk-super-secret-original-9999"},
            "enabled_models": ["gpt-image-1.5"],
            "models_catalog": [
                {"id": "gpt-image-1.5", "name": "GPT Image 1.5", "capabilities": ["text2image", "ecommerce"]}
            ],
        },
    )
    assert create_res.status_code == 201
    acc_id = create_res.get_json()["id"]

    # GET single account returns masked credentials + extra_config + models_catalog
    detail = client.get(f"/api/admin/accounts/{acc_id}", headers=admin_hdr)
    assert detail.status_code == 200
    acc = detail.get_json()["account"]
    assert acc["name"] == "OpenAI Primary"
    assert acc["credentials"]["api_key"] != "sk-super-secret-original-9999"
    assert "****" in acc["credentials"]["api_key"] or "..." in acc["credentials"]["api_key"]

    # PUT edits name, priority, extra_config, per-model alias/cost/caps while preserving original secret
    upd = client.put(
        f"/api/admin/accounts/{acc_id}",
        headers=admin_hdr,
        json={
            "name": "OpenAI Enterprise Gateway",
            "priority": 10,
            "is_enabled": True,
            "credentials": {"api_key": ""},
            "extra_config": {
                "base_url_override": "https://gateway.example.com/v1",
                "timeout_sec": 180,
                "max_concurrency": 12,
                "proxy_url": "http://127.0.0.1:7890",
                "custom_headers": {"X-Tenant": "studio-pro"},
                "notes": "Production route",
                "is_default": True,
            },
            "enabled_models": ["gpt-image-1.5", "sora-2-pro"],
            "models_catalog": [
                {
                    "id": "gpt-image-1.5",
                    "name": "旗舰电商图模型",
                    "capabilities": ["text2image", "image_edit", "ecommerce"],
                    "estimated_cost_usd": 0.04,
                },
                {
                    "id": "sora-2-pro",
                    "name": "Sora 2 Pro",
                    "capabilities": ["text2video", "tvc"],
                    "estimated_cost_usd": 0.25,
                },
            ],
        },
    )
    assert upd.status_code == 200

    # Verify secret preserved in DB & extra_config + custom_base_url synced
    raw_acc = db.get_provider_account(acc_id, include_secrets=True)
    assert raw_acc["name"] == "OpenAI Enterprise Gateway"
    assert raw_acc["priority"] == 10
    assert raw_acc["credentials"]["api_key"] == "sk-super-secret-original-9999"
    assert raw_acc["credentials"]["custom_base_url"] == "https://gateway.example.com/v1"
    assert raw_acc["extra_config"]["timeout_sec"] == 180
    assert raw_acc["extra_config"]["max_concurrency"] == 12
    assert raw_acc["extra_config"]["is_default"] is True
    assert len(raw_acc["models_catalog"]) == 2
    assert any(m["id"] == "sora-2-pro" and m["estimated_cost_usd"] == 0.25 for m in raw_acc["models_catalog"])


def test_v23_waterfall_display_prompt_separation_and_input_media(client):
    admin_hdr = _login(client)
    acc_id = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "OpenAI Ecom",
            "variant_id": "openai_official",
            "credentials": {"api_key": "sk-ecom"},
            "enabled_models": ["gpt-image-1.5"],
        },
    ).get_json()["id"]

    # Upload product image
    up = client.post(
        "/api/media/upload",
        headers=admin_hdr,
        data={"file": (io.BytesIO(_make_png_bytes(256, 256)), "bottle.png")},
        content_type="multipart/form-data",
    )
    assert up.status_code == 201
    prod_media_id = up.get_json()["media"]["id"]

    sess_id = client.post("/api/sessions", headers=admin_hdr, json={"title": "电商分离测试"}).get_json()["session"]["id"]
    fake_png_b64 = base64.b64encode(_make_png_bytes(256, 256)).decode("ascii")

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "data": [{"b64_json": fake_png_b64}],
        "usage": {"input_tokens": 50, "output_tokens": 100, "total_tokens": 150},
    }

    with patch("requests.post", return_value=mock_resp):
        gen = client.post(
            "/api/generate",
            headers=admin_hdr,
            json={
                "mode": "ecommerce",
                "account_id": acc_id,
                "model_id": "gpt-image-1.5",
                "session_id": sess_id,
                "structured": {
                    "product_image_id": prod_media_id,
                    "product_name": "极光玻璃保温杯",
                    "platform_id": "amazon_main",
                    "market_id": "us_na",
                    "visual_style": "studio_luxury",
                },
            },
        )
        assert gen.status_code == 202
        tid = gen.get_json()["task"]["id"]
        for _ in range(40):
            st = client.get(f"/api/tasks/{tid}", headers=admin_hdr).get_json()["task"]
            if st["status"] in ("succeeded", "failed"):
                break
            time.sleep(0.05)
        assert st["status"] == "succeeded", f"Task failed: {st.get('error_message')}"

    detail = client.get(f"/api/sessions/{sess_id}", headers=admin_hdr).get_json()
    msgs = detail["messages"]
    assert len(msgs) == 1
    m0 = msgs[0]
    # User display_prompt must NOT contain compiled preset/policy boilerplate
    assert m0["display_prompt"] == ""
    assert "[GLOBAL E-COMMERCE PRODUCT PHOTOGRAPHY]" in m0["compiled_prompt"]
    assert len(m0["compiled_prompt"]) > 40
    # Input media attachment returned with role label
    assert len(m0["input_media"]) == 1
    assert m0["input_media"][0]["id"] == prod_media_id
    assert m0["input_media"][0]["role_label"] == "产品主图"


def test_models_api_handles_missing_media_type_and_mask_edit_toggle(client):
    """Regression test: /api/models must never KeyError on missing media_type and must expose supports_mask_edit."""
    admin_hdr = _login(client)
    acc_id = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "Custom Edited Provider",
            "variant_id": "openai_official",
            "credentials": {"api_key": "sk-mask-test"},
            "enabled_models": ["gpt-image-1.5", "dall-e-3", "sora-2"],
            "models_catalog": [
                {
                    "id": "gpt-image-1.5",
                    "name": "GPT Image 1.5",
                    "capabilities": ["text2image", "image_edit"],
                    "estimated_cost_usd": 0.04,
                },
                {
                    "id": "dall-e-3",
                    "name": "DALL-E 3",
                    "capabilities": ["text2image", "image_edit"],
                    "estimated_cost_usd": 0.08,
                },
                {
                    "id": "sora-2",
                    "name": "Sora 2",
                    "capabilities": ["text2video", "image2video"],
                    "estimated_cost_usd": 0.25,
                },
            ],
        },
    ).get_json()["id"]

    # Also simulate an older partial models_catalog row directly in DB (missing media_type completely)
    import db, json
    with db.db_session() as conn:
        conn.execute(
            "UPDATE provider_accounts SET models_catalog_json = ? WHERE id = ?",
            (
                json.dumps([
                    {"id": "gpt-image-1.5", "name": "GPT Image 1.5", "capabilities": ["text2image", "image_edit"]},
                    {"id": "dall-e-3", "name": "DALL-E 3", "capabilities": ["text2image", "image_edit"]},
                    {"id": "sora-2", "name": "Sora 2", "capabilities": ["text2video", "image2video"]},
                ]),
                acc_id,
            ),
        )

    # /api/models must succeed with 200 (no KeyError: 'media_type')
    res_img = client.get("/api/models?capability=image_edit", headers=admin_hdr)
    assert res_img.status_code == 200
    img_models = {m["model_id"]: m for m in res_img.get_json()["models"]}
    assert img_models["gpt-image-1.5"]["media_type"] == "image"
    assert img_models["gpt-image-1.5"]["supports_mask_edit"] is True
    assert img_models["gpt-image-1.5"]["detected_mask_edit"] is True
    assert "dall-e-3" not in img_models
    t2i_models = {m["model_id"]: m for m in client.get("/api/models?capability=text2image", headers=admin_hdr).get_json()["models"]}
    assert t2i_models["dall-e-3"]["supports_mask_edit"] is False
    assert t2i_models["dall-e-3"]["detected_mask_edit"] is False

    # Legacy "image2video" typo normalized to "img2video"
    res_vid = client.get("/api/models?capability=img2video", headers=admin_hdr)
    assert res_vid.status_code == 200
    vid_models = {m["model_id"]: m for m in res_vid.get_json()["models"]}
    assert "sora-2" in vid_models
    assert vid_models["sora-2"]["media_type"] == "video"

    # v2.6.0: Built-in models keep authoritative profile; custom models support manual capability & brush toggle
    put_res = client.put(
        f"/api/admin/accounts/{acc_id}",
        headers=admin_hdr,
        json={
            "enabled_models": ["gpt-image-1.5", "my-custom-editor-v1"],
            "models_catalog": [
                {"id": "gpt-image-1.5", "name": "GPT Image 1.5", "capabilities": ["text2image", "image_edit"]},
                {
                    "id": "my-custom-editor-v1",
                    "name": "My Custom Editor",
                    "is_custom": True,
                    "media_type": "image",
                    "capabilities": ["text2image", "image_edit"],
                    "supports_canvas_edit": True,
                    "supports_mask_edit": True,
                },
            ],
        },
    )
    assert put_res.status_code == 200
    res_img2 = client.get("/api/models?capability=image_edit", headers=admin_hdr)
    assert res_img2.status_code == 200
    img_models2 = {m["model_id"]: m for m in res_img2.get_json()["models"]}
    assert img_models2["gpt-image-1.5"]["supports_mask_edit"] is True
    assert img_models2["my-custom-editor-v1"]["is_custom"] is True
    assert img_models2["my-custom-editor-v1"]["supports_mask_edit"] is True


# =====================================================================
# AIVeo3 v2.6.0 Upgrade Regression & Feature Tests
# =====================================================================

def test_v260_multi_provider_capability_db_and_routing(client):
    """Verify multi-provider capability DB, Google gemini-nano-banana-3 routing, and Aliyun happywan video routing."""
    import model_capabilities
    from adapters.google_adapter import GoogleProviderAdapter as GoogleAdapter
    from adapters.aliyun_adapter import AliyunBailianAdapter as AliyunAdapter

    # 1. Curated multi-provider capability inference (including relay prefix stripping)
    nano = model_capabilities.resolve_model_capabilities({"vendor": "google"}, "gemini-nano-banana-3")
    assert nano["media_type"] == "image"
    assert "text2image" in nano["capabilities"]
    assert "image_edit" in nano["capabilities"]
    assert nano["supports_canvas_edit"] is True
    assert nano["mask_mode"] == "composite_inpaint"
    assert "tvc" not in nano["capabilities"]
    assert "ecommerce" not in nano["capabilities"]

    seedance = model_capabilities.resolve_model_capabilities({"vendor": "openai"}, "bytedance/seedance-1.5-pro")
    assert seedance["media_type"] == "video"
    assert "text2video" in seedance["capabilities"]
    assert "img2video" in seedance["capabilities"]

    kling = model_capabilities.resolve_model_capabilities({"vendor": "openai"}, "kuaishou/kling-v2.1-pro")
    assert kling["media_type"] == "video"
    assert 5 in kling["durations"]

    import provider_registry
    from adapters.base import GenerationRequest

    # 2. Google gemini-nano-banana-3 & omni must use :generateContent, NEVER :predict
    g_adapter = GoogleAdapter(
        provider_registry.get_variant("google_gemini_api"),
        {"api_key": "AIza-test"},
    )
    called_urls = []
    fake_png_b64 = base64.b64encode(_make_png_bytes(64, 64)).decode("ascii")

    def fake_google_post(url, **kwargs):
        called_urls.append(url)
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"inlineData": {"mimeType": "image/png", "data": fake_png_b64}}
                        ]
                    }
                }
            ]
        }
        return resp

    with patch("adapters.google_adapter.requests.post", side_effect=fake_google_post):
        out = g_adapter.generate(
            GenerationRequest(mode="text2image", model_id="gemini-nano-banana-3", prompt="a golden cat"),
            nano,
        )
        assert out.media_type == "image"
        assert len(called_urls) == 1
        assert ":generateContent" in called_urls[0]
        assert ":predict" not in called_urls[0]

    # 3. Aliyun happywan in text2video must hit video-synthesis, NEVER image-synthesis
    a_adapter = AliyunAdapter(
        provider_registry.get_variant("aliyun_bailian_cn"),
        {"api_key": "sk-aliyun-test"},
    )
    aliyun_urls = []

    def fake_aliyun_post(url, **kwargs):
        aliyun_urls.append(url)
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {"output": {"task_id": "task-happywan-1"}}
        return resp

    def fake_aliyun_get(url, **kwargs):
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {
            "output": {
                "task_status": "SUCCEEDED",
                "video_url": "https://mock.oss/happywan.mp4",
            }
        }
        return resp

    with patch("adapters.aliyun_adapter.requests.post", side_effect=fake_aliyun_post), patch(
        "adapters.aliyun_adapter.requests.get", side_effect=fake_aliyun_get
    ), patch(
        "adapters.aliyun_adapter.download_binary",
        return_value=(b"\x00\x00\x00\x18ftypmp42", "video/mp4"),
    ):
        happywan_meta = model_capabilities.resolve_model_capabilities(
            {"vendor": "aliyun"}, "happywan-2.1"
        )
        v_out = a_adapter.generate(
            GenerationRequest(mode="text2video", model_id="happywan-2.1", prompt="ocean waves at sunset"),
            happywan_meta,
            poll_interval=0,
        )
        assert v_out.media_type == "video"
        assert len(aliyun_urls) == 1
        assert "video-generation/video-synthesis" in aliyun_urls[0]
        assert "text2image" not in aliyun_urls[0]


def test_v260_guest_readonly_mode_and_strict_403_guard(client):
    """Guest token can read showcase sessions/portfolio/library, but ALL write APIs return 403."""
    admin_hdr = _login(client)
    # Create an admin session so guest has showcase content
    s_resp = client.post("/api/sessions", headers=admin_hdr, json={"title": "Showcase Session", "mode": "text2image"})
    assert s_resp.status_code == 201
    sid = s_resp.get_json()["session"]["id"]

    # Acquire guest token
    g_resp = client.post("/api/auth/guest")
    assert g_resp.status_code == 200
    g_data = g_resp.get_json()
    assert g_data["user"]["role"] == "guest"
    guest_hdr = {"Authorization": f"Bearer {g_data['token']}"}

    # Read endpoints succeed
    me = client.get("/api/auth/me", headers=guest_hdr)
    assert me.status_code == 200
    assert me.get_json()["user"]["role"] == "guest"
    assert "video_decode_mode" in me.get_json().get("general", {})

    sess_list = client.get("/api/sessions", headers=guest_hdr)
    assert sess_list.status_code == 200
    assert any(s["id"] == sid for s in sess_list.get_json()["sessions"])

    assert client.get(f"/api/sessions/{sid}", headers=guest_hdr).status_code == 200
    assert client.get("/api/studio/portfolio", headers=guest_hdr).status_code == 200
    assert client.get("/api/media/library", headers=guest_hdr).status_code == 200

    # ALL write endpoints MUST return 403
    assert client.post("/api/sessions", headers=guest_hdr, json={"title": "No"}).status_code == 403
    assert client.delete(f"/api/sessions/{sid}", headers=guest_hdr).status_code == 403
    assert client.post("/api/generate", headers=guest_hdr, json={"mode": "text2image", "prompt": "hi"}).status_code == 403
    assert client.post(
        "/api/media/upload",
        headers=guest_hdr,
        data={"file": (io.BytesIO(_make_png_bytes(32, 32)), "g.png")},
        content_type="multipart/form-data",
    ).status_code == 403
    assert client.get("/api/admin/metrics", headers=guest_hdr).status_code == 403


def test_v260_attachment_source_pagination_and_general_settings(client):
    """Verify attachment uncompressed upload, 15/page server pagination, and general decode mode setting."""
    admin_hdr = _login(client)

    # Upload 17 distinct attachments to verify 15/page server pagination and asset_source='attachment'
    for i in range(17):
        png_bytes = _make_png_bytes(100 + i, 100 + i)
        up = client.post(
            "/api/media/upload",
            headers=admin_hdr,
            data={"file": (io.BytesIO(png_bytes), f"attach_{i:02d}.png")},
            content_type="multipart/form-data",
        )
        assert up.status_code == 201
        m = up.get_json()["media"]
        assert m["asset_source"] == "attachment"
        assert m["size_bytes"] == len(png_bytes)

    page1 = client.get("/api/admin/media?page=1&page_size=15&asset_source=attachment", headers=admin_hdr).get_json()
    assert page1["total"] == 17
    assert page1["page"] == 1
    assert page1["page_size"] == 15
    assert page1["total_pages"] == 2
    assert len(page1["items"]) == 15

    page2 = client.get("/api/admin/media?page=2&page_size=15&asset_source=attachment", headers=admin_hdr).get_json()
    assert len(page2["items"]) == 2

    # Logs pagination schema
    logs_p1 = client.get("/api/admin/logs?page=1&page_size=15", headers=admin_hdr).get_json()
    assert "page" in logs_p1 and "page_size" in logs_p1 and "total_pages" in logs_p1

    # General settings: video_decode_mode toggle
    put_gen = client.put(
        "/api/admin/settings/general",
        headers=admin_hdr,
        json={"site_title": "AIVeo3 Studio", "video_decode_mode": "software"},
    )
    assert put_gen.status_code == 200
    assert put_gen.get_json().get("ok") is True
    me = client.get("/api/auth/me", headers=admin_hdr).get_json()
    assert me["general"]["video_decode_mode"] == "software"


def test_v260_hls_512k_fmp4_transcoding_and_streaming(client, tmp_path):
    """Verify real FFmpeg 512 Kbps fMP4 HLS transcoding keeps original intact and serves playlist + segments."""
    import shutil
    import subprocess
    from services import media_service

    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg not installed in test environment")

    admin_hdr = _login(client)
    # Synthesize a 4-second 720p test MP4 video with audio
    sample_mp4 = tmp_path / "sample.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100",
            "-t", "4",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-b:v", "1800k",
            "-c:a", "aac", "-b:a", "128k",
            str(sample_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    raw_bytes = sample_mp4.read_bytes()
    up = client.post(
        "/api/media/upload",
        headers=admin_hdr,
        data={"file": (io.BytesIO(raw_bytes), "clip_720p.mp4")},
        content_type="multipart/form-data",
    )
    assert up.status_code == 201
    media = up.get_json()["media"]
    mid = media["id"]

    # Original file must remain byte-for-byte untouched
    orig_resp = client.get(media["file_url"], headers=admin_hdr)
    assert orig_resp.status_code == 200
    assert orig_resp.data == raw_bytes

    # Request HLS playlist (triggers on-demand 512 Kbps fMP4 transcode if not yet finished)
    pl_resp = client.get(f"/api/media/{mid}/hls/index.m3u8", headers=admin_hdr)
    assert pl_resp.status_code == 200
    pl_text = pl_resp.data.decode("utf-8")
    assert "#EXTM3U" in pl_text
    assert "init.mp4" in pl_text

    # Fetch init.mp4 and first m4s segment
    init_resp = client.get(f"/api/media/{mid}/hls/init.mp4", headers=admin_hdr)
    assert init_resp.status_code == 200
    assert len(init_resp.data) > 100

    seg_lines = [ln.strip() for ln in pl_text.splitlines() if ln.strip() and not ln.startswith("#")]
    assert len(seg_lines) >= 2
    seg_resp = client.get(f"/api/media/{mid}/hls/{seg_lines[0]}", headers=admin_hdr)
    assert seg_resp.status_code == 200
    assert len(seg_resp.data) > 100


def test_v266_model_capabilities_audit_and_custom_override(client):
    import model_capabilities
    import provider_registry

    # 1. Verify fixed video & video_edit models across vendors
    wan_v2v = model_capabilities.resolve_model_capabilities({"vendor": "aliyun"}, "wan2.7-v2v")
    assert wan_v2v["media_type"] == "video"
    assert "video_edit" in wan_v2v["capabilities"]

    wan_vace = model_capabilities.resolve_model_capabilities({"vendor": "aliyun"}, "wanx2.1-vace-plus")
    assert wan_vace["media_type"] == "video"
    assert "video_edit" in wan_vace["capabilities"]

    veo3 = model_capabilities.resolve_model_capabilities({"vendor": "google"}, "veo-3.0-generate-preview")
    assert veo3["media_type"] == "video"
    assert {"text2video", "img2video", "video_extend"}.issubset(set(veo3["capabilities"]))

    mm_dir = model_capabilities.resolve_model_capabilities({"vendor": "minimax"}, "T2V-01-Director")
    assert mm_dir["media_type"] == "video"
    assert "text2video" in mm_dir["capabilities"]

    kling_img = model_capabilities.resolve_model_capabilities({"vendor": "kuaishou"}, "kling-v2")
    assert kling_img["media_type"] == "image"

    photon = model_capabilities.resolve_model_capabilities({"vendor": "luma"}, "photon-1")
    assert photon["media_type"] == "image"
    assert "text2image" in photon["capabilities"]

    # 2. Verify LLM models receive text_chat capability
    gpt4o = model_capabilities.resolve_model_capabilities({"vendor": "openai"}, "gpt-4o")
    assert gpt4o["media_type"] == "text"
    assert gpt4o["capabilities"] == ["text_chat"]

    gemini = model_capabilities.resolve_model_capabilities({"vendor": "google"}, "gemini-2.5-flash")
    assert gemini["media_type"] == "text"
    assert gemini["capabilities"] == ["text_chat"]

    # 3. Verify custom_override preserves admin edits
    variant = provider_registry.get_variant("openai_official")
    edited = provider_registry.normalize_model_meta(
        variant,
        {
            "id": "sora-2",
            "name": "Sora 2 Custom",
            "media_type": "video",
            "capabilities": ["text2video", "video_edit"],
            "aspect_ratios": ["16:9", "9:16"],
            "durations": [5, 10],
            "is_custom": True,
        },
    )
    assert edited["capabilities"] == ["text2video", "video_edit"]
    assert edited["custom_override"] is True


def test_v266_priority_text_chat_routing_and_context_isolation(client):
    from adapters.base import GenerationResult
    from services import context_router, session_service

    admin_hdr = _login(client)

    # Create two channels with different priorities (priority 10 vs 50)
    low_acc = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "Low Priority Text",
            "variant_id": "openai_official",
            "priority": 50,
            "credentials": {"api_key": "sk-low"},
            "enabled_models": ["gpt-4o-mini"],
        },
    ).get_json()["id"]

    high_acc = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "High Priority Text",
            "variant_id": "openai_official",
            "priority": 10,
            "credentials": {"api_key": "sk-high"},
            "enabled_models": ["gpt-4o", "gpt-image-1.5"],
        },
    ).get_json()["id"]

    # /api/models?capability=text_chat must return ONLY the single highest-priority text model
    m_res = client.get("/api/models?capability=text_chat", headers=admin_hdr).get_json()
    assert m_res["auto_routed"] is True
    assert len(m_res["models"]) == 1
    assert m_res["models"][0]["account_id"] == high_acc
    assert m_res["models"][0]["model_id"] == "gpt-4o"

    # Submitting text_chat even with low_acc passed by client MUST still route to high_acc
    sess_id = client.post("/api/sessions", headers=admin_hdr, json={"title": "Text Chat Test"}).get_json()["session"]["id"]

    captured_reqs = []

    def fake_generate(self, req, *args, **kwargs):
        captured_reqs.append(req)
        if req.mode == "text_chat":
            return GenerationResult(
                text_content="这是高优先级文本模型的回复",
                content_bytes=b"",
                mime_type="text/plain",
                media_type="text",
                endpoint_url="https://api.openai.com/v1/chat/completions",
                prompt_tokens=20,
                completion_tokens=15,
                total_tokens=35,
            )
        return GenerationResult(
            content_bytes=_make_png_bytes(128, 128),
            mime_type="image/png",
            media_type="image",
            endpoint_url="https://api.openai.com/v1/images/generations",
            prompt_tokens=10,
            completion_tokens=5,
            total_tokens=15,
        )

    with patch("adapters.openai_adapter.OpenAIProviderAdapter.generate", new=fake_generate):
        gen = client.post(
            "/api/generate",
            headers=admin_hdr,
            json={
                "mode": "text_chat",
                "account_id": low_acc,
                "model_id": "gpt-4o-mini",
                "session_id": sess_id,
                "prompt": "帮我构思一个科幻短片开场",
            },
        )
        assert gen.status_code == 202
        task_info = gen.get_json()["task"]
        assert task_info["account_id"] == high_acc
        assert task_info["model_id"] == "gpt-4o"

        for _ in range(40):
            st = client.get(f"/api/tasks/{task_info['id']}", headers=admin_hdr).get_json()["task"]
            if st["status"] in ("succeeded", "failed"):
                break
            time.sleep(0.05)
        assert st["status"] == "succeeded", f"Task failed: {st.get('error_message')}"

    # Verify assistant_text persisted in session_messages
    msgs = client.get(f"/api/sessions/{sess_id}", headers=admin_hdr).get_json()["messages"]
    assert len(msgs) == 1
    assert msgs[0]["assistant_text"] == "这是高优先级文本模型的回复"

    # Verify empty-prompt image_edit is allowed and context_router prepends EMPTY_IMAGE_EDIT_PREFACE
    up = client.post(
        "/api/media/upload",
        headers=admin_hdr,
        data={"file": (io.BytesIO(_make_png_bytes(64, 64)), "src.png")},
        content_type="multipart/form-data",
    ).get_json()["media"]

    router_prompts = []

    def fake_router_generate(self, req, *args, **kwargs):
        if req.mode == "text_chat":
            router_prompts.append(req.prompt)
            return GenerationResult(
                text_content="Enhance lighting and polish details of the image",
                content_bytes=b"",
                mime_type="text/plain",
                media_type="text",
                endpoint_url="https://api.openai.com/v1/chat/completions",
            )
        return GenerationResult(
            content_bytes=_make_png_bytes(128, 128),
            mime_type="image/png",
            media_type="image",
            endpoint_url="https://api.openai.com/v1/images/edits",
        )

    with patch("adapters.openai_adapter.OpenAIProviderAdapter.generate", new=fake_router_generate):
        edit_gen = client.post(
            "/api/generate",
            headers=admin_hdr,
            json={
                "mode": "image_edit",
                "account_id": high_acc,
                "model_id": "gpt-image-1.5",
                "session_id": sess_id,
                "source_media_id": up["id"],
                "prompt": "",
            },
        )
        assert edit_gen.status_code == 202
        tid2 = edit_gen.get_json()["task"]["id"]
        for _ in range(40):
            st2 = client.get(f"/api/tasks/{tid2}", headers=admin_hdr).get_json()["task"]
            if st2["status"] in ("succeeded", "failed"):
                break
            time.sleep(0.05)
        assert st2["status"] == "succeeded", f"Task2 failed: {st2.get('error_message')}"

    assert len(router_prompts) >= 1
    assert context_router.EMPTY_IMAGE_EDIT_PREFACE in router_prompts[-1]


def test_v266_multi_ref_images_and_mentioned_media_keys_and_admin_single_model_api(client):
    from adapters.base import GenerationResult

    admin_hdr = _login(client)
    acc_id = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "MultiRef Channel",
            "variant_id": "openai_official",
            "priority": 20,
            "credentials": {"api_key": "sk-mref"},
            "extra_config": {"notes": "test channel", "timeout_sec": 90},
            "enabled_models": ["gpt-image-1.5"],
        },
    ).get_json()["id"]

    # Admin single-model parameter update & toggle API
    upd = client.put(
        f"/api/admin/accounts/{acc_id}/models/gpt-image-1.5",
        headers=admin_hdr,
        json={
            "name": "GPT Image 1.5 Pro",
            "capabilities": ["text2image", "image_edit"],
            "aspect_ratios": ["1:1", "16:9"],
            "estimated_cost_usd": 0.08,
            "enabled": True,
        },
    )
    assert upd.status_code == 200
    assert upd.get_json()["model"]["is_custom"] is False
    assert upd.get_json()["model"]["name"] == "GPT Image 1.5 Pro"
    assert upd.get_json()["model"]["name"] == "GPT Image 1.5 Pro"

    # Admin list accounts includes normalized models_catalog and active_text_model key
    acc_list = client.get("/api/admin/accounts", headers=admin_hdr).get_json()
    assert "active_text_model" in acc_list
    found = next(a for a in acc_list["accounts"] if a["id"] == acc_id)
    assert any(m["id"] == "gpt-image-1.5" and m["name"] == "GPT Image 1.5 Pro" for m in found["models_catalog"])

    # Upload 3 images: 2 as reference_media_ids + 1 as @-mentioned (using media_id/ref_tag keys)
    m1 = client.post("/api/media/upload", headers=admin_hdr, data={"file": (io.BytesIO(_make_png_bytes(40, 40)), "ref1.png")}, content_type="multipart/form-data").get_json()["media"]
    m2 = client.post("/api/media/upload", headers=admin_hdr, data={"file": (io.BytesIO(_make_png_bytes(41, 41)), "ref2.png")}, content_type="multipart/form-data").get_json()["media"]
    m3 = client.post("/api/media/upload", headers=admin_hdr, data={"file": (io.BytesIO(_make_png_bytes(42, 42)), "at3.png")}, content_type="multipart/form-data").get_json()["media"]

    seen_refs = []

    def fake_gen(self, req, *args, **kwargs):
        seen_refs.append((len(req.reference_images), req.prompt))
        return GenerationResult(
            content_bytes=_make_png_bytes(64, 64),
            mime_type="image/png",
            media_type="image",
            endpoint_url="https://api.openai.com/v1/images/generations",
        )

    with patch("adapters.openai_adapter.OpenAIProviderAdapter.generate", new=fake_gen):
        res = client.post(
            "/api/generate",
            headers=admin_hdr,
            json={
                "mode": "text2image",
                "account_id": acc_id,
                "model_id": "gpt-image-1.5",
                "prompt": "@图1 融合多张参考图生成海报",
                "reference_media_ids": [m1["id"], m2["id"]],
                "mentioned_media": [{"media_id": m3["id"], "ref_tag": "@图1", "name": "at3.png", "index": 1}],
            },
        )
        assert res.status_code == 202
        tid = res.get_json()["task"]["id"]
        sess_id = res.get_json()["session_id"]
        for _ in range(40):
            st = client.get(f"/api/tasks/{tid}", headers=admin_hdr).get_json()["task"]
            if st["status"] in ("succeeded", "failed"):
                break
            time.sleep(0.05)
        assert st["status"] == "succeeded", f"Task failed: {st.get('error_message')}"

    # All 3 reference images must be passed to the adapter and @图1 mapping injected
    assert seen_refs and seen_refs[0][0] == 3
    assert "@图1 -> Reference Asset #" in seen_refs[0][1]

    # Session message input_media should also contain all 3 attachments
    msgs = client.get(f"/api/sessions/{sess_id}", headers=admin_hdr).get_json()["messages"]
    assert len(msgs[0]["input_media"]) == 3


def test_v267_vendor_hls_and_custom_vs_official_editability_and_full_caps(client):
    """Verify:
    1. /vendor/hls.min.js returns 200 JS for HLS segmented playback.
    2. Official synced models (is_custom=False) keep capabilities/params read-only;
       Custom models (is_custom=True) allow full capability & parameter editing.
    3. Expanded official capabilities (first_last_frame, ref2video, video_extend, ref2image)
       are synced and reported in /api/models supported_capabilities.
    """
    # 1. Local vendor hls.min.js must be served directly (never 404)
    hls_resp = client.get("/vendor/hls.min.js?v=1.5.18")
    assert hls_resp.status_code == 200
    assert len(hls_resp.data) > 50000

    headers = _login(client)

    # Create provider account with both an official model (veo-3.1-generate-001) and a custom model
    acc_resp = client.post(
        "/api/admin/accounts",
        json={
            "name": "v267-cap-check",
            "variant_id": "google_gemini_api",
            "priority": 5,
            "is_enabled": True,
            "credentials": {"api_key": "AIzaSy-test-v267"},
            "enabled_models": ["veo-3.1-generate-001", "gemini-2.5-flash-image", "my-custom-v267"],
            "models_catalog": [
                {"id": "veo-3.1-generate-001", "name": "Veo 3.1", "is_custom": False},
                {"id": "gemini-2.5-flash-image", "name": "Gemini Image", "is_custom": False},
                {
                    "id": "my-custom-v267",
                    "name": "My Custom Model",
                    "is_custom": True,
                    "media_type": "video",
                    "capabilities": ["text2video", "ref2video"],
                    "aspect_ratios": ["16:9"],
                    "durations": [5],
                },
            ],
        },
        headers=headers,
    )
    assert acc_resp.status_code == 201
    acc_id = acc_resp.get_json()["id"]

    # 2a. Official model: attempting to tamper with official capabilities MUST NOT overwrite them
    tamper_resp = client.put(
        f"/api/admin/accounts/{acc_id}/models/veo-3.1-generate-001",
        json={
            "name": "Veo 3.1 别名",
            "estimated_cost_usd": 0.45,
            "capabilities": ["text2image"],  # should be ignored for official model!
            "aspect_ratios": ["1:1"],        # should be ignored for official model!
        },
        headers=headers,
    )
    assert tamper_resp.status_code == 200
    official_model = tamper_resp.get_json()["model"]
    assert official_model["name"] == "Veo 3.1 别名"
    assert official_model["estimated_cost_usd"] == 0.45
    assert "text2video" in official_model["capabilities"]
    assert "first_last_frame" in official_model["capabilities"]
    assert "ref2video" in official_model["capabilities"]
    assert "video_extend" in official_model["capabilities"]
    assert "text2image" not in official_model["capabilities"]

    # 2b. Custom model: editing capabilities & parameters MUST succeed and persist
    edit_custom_resp = client.put(
        f"/api/admin/accounts/{acc_id}/models/my-custom-v267",
        json={
            "name": "My Custom Edited",
            "media_type": "video",
            "capabilities": ["text2video", "first_last_frame", "video_extend"],
            "aspect_ratios": ["16:9", "9:16"],
            "durations": [6, 12],
        },
        headers=headers,
    )
    assert edit_custom_resp.status_code == 200
    custom_model = edit_custom_resp.get_json()["model"]
    assert custom_model["is_custom"] is True
    assert custom_model["name"] == "My Custom Edited"
    assert set(custom_model["capabilities"]) == {"text2video", "first_last_frame", "video_extend"}
    assert custom_model["aspect_ratios"] == ["16:9", "9:16"]
    assert custom_model["durations"] == [6, 12]

    # 3. /api/models reports supported_capabilities including expanded capabilities
    models_resp = client.get("/api/models", headers=headers)
    assert models_resp.status_code == 200
    mdata = models_resp.get_json()
    sup = set(mdata.get("supported_capabilities") or [])
    for expected_cap in ("text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend", "text2image", "ref2image", "image_edit"):
        assert expected_cap in sup, f"Missing expected capability {expected_cap} in {sup}"


def test_v269_official_meta_priority_multimodal_and_suffix_rules():
    """Verify Scheme A official-metadata-first resolution, additive multimodal union, and suffix constraints."""
    import model_capabilities
    import provider_registry

    google_v = provider_registry.get_variant("google_gemini_api")
    openrouter_v = provider_registry.get_variant("openai_compatible")
    aliyun_v = provider_registry.get_variant("aliyun_bailian_cn")

    # 1. gemini-omni-1.2-flash on Google: official Interactions API video-only model (NO text2image!)
    g_omni = model_capabilities.resolve_model_capabilities(
        google_v,
        "gemini-omni-1.2-flash",
        raw_api_meta={
            "name": "models/gemini-omni-1.2-flash",
            "displayName": "Gemini Omni 1.2 Flash",
            "supportedGenerationMethods": ["interactions"],
            "inputTokenLimit": 1048576,
        },
    )
    assert g_omni["media_type"] == "video"
    assert g_omni["protocol"] == "gemini_interactions"
    for cap in ("text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend"):
        assert cap in g_omni["capabilities"], f"missing {cap} on Google gemini-omni-1.2-flash"
    for forbidden in ("text2image", "ref2image", "image_edit"):
        assert forbidden not in g_omni["capabilities"], f"unexpected {forbidden} on gemini-omni-1.2-flash"
    assert g_omni["resolutions"] == ["360p", "720p", "1080p", "4k"]
    assert g_omni["aspect_ratios"] == ["16:9", "9:16"]
    assert g_omni["metadata_source"] == "official_api+curated"

    # 2. Full multimodal model on OpenRouter (architecture output_modalities drives multimodal)
    or_omni = model_capabilities.resolve_model_capabilities(
        openrouter_v,
        "google/gemini-3-multimodal-preview",
        raw_api_meta={
            "id": "google/gemini-3-multimodal-preview",
            "name": "Google: Gemini 3 Multimodal Preview",
            "architecture": {
                "modality": "text+image+audio+video->text+image+audio+video",
                "input_modalities": ["text", "image", "audio", "video"],
                "output_modalities": ["text", "image", "audio", "video"],
            },
            "context_length": 1048576,
        },
    )
    assert or_omni["media_type"] == "multimodal"
    assert or_omni["protocol"] == "openai_multimodal"
    assert set(or_omni["output_modalities"]) == {"text", "image", "audio", "video"}
    assert set(or_omni["input_modalities"]) == {"text", "image", "audio", "video"}
    for cap in ("text2video", "img2video", "text2image", "image_edit", "text_chat"):
        assert cap in or_omni["capabilities"]

    # 3. Official API output_modalities takes precedence over curated image-only rule
    or_img_txt = model_capabilities.resolve_model_capabilities(
        openrouter_v,
        "google/gemini-2.5-flash-image",
        raw_api_meta={
            "id": "google/gemini-2.5-flash-image",
            "architecture": {
                "input_modalities": ["text", "image"],
                "output_modalities": ["image", "text"],
            },
        },
    )
    assert or_img_txt["media_type"] == "multimodal"
    assert "text2image" in or_img_txt["capabilities"]
    assert "image_edit" in or_img_txt["capabilities"]
    assert "text_chat" in or_img_txt["capabilities"]
    assert or_img_txt["protocol"] == "openai_chat_image"

    # 4. Brand-new unknown multimodal model uses additive union (not if/elif)
    future_mm = model_capabilities.resolve_model_capabilities(
        openrouter_v,
        "acme/hyperion-x1",
        raw_api_meta={
            "id": "acme/hyperion-x1",
            "architecture": {
                "input_modalities": ["text", "image", "video"],
                "output_modalities": ["text", "image", "video"],
            },
        },
    )
    assert future_mm["media_type"] == "multimodal"
    assert future_mm["metadata_source"] == "official_api"
    for cap in ("text2video", "img2video", "video_edit", "text2image", "image_edit", "text_chat"):
        assert cap in future_mm["capabilities"]

    # 5. Qwen-Omni is text_chat (outputs text+audio, NOT image/video generation)
    qwen_omni = model_capabilities.resolve_model_capabilities(aliyun_v, "qwen2.5-omni-7b")
    assert qwen_omni["media_type"] == "text"
    assert qwen_omni["capabilities"] == ["text_chat"]

    # 6. PixVerse explicit -t2v suffix does NOT falsely claim img2video/first_last_frame
    pv_t2v = model_capabilities.resolve_model_capabilities(openrouter_v, "pixverse/pixverse-v7-t2v")
    assert pv_t2v["media_type"] == "video"
    assert pv_t2v["capabilities"] == ["text2video"]

    # 7. Google embedContent-only model has zero creative/chat capabilities
    g_embed = model_capabilities.resolve_model_capabilities(
        google_v,
        "text-embedding-004",
        raw_api_meta={"supportedGenerationMethods": ["embedContent"]},
    )
    assert g_embed["capabilities"] == []
    assert g_embed["protocol"] == "non_chat"


def test_v269_sync_persists_official_meta_and_preserves_custom_models(client):
    """Syncing live models persists official_meta across reads/updates and never wipes is_custom=True models."""
    admin_hdr = _login(client)

    create_res = client.post(
        "/api/admin/accounts",
        headers=admin_hdr,
        json={
            "name": "OpenRouter Prod",
            "variant_id": "openai_compatible",
            "credentials": {
                "api_key": "sk-or-test-key",
                "custom_base_url": "https://openrouter.ai/api/v1",
            },
            "enabled_models": ["my-custom-video-model"],
            "models_catalog": [
                {
                    "id": "my-custom-video-model",
                    "name": "自定义视频专线",
                    "is_custom": True,
                    "media_type": "video",
                    "capabilities": ["text2video", "img2video"],
                    "aspect_ratios": ["16:9", "9:16"],
                    "durations": [5, 10],
                }
            ],
        },
    )
    assert create_res.status_code == 201
    acc_id = create_res.get_json()["id"]

    # Mock OpenRouter /models response containing a brand-new full-modal model
    mock_or_resp = MagicMock()
    mock_or_resp.status_code = 200
    mock_or_resp.json.return_value = {
        "data": [
            {
                "id": "google/gemini-omni-1.2-flash",
                "name": "Google: Gemini Omni 1.2 Flash",
                "architecture": {
                    "modality": "text+image+audio+video->text+image+audio+video",
                    "input_modalities": ["text", "image", "audio", "video"],
                    "output_modalities": ["text", "image", "audio", "video"],
                },
                "context_length": 1048576,
            },
            {
                "id": "acme/unseen-tri-modal",
                "name": "Acme Tri-Modal",
                "architecture": {
                    "input_modalities": ["text", "image"],
                    "output_modalities": ["text", "image", "video"],
                },
            },
        ]
    }

    with patch("requests.get", return_value=mock_or_resp):
        sync_res = client.post(f"/api/admin/accounts/{acc_id}/sync-models", headers=admin_hdr)
    assert sync_res.status_code == 200
    sync_body = sync_res.get_json()
    assert sync_body["ok"] is True
    assert sync_body["preserved_custom_count"] == 1

    # Verify both official synced models AND preserved custom model exist after GET
    detail = client.get(f"/api/admin/accounts/{acc_id}", headers=admin_hdr).get_json()["account"]
    by_id = {m["id"]: m for m in detail["models_catalog"]}
    assert "my-custom-video-model" in by_id
    assert by_id["my-custom-video-model"]["is_custom"] is True
    assert "my-custom-video-model" in detail["enabled_models"]

    assert "acme/unseen-tri-modal" in by_id
    tri = by_id["acme/unseen-tri-modal"]
    assert tri["media_type"] == "multimodal"
    assert set(tri["output_modalities"]) == {"text", "image", "video"}
    assert "text2video" in tri["capabilities"]
    assert "text2image" in tri["capabilities"]
    assert "text_chat" in tri["capabilities"]

    # PUT account WITHOUT sending official_meta in payload must carry forward DB official_meta
    stripped_catalog = [
        {"id": m["id"], "name": m["name"], "is_custom": m["is_custom"], "capabilities": m["capabilities"]}
        for m in detail["models_catalog"]
    ]
    upd_res = client.put(
        f"/api/admin/accounts/{acc_id}",
        headers=admin_hdr,
        json={
            "name": "OpenRouter Prod v2",
            "enabled_models": ["google/gemini-omni-1.2-flash", "acme/unseen-tri-modal", "my-custom-video-model"],
            "models_catalog": stripped_catalog,
        },
    )
    assert upd_res.status_code == 200
    after_upd = client.get(f"/api/admin/accounts/{acc_id}", headers=admin_hdr).get_json()["account"]
    tri_after = next(m for m in after_upd["models_catalog"] if m["id"] == "acme/unseen-tri-modal")
    assert tri_after["media_type"] == "multimodal"
    assert set(tri_after["output_modalities"]) == {"text", "image", "video"}
    assert "text2video" in tri_after["capabilities"] and "text2image" in tri_after["capabilities"]

    # Scheme A invariant: official model capabilities cannot be overwritten via single-model PUT
    ro_res = client.put(
        f"/api/admin/accounts/{acc_id}/models/google/gemini-omni-1.2-flash",
        headers=admin_hdr,
        json={"name": "Omni Flash 别名", "capabilities": ["text2image"], "media_type": "image"},
    )
    assert ro_res.status_code == 200
    ro_model = ro_res.get_json()["model"]
    assert ro_model["name"] == "Omni Flash 别名"
    assert ro_model["media_type"] == "video"
    assert "text2image" not in ro_model["capabilities"]
    assert "text2video" in ro_model["capabilities"]


def test_v269_multimodal_adapter_mode_first_routing_and_openrouter_chat_image():
    """Verify mode-first routing on Google & OpenAI/OpenRouter adapters, plus OpenRouter chat-image extraction."""
    import provider_registry
    from adapters.base import GenerationRequest
    from adapters.google_adapter import GoogleProviderAdapter
    from adapters.openai_adapter import OpenAIProviderAdapter

    # 1. OpenRouter /chat/completions image generation for google/gemini-omni-1.2-flash
    or_variant = provider_registry.get_variant("openai_compatible")
    or_adapter = OpenAIProviderAdapter(
        or_variant,
        {"api_key": "sk-or-test", "custom_base_url": "https://openrouter.ai/api/v1"},
    )
    fake_png = _make_png_bytes(64, 64)
    fake_b64 = base64.b64encode(fake_png).decode("ascii")
    mock_post = MagicMock()
    mock_post.status_code = 200
    mock_post.json.return_value = {
        "choices": [
            {
                "message": {
                    "role": "assistant",
                    "content": "Here is your image.",
                    "images": [{"type": "image_url", "image_url": {"url": f"data:image/png;base64,{fake_b64}"}}],
                }
            }
        ],
        "usage": {"prompt_tokens": 12, "completion_tokens": 34, "total_tokens": 46},
    }

    omni_meta = {"protocol": "openai_multimodal", "media_type": "multimodal"}
    with patch("requests.post", return_value=mock_post) as patched_post:
        res_img = or_adapter.generate(
            GenerationRequest(mode="text2image", model_id="google/gemini-omni-1.2-flash", prompt="a neon cat", aspect_ratio="16:9"),
            omni_meta,
        )
        assert res_img.media_type == "image"
        assert res_img.content_bytes == fake_png
        called_url = patched_post.call_args[0][0]
        called_json = patched_post.call_args[1]["json"]
        assert called_url.endswith("/chat/completions")
        assert called_json["modalities"] == ["image", "text"]

    # 2. Google adapter mode-first routing: gemini-omni-1.2-flash -> Interactions API; generic multimodal -> chat/image/video
    g_variant = provider_registry.get_variant("google_gemini_api")
    g_adapter = GoogleProviderAdapter(g_variant, {"api_key": "g-test-key"})
    g_omni_meta = {"protocol": "gemini_interactions", "media_type": "video"}
    g_mm_meta = {"protocol": "gemini_multimodal", "media_type": "multimodal"}

    with patch.object(g_adapter, "_run_gemini_interactions", return_value="INTERACTIONS_OK") as m_inter, \
         patch.object(g_adapter, "_run_gemini_chat", return_value="CHAT_OK") as m_chat, \
         patch.object(g_adapter, "_run_gemini_image", return_value="IMG_OK") as m_img, \
         patch.object(g_adapter, "_run_veo", return_value="VID_OK") as m_vid:
        assert g_adapter.generate(GenerationRequest(mode="text2video", model_id="gemini-omni-1.2-flash", prompt="dog"), g_omni_meta) == "INTERACTIONS_OK"
        assert g_adapter.generate(GenerationRequest(mode="text_chat", model_id="gemini-3-pro", prompt="hi"), g_mm_meta) == "CHAT_OK"
        assert g_adapter.generate(GenerationRequest(mode="text2image", model_id="gemini-3-pro", prompt="cat"), g_mm_meta) == "IMG_OK"
        assert g_adapter.generate(GenerationRequest(mode="text2video", model_id="veo-3.1-generate-preview", prompt="dog"), g_mm_meta) == "VID_OK"
        assert m_inter.call_count == 1
        assert m_chat.call_count == 1
        assert m_img.call_count == 1
        assert m_vid.call_count == 1



def test_v270_all_provider_variants_endpoints_complete():
    """Verify every variant in providers.json defines all endpoints required by its adapter (e.g. tencent_hunyuan_compat)."""
    import provider_registry
    from adapters import create_adapter
    from adapters.openai_adapter import OpenAIProviderAdapter
    from adapters.google_adapter import GoogleProviderAdapter
    from adapters.aliyun_adapter import AliyunBailianAdapter

    cfg = provider_registry.load_providers_config()
    for p in cfg["providers"]:
        for raw_v in p.get("variants") or []:
            v = provider_registry.get_variant(raw_v["id"])
            creds = {"api_key": "test-key", "custom_base_url": v.get("base_url") or "https://example.com/v1", "location": "us-central1", "project_id": "demo-proj"}
            adapter = create_adapter(v, creds)
            if isinstance(adapter, OpenAIProviderAdapter):
                for ep in ("models_list", "image_generate", "image_edit", "video_generate", "video_poll", "video_content"):
                    url = provider_registry.resolve_endpoint(v, creds, ep, id="task-1", task_id="task-1", model="test-model", deployment="dep-1")
                    assert url, f"{v['id']} failed to resolve {ep}"
            elif isinstance(adapter, GoogleProviderAdapter):
                for ep in ("models_list", "image_generate_gemini", "image_generate_imagen", "video_generate", "video_poll", "interactions_create", "interactions_get"):
                    url = provider_registry.resolve_endpoint(v, creds, ep, id="inter-1", model="gemini-omni-1.2-flash", operation_name="operations/1", interaction_id="inter-1")
                    assert url, f"{v['id']} failed to resolve {ep}"
            elif isinstance(adapter, AliyunBailianAdapter):
                for ep in ("video_text2video", "video_img2video", "video_kf2v", "video_edit", "image_generate", "image_edit", "task_poll"):
                    url = provider_registry.resolve_endpoint(v, creds, ep, id="task-1", task_id="task-1")
                    assert url, f"{v['id']} failed to resolve {ep}"


def test_v270_google_interactions_api_and_veo_resolution(tmp_path):
    """Verify gemini-omni-1.2-flash uses /v1beta/interactions with resolution/duration/aspect_ratio."""
    from unittest.mock import MagicMock, patch
    import base64
    import provider_registry
    from adapters.base import GenerationRequest
    from adapters.google_adapter import GoogleProviderAdapter

    g_variant = provider_registry.get_variant("google_gemini_api")
    g_adapter = GoogleProviderAdapter(g_variant, {"api_key": "g-test-key"})

    fake_mp4 = b"\x00\x00\x00\x18ftypmp42"
    b64_mp4 = base64.b64encode(fake_mp4).decode("ascii")

    create_resp = MagicMock(status_code=200)
    create_resp.json.return_value = {"id": "inter-123", "status": "in_progress"}

    poll_resp = MagicMock(status_code=200)
    poll_resp.json.return_value = {
        "id": "inter-123",
        "status": "completed",
        "outputs": [{"type": "video", "mime_type": "video/mp4", "data": b64_mp4}],
    }

    with patch("adapters.google_adapter.requests.post", return_value=create_resp) as m_post, \
         patch("adapters.google_adapter.requests.get", return_value=poll_resp) as m_get:
        res = g_adapter.generate(
            GenerationRequest(
                mode="text2video",
                model_id="gemini-omni-1.2-flash",
                prompt="cyberpunk neon rain street",
                duration_sec=10,
                aspect_ratio="9:16",
                resolution="1080p",
            ),
            {"protocol": "gemini_interactions", "media_type": "video"},
            poll_interval=0,
        )
        assert res.media_type == "video"
        assert res.content_bytes == fake_mp4
        post_url = m_post.call_args[0][0]
        post_body = m_post.call_args[1]["json"]
        assert "/v1beta/interactions" in post_url
        assert post_body["model"] == "gemini-omni-1.2-flash"
        assert post_body["response_format"]["type"] == "video"
        assert post_body["response_format"]["duration"] == "10s"
        assert post_body["response_format"]["aspect_ratio"] == "9:16"
        assert post_body["response_format"]["resolution"] == "1080p"
        assert "/v1beta/interactions/inter-123" in m_get.call_args[0][0]


def test_v270_aliyun_first_last_frame_and_model_sync(tmp_path):
    """Verify Aliyun first_last_frame sends first_frame_url + last_frame_url + normalized data URI + resolution, and sync merges Wan video models."""
    from unittest.mock import MagicMock, patch
    from PIL import Image
    import provider_registry
    from adapters.base import GenerationRequest
    from adapters.aliyun_adapter import AliyunBailianAdapter

    img1 = tmp_path / "start.webp"
    img2 = tmp_path / "end.png"
    Image.new("RGB", (640, 360), (255, 0, 0)).save(img1, format="WEBP")
    Image.new("RGBA", (640, 360), (0, 255, 0, 128)).save(img2, format="PNG")

    variant = provider_registry.get_variant("aliyun_bailian_cn")
    adapter = AliyunBailianAdapter(variant, {"api_key": "sk-aliyun-test"})

    submit_resp = MagicMock(status_code=200)
    submit_resp.json.return_value = {"output": {"task_id": "ali-task-99"}}
    poll_resp = MagicMock(status_code=200)
    poll_resp.json.return_value = {"output": {"task_status": "SUCCEEDED", "video_url": "https://cdn.example.com/out.mp4"}}

    dl_resp = MagicMock(status_code=200, content=b"MP4DATA", headers={"Content-Type": "video/mp4"})
    with patch("adapters.aliyun_adapter.requests.post", return_value=submit_resp) as m_post, patch("adapters.aliyun_adapter.requests.get", side_effect=[poll_resp, dl_resp]):
        res = adapter.generate(
            GenerationRequest(
                mode="first_last_frame",
                model_id="wan2.2-kf2v-flash",
                prompt="smooth transition",
                reference_images=[str(img1)],
                last_frame_image=str(img2),
                resolution="720p",
                duration_sec=5,
            ),
            {"protocol": "dashscope_video", "media_type": "video"},
            poll_interval=0,
        )
        assert res.media_type == "video"
        assert res.content_bytes == b"MP4DATA"
        post_url = m_post.call_args[0][0]
        post_body = m_post.call_args[1]["json"]
        assert "image2video/video-synthesis" in post_url
        assert post_body["input"]["first_frame_url"].startswith(("data:image/png;base64,", "data:image/jpeg;base64,"))
        assert post_body["input"]["last_frame_url"].startswith(("data:image/png;base64,", "data:image/jpeg;base64,"))
        assert "img_url" not in post_body["input"]
        assert post_body["parameters"]["resolution"] == "720P"

    # Aliyun sync should merge official Wan video/image models even when /compatible-mode/v1/models only returns chat models
    fake_models_resp = MagicMock(status_code=200)
    fake_models_resp.json.return_value = {"data": [{"id": "qwen-plus"}, {"id": "qwen-max"}]}
    with patch("provider_registry.requests.get", return_value=fake_models_resp):
        live = provider_registry.fetch_live_models_from_api(variant, {"api_key": "sk-test"})
        assert live["ok"] is True
        ids = {m["id"] for m in live["models"]}
        assert "qwen-plus" in ids
        assert "wan3.0-video" in ids
        assert "wan2.2-kf2v-flash" in ids


def test_v270_gpt_image_ratios_and_edit_match_input(tmp_path):
    """Verify GPT Image exposes full aspect ratios and image_edit/video_edit match_input probes dimensions."""
    from PIL import Image
    import model_capabilities
    import provider_registry
    from adapters.base import probe_media_dimensions, match_closest_aspect_ratio

    oai_v = provider_registry.get_variant("openai_official")
    gpt_img = model_capabilities.resolve_model_capabilities(oai_v, "gpt-image-2.5")
    for r in ("1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"):
        assert r in gpt_img["aspect_ratios"], f"missing {r} on gpt-image-2.5"

    portrait = tmp_path / "portrait.png"
    Image.new("RGB", (720, 1280), (10, 20, 30)).save(portrait)
    w, h = probe_media_dimensions(str(portrait))
    assert (w, h) == (720, 1280)
    assert match_closest_aspect_ratio(w, h, ["16:9", "9:16", "1:1"]) == "9:16"


def test_v270_text2image_reference_image_reverse_prompt(tmp_path):
    """Verify text2image with reference image calls reverse_engineer_image_prompt with VLM."""
    from unittest.mock import MagicMock, patch
    from PIL import Image
    from services import context_router

    ref_img = tmp_path / "ref.png"
    Image.new("RGB", (300, 300), (100, 150, 200)).save(ref_img)

    detailed_prompt = "一位身穿米白色亚麻风衣的年轻女性站在柔和晨光洒落的法式街角咖啡馆前，采用85mm人像定焦镜头浅景深构图，暖金色侧逆光勾勒发丝轮廓与柔和面部明暗过渡，背景虚化呈现复古木质门廊与绿植盆栽，胶片摄影质感细腻自然。" * 2
    assert 200 <= len(detailed_prompt) <= 1000

    fake_res = MagicMock(
        text_content=detailed_prompt,
        endpoint_url="https://api.openai.com/v1/chat/completions",
        http_status=200,
        ttft_ms=100,
        prompt_tokens=10,
        completion_tokens=200,
        total_tokens=210,
    )
    fake_account = {"id": "acc1", "name": "OpenAI", "variant_id": "openai_official", "credentials": {"api_key": "sk-test"}}
    fake_variant = {"id": "openai_official", "vendor": "openai"}
    fake_meta = {"id": "gpt-4o", "estimated_cost_usd": 0.01}

    with patch.object(context_router, "get_priority_vision_text_model", return_value=(fake_account, fake_variant, fake_meta)), \
         patch.object(context_router, "create_adapter") as m_create, \
         patch.object(context_router.telemetry, "record_api_log"):
        m_adapter = m_create.return_value
        m_adapter.generate.return_value = fake_res
        out = context_router.reverse_engineer_image_prompt(
            image_paths=[str(ref_img)],
            user_prompt="换成雨夜霓虹背景",
            session_id="sess-1",
        )
        assert len(out) >= 200
        req_passed = m_adapter.generate.call_args[0][0]
        assert req_passed.mode == "text_chat"
        assert req_passed.reference_images == [str(ref_img)]


def test_v270_sha1_deduplication_and_server_logs_routes(client):
    """Verify SHA-1 deduplication preserves original created_at and /server-log, /slogs, /server_log serve SPA + structured/raw logs."""
    admin_hdr = _login(client)
    raw_png = _make_png_bytes(88, 88)

    r1 = client.post(
        "/api/media/upload",
        headers=admin_hdr,
        data={"file": (io.BytesIO(raw_png), "first_upload.png")},
        content_type="multipart/form-data",
    )
    assert r1.status_code == 201
    m1 = r1.get_json()["media"]
    assert not m1.get("deduplicated")

    time.sleep(0.05)
    r2 = client.post(
        "/api/media/upload",
        headers=admin_hdr,
        data={"file": (io.BytesIO(raw_png), "renamed_duplicate.png")},
        content_type="multipart/form-data",
    )
    assert r2.status_code == 201
    m2 = r2.get_json()["media"]
    assert m2["deduplicated"] is True
    assert m2["id"] == m1["id"]
    assert m2["created_at"] == m1["created_at"]

    # Standalone server-log SPA routes
    for path in ("/server-log", "/slogs", "/server_log"):
        resp = client.get(path)
        assert resp.status_code == 200
        assert b"<!DOCTYPE html>" in resp.data or b"<html" in resp.data

    # Structured + raw log payload redaction
    from services import telemetry
    telemetry.record_api_log(
        client_ip="10.0.0.8",
        user_id="u1",
        username="admin",
        mode="text2video",
        provider="google",
        variant_id="google_gemini_api",
        account_name="Google Main",
        model_id="gemini-omni-1.2-flash",
        endpoint_url="https://generativelanguage.googleapis.com/v1beta/interactions",
        request_summary="neon street",
        response_summary="completed",
        http_status=200,
        status="success",
        latency_ms=1234,
        request_payload={"prompt": "neon street", "resolution": "1080p", "api_key": "SUPER-SECRET"},
        response_payload={"status": "completed", "video_id": "v1"},
    )
    logs_res = client.get("/api/admin/logs?page=1&page_size=10", headers=admin_hdr)
    assert logs_res.status_code == 200
    items = logs_res.get_json()["items"]
    assert items
    top = items[0]
    assert top["request_payload"]["resolution"] == "1080p"
    assert top["request_payload"]["api_key"] == "***REDACTED***"
    assert "SUPER-SECRET" not in top["request_raw"]
    assert top["response_payload"]["status"] == "completed"
    assert '"video_id": "v1"' in top["response_raw"]


def test_aliyun_maas_three_url_forms_and_billing_plans():
    """Verify Aliyun MaaS accepts bare host, /compatible-mode/v1, and /api/v1 interchangeably, and all variants carry billing metadata."""
    import provider_registry
    import model_capabilities
    v_maas = provider_registry.get_variant("aliyun_bailian_maas")
    assert v_maas is not None
    expected = "https://llm-84j9vaij4m7i7yxk.cn-beijing.maas.aliyuncs.com/api/v1"
    for raw in (
        "llm-84j9vaij4m7i7yxk.cn-beijing.maas.aliyuncs.com",
        "https://llm-84j9vaij4m7i7yxk.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
        "https://llm-84j9vaij4m7i7yxk.cn-beijing.maas.aliyuncs.com/api/v1",
    ):
        resolved = provider_registry.resolve_base_url(v_maas, {"maas_host": raw, "api_key": "sk-test"})
        assert resolved == expected, f"Failed for {raw}: got {resolved}"

    # Verify all variants have billing_mode & billing_label
    cfg = provider_registry.load_providers_config(force_reload=True)
    for p in cfg["providers"]:
        for v in p["variants"]:
            assert v.get("billing_mode") in ("pay_as_you_go", "maas_dedicated", "subscription", "relay"), v["id"]
            assert v.get("billing_label"), v["id"]

    # Verify newly observed live models classify accurately
    for mid, exp_type in [
        ("qwen-image-3.0-pro", "image"),
        ("wan2.7-image-pro", "image"),
        ("z-image-turbo", "image"),
        ("MiniMax-M4", "text"),
        ("MiniMax-M4-Highspeed", "text"),
        ("qwen4-max", "text"),
        ("deepseek-v4.1-flash-1214", "text"),
        ("glm-5.4", "text"),
        ("kimi-k3.1-pro", "text"),
    ]:
        meta = model_capabilities.resolve_model_capabilities(v_maas, mid)
        assert meta["media_type"] == exp_type, f"{mid}: expected {exp_type}, got {meta['media_type']}"


def test_dec2026_models_and_world3d_exclusion():
    import model_capabilities as mc
    import provider_registry

    tc_var = provider_registry.get_variant("tencent_tokenhub")
    assert tc_var is not None
    assert tc_var["base_url"] == "https://tokenhub.tencentmaas.com/v1"

    # 3D and world models must be excluded from image/video pickers
    for wm in ("hy-3d-v3.1", "hy-world2", "tripo-3d-v3.1", "genie-4"):
        p = mc.resolve_model_capabilities(tc_var, wm)
        assert p["capabilities"] == [], f"{wm} should have empty capabilities"
        assert p["recommended_media"] is False

    # Tencent TokenHub native models
    p_hy_txt = mc.resolve_model_capabilities(tc_var, "hy4-flash")
    assert p_hy_txt["media_type"] == "text" and "text_chat" in p_hy_txt["capabilities"]

    p_hy_img = mc.resolve_model_capabilities(tc_var, "hy-image-v3.5")
    assert p_hy_img["media_type"] == "image"
    assert p_hy_img["protocol"] == "tencent_hy_image"
    assert {"text2image", "ref2image", "image_edit"}.issubset(set(p_hy_img["capabilities"]))

    p_hy_vid = mc.resolve_model_capabilities(tc_var, "hy-video-v1.5")
    assert p_hy_vid["media_type"] == "video"
    assert p_hy_vid["protocol"] == "tencent_hy_video"
    assert p_hy_vid["capabilities"] == ["text2video", "img2video"]
    assert p_hy_vid["durations"] == [5] and p_hy_vid["resolutions"] == ["720p"]

    # MiniMax H3 Image & V2 Video
    mm_var = provider_registry.get_variant("minimax_intl")
    p_mm_img = mc.resolve_model_capabilities(mm_var, "MiniMax-H3-Image-Highspeed")
    assert p_mm_img["media_type"] == "image" and p_mm_img["protocol"] == "minimax_h3_image"
    assert {"text2image", "ref2image", "image_edit"}.issubset(set(p_mm_img["capabilities"]))

    p_mm_vid = mc.resolve_model_capabilities(mm_var, "MiniMax-H3-Lite")
    assert p_mm_vid["media_type"] == "video" and p_mm_vid["protocol"] == "minimax_h3_video"
    assert {"text2video", "img2video", "first_last_frame", "ref2video"}.issubset(set(p_mm_vid["capabilities"]))

    # Aliyun Qwen-Image 3.0 unified edit support
    ali_var = provider_registry.get_variant("aliyun_bailian_maas")
    p_qi = mc.resolve_model_capabilities(ali_var, "qwen-image-3.0")
    assert {"text2image", "ref2image", "image_edit"}.issubset(set(p_qi["capabilities"]))


def test_adapters_routing_tencent_minimax_aliyun():
    import provider_registry
    from adapters import create_adapter
    from adapters.multivendor_adapter import TencentTokenHubAdapter, MiniMaxHailuoAdapter
    from adapters.aliyun_adapter import AliyunBailianAdapter

    assert isinstance(create_adapter(provider_registry.get_variant("tencent_tokenhub"), {"api_key": "k"}), TencentTokenHubAdapter)
    assert isinstance(create_adapter(provider_registry.get_variant("minimax_intl"), {"api_key": "k"}), MiniMaxHailuoAdapter)
    assert isinstance(create_adapter(provider_registry.get_variant("aliyun_bailian_maas"), {"api_key": "k"}), AliyunBailianAdapter)
