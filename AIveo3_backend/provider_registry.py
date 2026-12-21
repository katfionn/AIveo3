"""Provider registry loader & dynamic endpoint/model resolver."""

import json
import os
import time
from typing import Any, Dict, List, Optional

import requests

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROVIDERS_CONFIG_PATH = os.getenv(
    "PROVIDERS_CONFIG_PATH",
    os.path.join(BASE_DIR, "providers.json"),
)

_CACHE: Dict[str, Any] = {"mtime": None, "data": None}


def load_providers_config() -> Dict[str, Any]:
    """Load providers.json with automatic mtime-based hot reload."""
    mtime = os.path.getmtime(PROVIDERS_CONFIG_PATH)
    if _CACHE["data"] is not None and _CACHE["mtime"] == mtime:
        return _CACHE["data"]
    with open(PROVIDERS_CONFIG_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    _CACHE["mtime"] = mtime
    _CACHE["data"] = data
    return data


def list_capabilities() -> List[Dict[str, Any]]:
    return load_providers_config().get("capabilities", [])


def list_providers() -> List[Dict[str, Any]]:
    return load_providers_config().get("providers", [])


def get_variant(variant_id: str) -> Optional[Dict[str, Any]]:
    for provider in list_providers():
        for variant in provider.get("variants", []):
            if variant["id"] == variant_id:
                merged = dict(variant)
                merged["provider_id"] = provider["id"]
                merged["provider_name"] = provider["name"]
                merged["vendor"] = provider["vendor"]
                return merged
    return None


def get_model_meta(variant_id: str, model_id: str) -> Optional[Dict[str, Any]]:
    variant = get_variant(variant_id)
    if not variant:
        return None
    for m in variant.get("models", []):
        if m["id"] == model_id:
            return dict(m)
    return None


def resolve_base_url(variant: Dict[str, Any], credentials: Dict[str, Any]) -> str:
    """Resolve effective base URL from variant template and account credentials."""
    custom = (credentials.get("custom_base_url") or "").strip().rstrip("/")
    if custom:
        return custom
    template = variant.get("base_url", "")
    # Fill template variables safely
    safe_vars = {k: str(v).strip() for k, v in credentials.items() if v is not None}
    for field in variant.get("config_fields", []):
        if field["key"] not in safe_vars and "default" in field:
            safe_vars[field["key"]] = str(field["default"])
    try:
        return template.format(**safe_vars).rstrip("/")
    except KeyError:
        return template.rstrip("/")


def resolve_endpoint(
    variant: Dict[str, Any],
    credentials: Dict[str, Any],
    endpoint_key: str,
    **path_params: Any,
) -> str:
    """Resolve full URL for a named endpoint in providers.json."""
    base_url = resolve_base_url(variant, credentials)
    endpoints = variant.get("endpoints", {})
    rel = endpoints.get(endpoint_key, "")
    if not rel:
        raise ValueError(f"Endpoint '{endpoint_key}' not defined for variant '{variant['id']}'")
    fmt_vars = {k: str(v) for k, v in credentials.items() if v is not None}
    for field in variant.get("config_fields", []):
        if field["key"] not in fmt_vars and "default" in field:
            fmt_vars[field["key"]] = str(field["default"])
    fmt_vars.update({k: str(v) for k, v in path_params.items() if v is not None})
    formatted_rel = rel.format(**fmt_vars)
    if formatted_rel.startswith("http://") or formatted_rel.startswith("https://"):
        return formatted_rel
    if not formatted_rel.startswith("/"):
        formatted_rel = "/" + formatted_rel
    return base_url + formatted_rel




def infer_model_meta(variant: Dict[str, Any], model_id: str, display_name: str = "") -> Dict[str, Any]:
    """Dynamically infer media capabilities & protocol for any model returned by an upstream API."""
    # If providers.json has known metadata hints for this exact model ID, use as baseline
    for known in variant.get("models", []):
        if known["id"] == model_id:
            out = dict(known)
            if display_name:
                out["name"] = display_name
            out["recommended_media"] = True
            return out

    mid = model_id.lower()
    vendor = (variant.get("vendor") or "").lower()
    vid = (variant.get("id") or "").lower()

    is_video = any(k in mid for k in ("veo", "sora", "t2v", "i2v", "kf2v", "video", "wan2.", "wan-2", "kling", "runway", "luma", "minimax", "cogvideo"))
    is_image = any(k in mid for k in ("imagen", "gpt-image", "dall-e", "dalle", "t2i", "imageedit", "image-edit", "wanx", "flux", "qwen-image", "sdxl", "stable-diffusion", "image"))
    if is_video and "image" in mid and "i2v" not in mid and "kf2v" not in mid:
        is_video = False

    if is_video:
        media_type = "video"
        caps = ["text2video", "img2video", "video_edit", "tvc"]
        aspect_ratios = ["16:9", "9:16", "1:1"]
        durations = [4, 5, 6, 8]
        if vendor == "google":
            protocol = "vertex_predict_long_running" if "vertex" in vid else "gemini_predict_long_running"
        elif vendor == "openai":
            protocol = "openai_videos"
        else:
            protocol = "dashscope_video_async"
        recommended_media = True
    elif is_image:
        media_type = "image"
        caps = ["text2image", "image_edit", "ecommerce"]
        aspect_ratios = ["1:1", "3:4", "4:3", "16:9", "9:16"]
        durations = []
        if vendor == "google":
            protocol = "gemini_generate_content_image" if "gemini" in mid else ("vertex_imagen" if "vertex" in vid else "gemini_imagen")
        elif vendor == "openai":
            protocol = "openai_images"
        else:
            protocol = "dashscope_image_async"
        recommended_media = True
    else:
        # Non-obvious custom/gateway model: default to image/video selectable so admin can enable if needed
        media_type = "image"
        caps = ["text2image", "image_edit", "ecommerce"]
        aspect_ratios = ["1:1", "16:9", "9:16"]
        durations = []
        protocol = "openai_images" if vendor == "openai" else ("gemini_imagen" if vendor == "google" else "dashscope_image_async")
        recommended_media = False

    return {
        "id": model_id,
        "name": display_name or model_id,
        "media_type": media_type,
        "protocol": protocol,
        "capabilities": caps,
        "aspect_ratios": aspect_ratios,
        "durations": durations,
        "estimated_cost_usd": 0.0,
        "recommended_media": recommended_media,
    }


def fetch_live_models_from_api(variant: Dict[str, Any], credentials: Dict[str, Any], timeout: int = 20) -> Dict[str, Any]:
    """Fetch available models in real time from the upstream provider API (never hardcoded)."""
    t0 = time.time()
    vendor = (variant.get("vendor") or "").lower()
    vid = (variant.get("id") or "").lower()
    base_url = resolve_base_url(variant, credentials)
    api_key = (credentials.get("api_key") or "").strip()
    headers: Dict[str, str] = {"Accept": "application/json"}
    params: Dict[str, Any] = {}

    if vendor == "google" and "vertex" in vid:
        token = (credentials.get("access_token") or api_key).strip()
        if not token:
            return {"ok": False, "models": [], "message": "缺少 Vertex AI Access Token，无法实时拉取模型"}
        headers["Authorization"] = f"Bearer {token}"
        url = f"{base_url}/publishers/google/models"
    elif vendor == "google":
        if not api_key:
            return {"ok": False, "models": [], "message": "缺少 Google API Key，无法实时拉取模型"}
        headers["x-goog-api-key"] = api_key
        params["pageSize"] = 200
        url = f"{base_url}/models"
    elif vendor == "openai" and "azure" in vid:
        if not api_key:
            return {"ok": False, "models": [], "message": "缺少 Azure API Key，无法实时拉取模型"}
        headers["api-key"] = api_key
        api_ver = (credentials.get("api_version") or "2025-04-01-preview").strip()
        params["api-version"] = api_ver
        url = f"{base_url}/openai/models"
    elif vendor == "aliyun":
        if not api_key:
            return {"ok": False, "models": [], "message": "缺少阿里云百炼 API Key，无法实时拉取模型"}
        headers["Authorization"] = f"Bearer {api_key}"
        if "compatible-mode" in base_url:
            url = f"{base_url}/models"
        elif "dashscope-intl.aliyuncs.com" in base_url:
            url = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models"
        else:
            url = "https://dashscope.aliyuncs.com/compatible-mode/v1/models"
    else:
        if not api_key:
            return {"ok": False, "models": [], "message": "缺少 API Key，无法实时拉取模型"}
        headers["Authorization"] = f"Bearer {api_key}"
        org_id = (credentials.get("organization") or "").strip()
        if org_id:
            headers["OpenAI-Organization"] = org_id
        url = f"{base_url}/models"

    try:
        resp = requests.get(url, headers=headers, params=params, timeout=timeout)
        latency_ms = int((time.time() - t0) * 1000)
        if resp.status_code >= 400:
            snippet = (resp.text or "")[:240].strip()
            return {
                "ok": False,
                "models": [],
                "endpoint_url": url,
                "latency_ms": latency_ms,
                "message": f"实时拉取模型失败 (HTTP {resp.status_code}): {snippet or resp.reason}",
            }
        payload = resp.json() if resp.content else {}
    except Exception as exc:
        latency_ms = int((time.time() - t0) * 1000)
        return {
            "ok": False,
            "models": [],
            "endpoint_url": url,
            "latency_ms": latency_ms,
            "message": f"连接上游接口拉取模型失败: {exc}",
        }

    raw_items: List[Dict[str, Any]] = []
    if isinstance(payload, dict):
        if isinstance(payload.get("data"), list):
            raw_items = payload["data"]
        elif isinstance(payload.get("models"), list):
            raw_items = payload["models"]
    elif isinstance(payload, list):
        raw_items = payload

    seen = set()
    models: List[Dict[str, Any]] = []
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        raw_id = str(item.get("id") or item.get("name") or "").strip()
        if not raw_id:
            continue
        if raw_id.startswith("models/"):
            raw_id = raw_id[len("models/"):]
        if raw_id in seen:
            continue
        seen.add(raw_id)
        disp = str(item.get("displayName") or item.get("display_name") or raw_id).strip()
        models.append(infer_model_meta(variant, raw_id, disp))

    # Sort recommended video/image models first, then alphabetically
    models.sort(key=lambda m: (0 if m.get("recommended_media") else 1, m["id"]))

    return {
        "ok": True,
        "models": models,
        "total_fetched": len(models),
        "endpoint_url": url,
        "latency_ms": latency_ms,
        "message": f"已实时获取 {len(models)} 个可用模型",
    }


def get_account_models_catalog(account: Dict[str, Any], variant: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Return persisted live-fetched models for an account (falling back to variant models only for legacy rows)."""
    saved = account.get("models_catalog") or []
    if saved:
        return [dict(m) for m in saved if isinstance(m, dict) and m.get("id")]
    # Legacy accounts created before live-fetch: infer from enabled_models or variant defaults
    enabled = account.get("enabled_models") or []
    if enabled:
        return [infer_model_meta(variant, mid) for mid in enabled]
    return [dict(m) for m in variant.get("models", [])]


def get_model_meta_for_account(account: Dict[str, Any], model_id: str) -> Optional[Dict[str, Any]]:
    variant = get_variant(account["variant_id"])
    if not variant:
        return None
    for m in get_account_models_catalog(account, variant):
        if m["id"] == model_id:
            return dict(m)
    if model_id in (account.get("enabled_models") or []):
        return infer_model_meta(variant, model_id)
    return None


def filter_models_for_accounts(
    accounts: List[Dict[str, Any]],
    capability: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Return admin-configured models from DB filtered strictly by capability (no live API calls from frontend)."""
    results: List[Dict[str, Any]] = []
    for acc in accounts:
        if not acc.get("is_enabled"):
            continue
        variant = get_variant(acc["variant_id"])
        if not variant:
            continue
        enabled_models = acc.get("enabled_models") or []
        enabled_set = set(enabled_models) if enabled_models else None

        for model in get_account_models_catalog(acc, variant):
            if enabled_set is not None and model["id"] not in enabled_set:
                continue
            caps = model.get("capabilities", [])
            if capability and capability not in caps:
                continue
            results.append(
                {
                    "account_id": acc["id"],
                    "account_name": acc["name"],
                    "provider": variant["vendor"],
                    "provider_name": variant["provider_name"],
                    "variant_id": variant["id"],
                    "variant_name": variant["name"],
                    "model_id": model["id"],
                    "model_name": model["name"],
                    "media_type": model["media_type"],
                    "protocol": model.get("protocol"),
                    "capabilities": caps,
                    "aspect_ratios": model.get("aspect_ratios", ["16:9", "9:16", "1:1"]),
                    "durations": model.get("durations", [5]),
                    "estimated_cost_usd": model.get("estimated_cost_usd", 0.0),
                }
            )
    return results
