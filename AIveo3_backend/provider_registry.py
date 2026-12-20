"""Provider registry loader & dynamic endpoint/model resolver."""

import json
import os
from typing import Any, Dict, List, Optional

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


def filter_models_for_accounts(
    accounts: List[Dict[str, Any]],
    capability: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Return available models from enabled accounts filtered strictly by capability."""
    results: List[Dict[str, Any]] = []
    for acc in accounts:
        if not acc.get("is_enabled"):
            continue
        variant = get_variant(acc["variant_id"])
        if not variant:
            continue
        enabled_models = acc.get("enabled_models") or []
        enabled_set = set(enabled_models) if enabled_models else None

        for model in variant.get("models", []):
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
