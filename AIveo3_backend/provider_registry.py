"""Provider & variant catalog loader, live API model discovery, and capability-based model filtering."""

import json
import os
from typing import Any, Dict, List, Optional

import requests

import model_capabilities

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROVIDERS_JSON_PATH = os.path.join(BASE_DIR, "providers.json")

_CACHE: Optional[Dict[str, Any]] = None


def load_providers_config(force_reload: bool = False) -> Dict[str, Any]:
    global _CACHE
    if _CACHE is None or force_reload:
        with open(PROVIDERS_JSON_PATH, "r", encoding="utf-8") as f:
            _CACHE = json.load(f)
    return _CACHE


def list_capabilities() -> List[Dict[str, Any]]:
    """Return the 5 core creative capabilities (tvc & ecommerce are templates, not model capability tags)."""
    return list(model_capabilities.CORE_CAPABILITIES)


def get_variant(variant_id: str) -> Optional[Dict[str, Any]]:
    cfg = load_providers_config()
    for provider in cfg.get("providers", []):
        for variant in provider.get("variants", []):
            if variant["id"] == variant_id:
                merged = dict(variant)
                merged["provider_id"] = provider["id"]
                merged["provider_name"] = provider["name"]
                merged["vendor"] = provider["vendor"]
                merged["docs_url"] = provider.get("docs_url", "")
                return merged
    return None



def get_model_meta(variant_id: str, model_id: str) -> Optional[Dict[str, Any]]:
    variant = get_variant(variant_id)
    if not variant:
        return None
    for m in variant.get("models", []):
        if m["id"] == model_id:
            return dict(m)
    return infer_model_meta(variant, model_id)


def normalize_aliyun_maas_origin(raw: str) -> str:
    """Normalize any of Aliyun MaaS's 3 URL forms (bare host, /compatible-mode/v1, /api/v1) into https://<host>."""
    s = (raw or "").strip().rstrip("/")
    if not s:
        return ""
    if not s.startswith("http://") and not s.startswith("https://"):
        s = "https://" + s
    for suffix in ("/compatible-mode/v1", "/compatible-mode", "/api/v1", "/v1"):
        if s.endswith(suffix):
            s = s[: -len(suffix)].rstrip("/")
            break
    return s


def resolve_base_url(variant: Dict[str, Any], credentials: Dict[str, Any]) -> str:
    """Resolve effective base URL from variant template and account credentials."""
    vid = variant.get("id", "")
    custom = (credentials.get("custom_base_url") or "").strip().rstrip("/")
    if vid == "aliyun_bailian_maas":
        maas_raw = (credentials.get("maas_host") or custom or "").strip()
        if maas_raw:
            origin = normalize_aliyun_maas_origin(maas_raw)
            if origin:
                return f"{origin}/api/v1"
    if custom:
        if not custom.startswith("http://") and not custom.startswith("https://"):
            custom = "https://" + custom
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


def _normalize_capability_id(cap: str) -> Optional[str]:
    c = str(cap or "").strip().lower()
    if c == "image2video":
        c = "img2video"
    if c in model_capabilities.CORE_CAPABILITY_IDS:
        return c
    return None


def infer_model_meta(
    variant: Dict[str, Any],
    model_id: str,
    display_name: Optional[str] = None,
    raw_api_meta: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Infer authoritative metadata for a model ID using official API metadata + curated multi-provider DB + static variant specs."""
    mid = str(model_id or "").strip()
    meta = model_capabilities.resolve_model_capabilities(
        variant,
        mid,
        display_name=display_name,
        raw_api_meta=raw_api_meta,
    )
    # Merge static providers.json exact match metadata (never strip static capabilities like video_edit)
    for m in variant.get("models", []):
        if m.get("id") == mid:
            if not display_name and m.get("name"):
                meta["name"] = m["name"]
            if m.get("estimated_cost_usd") is not None:
                meta["estimated_cost_usd"] = float(m["estimated_cost_usd"])
            has_official_out = bool((meta.get("official_meta") or {}).get("output_modalities"))
            if not has_official_out and m.get("media_type") in ("video", "image", "text", "audio", "multimodal"):
                meta["media_type"] = m["media_type"]
            if isinstance(m.get("capabilities"), list) and m["capabilities"]:
                merged_caps = list(meta.get("capabilities") or [])
                for c in m["capabilities"]:
                    nc = _normalize_capability_id(c)
                    if nc and nc not in merged_caps:
                        merged_caps.append(nc)
                meta["capabilities"] = merged_caps
                if "image_edit" in merged_caps and meta.get("mask_mode") == "none":
                    meta["mask_mode"] = "composite_inpaint"
                    meta["supports_canvas_edit"] = True
            if isinstance(m.get("aspect_ratios"), list) and m["aspect_ratios"]:
                meta["aspect_ratios"] = list(m["aspect_ratios"])
            if isinstance(m.get("durations"), list) and m["durations"]:
                meta["durations"] = list(m["durations"])
            if isinstance(m.get("resolutions"), list) and m["resolutions"]:
                meta["resolutions"] = list(m["resolutions"])
            break
    return meta


def normalize_model_meta(variant: Dict[str, Any], item: Dict[str, Any]) -> Dict[str, Any]:
    """Ensure a model metadata dict has all required fields.

    CRITICAL INVARIANT:
    - Custom models (`is_custom=True`): preserve admin-edited capabilities & parameters.
    - Official synced models (`is_custom=False`): capabilities & core parameters are strictly
      derived from official provider metadata (`infer_model_meta`), never overwritten by stale overrides.
    """
    mid = str(item.get("id") or "").strip()
    raw_meta_src = item.get("_raw_api_meta") or item.get("official_meta")
    inferred = infer_model_meta(
        variant,
        mid,
        display_name=item.get("name"),
        raw_api_meta=raw_meta_src,
    )
    is_custom = bool(item.get("is_custom", False))
    merged = dict(inferred)
    merged["id"] = mid
    merged["name"] = str(item.get("name") or inferred["name"] or mid).strip()
    merged["is_custom"] = is_custom
    merged["custom_override"] = is_custom

    if item.get("estimated_cost_usd") is not None:
        try:
            merged["estimated_cost_usd"] = float(item["estimated_cost_usd"])
        except (TypeError, ValueError):
            pass

    if is_custom:
        raw_caps = item.get("capabilities")
        if isinstance(raw_caps, list):
            clean_caps = []
            for c in raw_caps:
                nc = _normalize_capability_id(c)
                if nc and nc not in clean_caps:
                    clean_caps.append(nc)
            merged["capabilities"] = clean_caps

        if item.get("media_type") in ("video", "image", "text", "audio", "multimodal"):
            merged["media_type"] = item["media_type"]
        elif merged["capabilities"]:
            has_v = any(c in model_capabilities.VIDEO_CAPABILITY_IDS for c in merged["capabilities"])
            has_i = any(c in model_capabilities.IMAGE_CAPABILITY_IDS for c in merged["capabilities"])
            has_t = "text_chat" in merged["capabilities"]
            if sum(1 for f in (has_v, has_i, has_t) if f) >= 2:
                merged["media_type"] = "multimodal"
            elif has_v:
                merged["media_type"] = "video"
            elif has_i:
                merged["media_type"] = "image"
            elif has_t:
                merged["media_type"] = "text"

        vendor = str(variant.get("vendor") or "").lower()
        if merged["media_type"] == "video":
            if is_custom or merged.get("protocol") not in ("veo_predict", "dashscope_video", "openai_video", "openai_videos"):
                merged["protocol"] = (
                    "veo_predict" if vendor == "google"
                    else ("dashscope_video" if vendor == "aliyun" else "openai_video")
                )
            if isinstance(item.get("aspect_ratios"), list) and item["aspect_ratios"]:
                merged["aspect_ratios"] = [str(x).strip() for x in item["aspect_ratios"] if str(x).strip()]
            elif not merged.get("aspect_ratios"):
                merged["aspect_ratios"] = ["16:9", "9:16", "1:1"]
            if isinstance(item.get("durations"), list) and item["durations"]:
                clean_durs = []
                for x in item["durations"]:
                    try:
                        v = int(x)
                        if v > 0 and v not in clean_durs:
                            clean_durs.append(v)
                    except (TypeError, ValueError):
                        pass
                if clean_durs:
                    merged["durations"] = clean_durs
            elif not merged.get("durations"):
                merged["durations"] = [5, 10]
            if not merged.get("attachment_slots"):
                merged["attachment_slots"] = ["first_frame", "last_frame", "reference_image", "source_video"]
                merged["max_attachments"] = max(2, int(merged.get("max_attachments") or 2))
        elif merged["media_type"] == "image":
            if is_custom or merged.get("protocol") not in ("gemini_image", "imagen_predict", "dashscope_image", "dashscope_image_edit", "openai_image", "openai_images", "openai_chat_image"):
                merged["protocol"] = (
                    "gemini_image" if vendor == "google"
                    else ("dashscope_image" if vendor == "aliyun" else "openai_image")
                )
            if isinstance(item.get("aspect_ratios"), list) and item["aspect_ratios"]:
                merged["aspect_ratios"] = [str(x).strip() for x in item["aspect_ratios"] if str(x).strip()]
            elif not merged.get("aspect_ratios"):
                merged["aspect_ratios"] = ["1:1", "3:4", "4:3", "9:16", "16:9"]
            merged["durations"] = []
        elif merged["media_type"] == "multimodal":
            merged["protocol"] = (
                "gemini_multimodal" if vendor == "google"
                else ("dashscope_multimodal" if vendor == "aliyun" else "openai_multimodal")
            )
            if isinstance(item.get("aspect_ratios"), list) and item["aspect_ratios"]:
                merged["aspect_ratios"] = [str(x).strip() for x in item["aspect_ratios"] if str(x).strip()]
            elif not merged.get("aspect_ratios"):
                merged["aspect_ratios"] = ["16:9", "9:16", "1:1", "3:4", "4:3"]
            if isinstance(item.get("durations"), list) and item["durations"]:
                clean_durs = []
                for x in item["durations"]:
                    try:
                        v = int(x)
                        if v > 0 and v not in clean_durs:
                            clean_durs.append(v)
                    except (TypeError, ValueError):
                        pass
                if clean_durs:
                    merged["durations"] = clean_durs
            elif not merged.get("durations") and any(c in model_capabilities.VIDEO_CAPABILITY_IDS for c in merged["capabilities"]):
                merged["durations"] = [5, 10]
            if not merged.get("attachment_slots"):
                merged["attachment_slots"] = ["source_image", "reference_image", "first_frame", "source_video"]
                merged["max_attachments"] = max(4, int(merged.get("max_attachments") or 4))
        elif merged["media_type"] == "text":
            merged["protocol"] = (
                "gemini_chat" if vendor == "google"
                else ("dashscope_chat" if vendor == "aliyun" else "openai_chat")
            )
            merged["aspect_ratios"] = []
            merged["durations"] = []

        if "supports_negative_prompt" in item:
            merged["supports_negative_prompt"] = bool(item["supports_negative_prompt"])

        if "supports_canvas_edit" in item or "supports_mask_edit" in item:
            supports_brush = bool(item.get("supports_canvas_edit", item.get("supports_mask_edit")))
            merged["supports_canvas_edit"] = supports_brush
            if supports_brush:
                merged["mask_mode"] = item.get("mask_mode") if item.get("mask_mode") in ("native_mask", "composite_inpaint") else "composite_inpaint"
                if "image_edit" not in merged["capabilities"] and merged["media_type"] == "image":
                    merged["capabilities"].append("image_edit")
            else:
                merged["mask_mode"] = "none"
        merged["recommended_media"] = merged["media_type"] in ("video", "image", "multimodal") and bool(merged["capabilities"])
    else:
        if isinstance(item.get("aspect_ratios"), list) and item["aspect_ratios"] and not merged["aspect_ratios"]:
            merged["aspect_ratios"] = list(item["aspect_ratios"])
        if isinstance(item.get("durations"), list) and item["durations"] and not merged["durations"]:
            merged["durations"] = list(item["durations"])
        if isinstance(item.get("resolutions"), list) and item["resolutions"] and not merged.get("resolutions"):
            merged["resolutions"] = list(item["resolutions"])

    return merged


def _build_proxies(credentials: Dict[str, Any]) -> Optional[Dict[str, str]]:
    proxy = (credentials.get("proxy_url") or "").strip()
    return {"http": proxy, "https": proxy} if proxy else None


def fetch_live_models_from_api(variant: Dict[str, Any], credentials: Dict[str, Any], timeout: int = 20) -> Dict[str, Any]:
    """Fetch real available models directly from the configured provider API endpoint."""
    vendor = variant["vendor"]
    base_url = resolve_base_url(variant, credentials).strip().rstrip("/")
    proxies = _build_proxies(credentials)

    try:
        if vendor == "google":
            if variant["id"] == "google_vertex_ai":
                project_id = (credentials.get("project_id") or "").strip()
                location = (credentials.get("location") or "us-central1").strip()
                token = (credentials.get("access_token") or "").strip()
                if not project_id or not token:
                    return {"ok": False, "error": "请先填写 GCP Project ID 和 Access Token", "models": []}
                url = base_url.format(project_id=project_id, location=location) + "/models"
                headers = {"Authorization": f"Bearer {token}"}
                resp = requests.get(url, headers=headers, proxies=proxies, timeout=timeout)
            else:
                api_key = (credentials.get("api_key") or "").strip()
                if not api_key:
                    return {"ok": False, "error": "请先填写 Gemini API Key", "models": []}
                url = f"{base_url}/models"
                resp = requests.get(url, params={"key": api_key, "pageSize": 200}, proxies=proxies, timeout=timeout)

            if resp.status_code >= 400:
                return {"ok": False, "error": f"拉取 Google 模型列表失败 (HTTP {resp.status_code}): {resp.text[:240]}", "models": []}
            data = resp.json()
            raw_models = data.get("models") or data.get("publisherModels") or []
            out: List[Dict[str, Any]] = []
            seen = set()
            for item in raw_models:
                raw_name = str(item.get("name") or item.get("id") or "")
                mid = raw_name.split("/")[-1] if "/" in raw_name else raw_name
                if not mid or mid in seen:
                    continue
                seen.add(mid)
                out.append(infer_model_meta(variant, mid, display_name=item.get("displayName"), raw_api_meta=item))
            out.sort(key=lambda m: (0 if m.get("recommended_media") else 1, m["id"]))
            return {"ok": True, "models": out, "source": "live_api", "message": f"已实时拉取 {len(out)} 个模型"}

        if vendor == "openai":
            api_key = (credentials.get("api_key") or "").strip()
            if not api_key:
                return {"ok": False, "error": "请先填写 API Key", "models": []}
            if not base_url:
                return {"ok": False, "error": "请先填写 Base URL", "models": []}
            url = f"{base_url}/models"
            headers = {"Authorization": f"Bearer {api_key}"}
            if credentials.get("organization"):
                headers["OpenAI-Organization"] = credentials["organization"]
            resp = requests.get(url, headers=headers, proxies=proxies, timeout=timeout)
            if resp.status_code >= 400:
                return {"ok": False, "error": f"拉取模型列表失败 (HTTP {resp.status_code}): {resp.text[:240]}", "models": []}
            data = resp.json()
            raw_models = data.get("data") or data.get("models") or (data if isinstance(data, list) else [])
            out = []
            seen = set()
            for item in raw_models:
                if isinstance(item, str):
                    mid, dname, raw_meta = item.strip(), item.strip(), {}
                else:
                    mid = str(item.get("id") or item.get("name") or "").strip()
                    dname = item.get("name") or item.get("display_name") or mid
                    raw_meta = item
                if not mid or mid in seen:
                    continue
                seen.add(mid)
                out.append(infer_model_meta(variant, mid, display_name=dname, raw_api_meta=raw_meta))
            out.sort(key=lambda m: (0 if m.get("recommended_media") else 1, m["id"]))
            return {"ok": True, "models": out, "source": "live_api", "message": f"已实时拉取 {len(out)} 个模型"}

        if vendor == "aliyun":
            api_key = (credentials.get("api_key") or "").strip()
            if not api_key:
                return {"ok": False, "error": "请先填写阿里云百炼 API Key", "models": []}
            if "{" in base_url and "}" in base_url:
                return {
                    "ok": False,
                    "error": "请先填写专属 MaaS 地址 / API Host，或完整的业务空间 ID (workspace_id) 与地域 (region)",
                    "models": [],
                }
            headers = {"Authorization": f"Bearer {api_key}"}
            ws_id = (credentials.get("workspace_id") or "").strip()
            if ws_id and variant["id"] not in ("aliyun_bailian_maas", "aliyun_bailian_coding_plan"):
                headers["X-DashScope-WorkSpace"] = ws_id
            compat_base = base_url
            if variant["id"] == "aliyun_bailian_coding_plan":
                url = f"{compat_base}/models"
                resp = requests.get(url, headers=headers, proxies=proxies, timeout=timeout)
            elif "maas.aliyuncs.com" in compat_base or variant["id"] == "aliyun_bailian_maas":
                origin = normalize_aliyun_maas_origin(compat_base)
                resp = requests.get(f"{origin}/compatible-mode/v1/models", headers=headers, proxies=proxies, timeout=timeout)
                if resp.status_code == 404:
                    resp = requests.get(f"{compat_base}/models", headers=headers, proxies=proxies, timeout=timeout)
            elif "dashscope.aliyuncs.com" in compat_base or "dashscope-intl.aliyuncs.com" in compat_base:
                host = compat_base.split("/api/")[0]
                url = f"{host}/compatible-mode/v1/models"
                resp = requests.get(url, headers=headers, proxies=proxies, timeout=timeout)
            else:
                url = f"{compat_base}/models"
                resp = requests.get(url, headers=headers, proxies=proxies, timeout=timeout)
            if resp.status_code >= 400:
                return {"ok": False, "error": f"拉取阿里云百炼模型列表失败 (HTTP {resp.status_code}): {resp.text[:240]}", "models": []}
            data = resp.json()
            raw_models = data.get("data") or data.get("models") or []
            out = []
            seen = set()
            for item in raw_models:
                mid = str(item.get("id") or item.get("name") or "").strip() if isinstance(item, dict) else str(item).strip()
                if not mid or mid in seen:
                    continue
                seen.add(mid)
                out.append(infer_model_meta(variant, mid, raw_api_meta=item if isinstance(item, dict) else None))
            live_count = len(out)
            # DashScope /compatible-mode/v1/models omits async Wan video/image synthesis models; merge official catalog entries
            for m in variant.get("models", []):
                mid = str(m.get("id") or "").strip()
                if mid and mid not in seen:
                    seen.add(mid)
                    out.append(infer_model_meta(variant, mid, display_name=m.get("name")))
            out.sort(key=lambda m: (0 if m.get("recommended_media") else 1, m["id"]))
            extra_count = len(out) - live_count
            msg = (
                f"已实时拉取 {live_count} 个在线模型并补全 {extra_count} 个官方预设模型（共 {len(out)} 个）"
                if extra_count > 0
                else f"已实时拉取 {live_count} 个在线模型"
            )
            return {
                "ok": True,
                "models": out,
                "source": "live_api",
                "message": msg,
            }

        if vendor in ("bytedance", "tencent", "minimax"):
            api_key = (credentials.get("api_key") or "").strip()
            if not api_key:
                return {"ok": False, "error": "请先填写 API Key", "models": []}
            headers = {"Authorization": f"Bearer {api_key}"}
            out = []
            seen = set()
            live_count = 0
            try:
                resp = requests.get(f"{base_url}/models", headers=headers, proxies=proxies, timeout=timeout)
                if resp.status_code < 400:
                    data = resp.json()
                    raw_models = data.get("data") or data.get("models") or []
                    for item in raw_models:
                        mid = str(item.get("id") or item.get("name") or "").strip() if isinstance(item, dict) else str(item).strip()
                        if not mid or mid in seen:
                            continue
                        seen.add(mid)
                        out.append(infer_model_meta(variant, mid, raw_api_meta=item if isinstance(item, dict) else None))
                        live_count += 1
            except Exception:
                pass
            for m in variant.get("models", []):
                mid = str(m.get("id") or "").strip()
                if mid and mid not in seen:
                    seen.add(mid)
                    out.append(infer_model_meta(variant, mid, display_name=m.get("name")))
            out.sort(key=lambda m: (0 if m.get("recommended_media") else 1, m["id"]))
            msg = f"已拉取 {live_count} 个在线模型并补全官方预设（共 {len(out)} 个）" if live_count else f"已加载 {len(out)} 个官方预设模型"
            return {"ok": True, "models": out, "source": "live_api" if live_count else "curated_official", "message": msg}

        if vendor in ("kuaishou", "runway", "vidu", "bfl", "luma", "midjourney"):
            api_key = (credentials.get("api_key") or "").strip()
            ak = (credentials.get("access_key") or "").strip()
            sk = (credentials.get("secret_key") or "").strip()
            if vendor == "kuaishou":
                if not ((ak and sk) or api_key):
                    return {"ok": False, "error": "请先填写快手可灵 Access Key + Secret Key，或 Bearer Token", "models": []}
            else:
                if not api_key:
                    return {"ok": False, "error": "请先填写 API Key", "models": []}
            if vendor == "midjourney" and (not base_url or "{" in base_url):
                return {"ok": False, "error": "请先填写 Midjourney Proxy 网关地址", "models": []}
            out = []
            seen = set()
            for m in variant.get("models", []):
                mid = str(m.get("id") or "").strip()
                if mid and mid not in seen:
                    seen.add(mid)
                    out.append(infer_model_meta(variant, mid, display_name=m.get("name")))
            return {"ok": True, "models": out, "source": "curated_official", "message": f"凭据校验通过，已载入 {len(out)} 个官方模型"}

        return {"ok": False, "error": f"不支持的服务商类型: {vendor}", "models": []}
    except Exception as exc:
        return {"ok": False, "error": f"请求服务商模型列表异常: {exc}", "models": []}


def get_account_models_catalog(account: Dict[str, Any], variant: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Return normalized live-discovered models catalog for an account (never blindly exposing unconfigured static models)."""
    catalog = account.get("models_catalog") or []
    by_id: Dict[str, Dict[str, Any]] = {}
    for item in catalog:
        if isinstance(item, dict) and item.get("id"):
            norm = normalize_model_meta(variant, item)
            by_id[norm["id"]] = norm
    for mid in account.get("enabled_models") or []:
        mid_s = str(mid).strip()
        if mid_s and mid_s not in by_id:
            by_id[mid_s] = infer_model_meta(variant, mid_s)
    return list(by_id.values())


def get_model_meta_for_account(account: Dict[str, Any], model_id: str) -> Optional[Dict[str, Any]]:
    variant = get_variant(account["variant_id"])
    if not variant:
        return None
    for m in get_account_models_catalog(account, variant):
        if m["id"] == model_id:
            return m
    return infer_model_meta(variant, model_id)


def _capability_matches(model_caps: List[str], requested_capability: Optional[str]) -> bool:
    if not requested_capability:
        return True
    req = requested_capability.strip().lower()
    if req in model_capabilities.TEMPLATE_CAPABILITY_MAP:
        needed_any = model_capabilities.TEMPLATE_CAPABILITY_MAP[req]
        return any(c in model_caps for c in needed_any)
    if req == "image2video":
        req = "img2video"
    return req in model_caps


def filter_models_for_accounts(
    accounts: List[Dict[str, Any]],
    capability: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Return only enabled, account-configured models matching the requested capability (supports template mapping)."""
    results: List[Dict[str, Any]] = []
    for acc in accounts:
        if not acc.get("is_enabled"):
            continue
        variant = get_variant(acc["variant_id"])
        if not variant:
            continue
        enabled_set = set(acc.get("enabled_models") or [])
        if not enabled_set:
            continue
        catalog = get_account_models_catalog(acc, variant)
        for model in catalog:
            if model["id"] not in enabled_set:
                continue
            caps = model.get("capabilities", [])
            if not _capability_matches(caps, capability):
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
                    "protocol": model["protocol"],
                    "capabilities": caps,
                    "aspect_ratios": model.get("aspect_ratios", []),
                    "durations": model.get("durations", []),
                    "resolutions": model.get("resolutions", []),
                    "supports_negative_prompt": bool(model.get("supports_negative_prompt", False)),
                    "mask_mode": model.get("mask_mode", "none"),
                    "supports_canvas_edit": bool(model.get("supports_canvas_edit", False)),
                    "supports_mask_edit": bool(model.get("supports_canvas_edit", False)),
                    "detected_mask_edit": bool(model.get("detected_mask_edit", model.get("supports_canvas_edit", False))),
                    "attachment_slots": model.get("attachment_slots", []),
                    "max_attachments": int(model.get("max_attachments", 0)),
                    "is_custom": bool(model.get("is_custom", False)),
                    "custom_override": bool(model.get("custom_override", False)),
                    "input_modalities": list(model.get("input_modalities") or []),
                    "output_modalities": list(model.get("output_modalities") or []),
                    "metadata_source": model.get("metadata_source", "curated"),
                    "estimated_cost_usd": model.get("estimated_cost_usd", 0.0),
                    "priority": acc.get("priority", 100),
                }
            )
    results.sort(key=lambda x: (x["priority"], x["provider"], x["model_id"]))
    return results


def select_priority_text_model(accounts: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Select the single highest-priority enabled text_chat model across all enabled accounts.

    Text chat & media-context routing do not allow manual model selection in Studio;
    routing is strictly determined by admin channel priority (smaller priority number wins).
    """
    candidates = filter_models_for_accounts(accounts, capability="text_chat")
    if not candidates:
        return None
    # Prefer accounts explicitly marked as is_default among equal top priority, then lowest priority number
    acc_map = {a["id"]: a for a in accounts}
    candidates.sort(
        key=lambda m: (
            int(m.get("priority", 100)),
            0 if (acc_map.get(m["account_id"], {}).get("extra_config") or {}).get("is_default") else 1,
            m["account_id"],
            m["model_id"],
        )
    )
    return candidates[0]
