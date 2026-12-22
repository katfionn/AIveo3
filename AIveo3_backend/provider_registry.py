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




VIDEO_CAPABILITIES = {"text2video", "img2video", "video_edit", "tvc"}
IMAGE_CAPABILITIES = {"text2image", "image_edit", "ecommerce"}


def infer_mask_edit_support(
    variant: Dict[str, Any],
    model_id: str,
    media_type: str,
    capabilities: Optional[List[str]] = None,
    protocol: str = "",
) -> bool:
    """Detect whether a model natively supports brush/mask inpainting edits."""
    caps = list(capabilities or [])
    if media_type != "image" or "image_edit" not in caps:
        return False
    mid = (model_id or "").lower()
    proto = (protocol or "").lower()
    # Explicitly non-mask text-to-image-only models
    if any(k in mid for k in ("dall-e-3", "dalle-3", "imagen-3.0-generate", "imagen-4.0-generate", "imagen-4.0-fast", "imagen-4.0-ultra")):
        return False
    # Known mask/inpainting capable models
    if any(k in mid for k in (
        "gpt-image", "dall-e-2", "dalle-2", "inpaint", "imageedit", "image-edit",
        "x-painting", "capability", "edit", "flux-fill", "kontext",
        "gemini-2.0-flash", "gemini-2.5-flash-image", "gemini-3-pro-image", "nano-banana",
    )):
        return True
    # Protocol-level support
    if proto in ("openai_images", "gemini_image", "gemini_generate_content_image", "dashscope_image_edit"):
        return True
    return False


def infer_model_meta(variant: Dict[str, Any], model_id: str, display_name: str = "") -> Dict[str, Any]:
    """Dynamically infer media capabilities & protocol for any model returned by an upstream API."""
    # If providers.json has known metadata hints for this exact model ID, use as baseline
    for known in variant.get("models", []):
        if known["id"] == model_id:
            out = dict(known)
            if display_name:
                out["name"] = display_name
            out["recommended_media"] = True
            detected_mask = infer_mask_edit_support(
                variant,
                model_id,
                out.get("media_type", "image"),
                out.get("capabilities", []),
                out.get("protocol", ""),
            )
            out["detected_mask_edit"] = detected_mask
            out.setdefault("supports_mask_edit", detected_mask)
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
            protocol = "veo_predict"
        elif vendor == "openai":
            protocol = "openai_videos"
        else:
            protocol = "dashscope_video"
        recommended_media = True
    elif is_image:
        media_type = "image"
        caps = ["text2image", "image_edit", "ecommerce"]
        aspect_ratios = ["1:1", "3:4", "4:3", "16:9", "9:16"]
        durations = []
        if vendor == "google":
            protocol = "gemini_image" if "gemini" in mid else "imagen_predict"
        elif vendor == "openai":
            protocol = "openai_images"
        else:
            protocol = "dashscope_image_edit" if ("edit" in mid or "painting" in mid) else "dashscope_image"
        recommended_media = True
    else:
        # Non-obvious custom/gateway model: default to image selectable so admin can enable if needed
        media_type = "image"
        caps = ["text2image", "image_edit", "ecommerce"]
        aspect_ratios = ["1:1", "16:9", "9:16"]
        durations = []
        protocol = "openai_images" if vendor == "openai" else ("imagen_predict" if vendor == "google" else "dashscope_image")
        recommended_media = False

    detected_mask = infer_mask_edit_support(variant, model_id, media_type, caps, protocol)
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
        "detected_mask_edit": detected_mask,
        "supports_mask_edit": detected_mask,
    }


def normalize_model_meta(variant: Dict[str, Any], raw_model: Dict[str, Any]) -> Dict[str, Any]:
    """Ensure every persisted or submitted model entry has complete, crash-safe metadata."""
    model_id = str(raw_model.get("id") or "").strip()
    display_name = str(raw_model.get("name") or "").strip()
    base = infer_model_meta(variant, model_id, display_name)

    merged = dict(base)
    for k, v in raw_model.items():
        if v is not None:
            merged[k] = v

    # Normalize capabilities (fix legacy typo "image2video" -> "img2video")
    raw_caps = merged.get("capabilities")
    if isinstance(raw_caps, list):
        clean_caps: List[str] = []
        for c in raw_caps:
            cs = str(c or "").strip()
            if cs == "image2video":
                cs = "img2video"
            if cs and cs not in clean_caps:
                clean_caps.append(cs)
        merged["capabilities"] = clean_caps
    else:
        merged["capabilities"] = list(base.get("capabilities", []))

    # Guarantee media_type even if omitted by older UI saves
    media_type = str(raw_model.get("media_type") or "").strip().lower()
    if media_type not in ("video", "image"):
        caps_set = set(merged["capabilities"])
        has_vid = bool(caps_set & VIDEO_CAPABILITIES)
        has_img = bool(caps_set & IMAGE_CAPABILITIES)
        if has_vid and not has_img:
            media_type = "video"
        elif has_img and not has_vid:
            media_type = "image"
        else:
            media_type = base.get("media_type", "image")
    merged["media_type"] = media_type

    if not merged.get("name"):
        merged["name"] = model_id
    if not merged.get("protocol"):
        merged["protocol"] = base.get("protocol")
    if not isinstance(merged.get("aspect_ratios"), list) or not merged.get("aspect_ratios"):
        merged["aspect_ratios"] = list(base.get("aspect_ratios", ["16:9", "9:16", "1:1"]))
    if not isinstance(merged.get("durations"), list):
        merged["durations"] = list(base.get("durations", [5] if media_type == "video" else []))
    try:
        merged["estimated_cost_usd"] = float(merged.get("estimated_cost_usd") or 0.0)
    except (TypeError, ValueError):
        merged["estimated_cost_usd"] = 0.0

    detected_mask = infer_mask_edit_support(
        variant,
        model_id,
        media_type,
        merged["capabilities"],
        str(merged.get("protocol") or ""),
    )
    merged["detected_mask_edit"] = detected_mask
    if "supports_mask_edit" in raw_model and raw_model["supports_mask_edit"] is not None:
        merged["supports_mask_edit"] = bool(raw_model["supports_mask_edit"])
    else:
        merged["supports_mask_edit"] = detected_mask
    return merged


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
    """Return persisted live-fetched models for an account, always normalized so required keys exist."""
    saved = account.get("models_catalog") or []
    if saved:
        return [
            normalize_model_meta(variant, m)
            for m in saved
            if isinstance(m, dict) and str(m.get("id") or "").strip()
        ]
    # Legacy accounts created before live-fetch: infer from enabled_models or variant defaults
    enabled = account.get("enabled_models") or []
    if enabled:
        return [infer_model_meta(variant, mid) for mid in enabled]
    return [normalize_model_meta(variant, m) for m in variant.get("models", [])]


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
                    "model_name": model.get("name") or model["id"],
                    "media_type": model.get("media_type") or "image",
                    "protocol": model.get("protocol"),
                    "capabilities": caps,
                    "supports_mask_edit": bool(model.get("supports_mask_edit", False)),
                    "detected_mask_edit": bool(model.get("detected_mask_edit", False)),
                    "aspect_ratios": model.get("aspect_ratios", ["16:9", "9:16", "1:1"]),
                    "durations": model.get("durations", [5]),
                    "estimated_cost_usd": model.get("estimated_cost_usd", 0.0),
                }
            )
    return results
