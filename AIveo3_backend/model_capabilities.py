"""Comprehensive multi-provider AI model capability & parameter knowledge base (v2.7.1).

Resolution precedence (Scheme A — Official API Metadata First):
1. Official provider API metadata (`output_modalities`, `input_modalities`,
   `supportedGenerationMethods`, `modality`, etc.) is extracted, persisted as
   `official_meta`, and treated as the primary source of truth.
2. Curated multi-provider capability profiles enrich coarse/missing fields
   (aspect ratios, durations, mask mode, suffix constraints, and providers
   whose `/models` endpoint only returns bare model IDs).
3. Heuristic fallback handles unknown/relay models safely.

Covers Google (Veo / Imagen / Gemini / Gemini Omni), OpenAI (Sora / GPT Image / DALL-E / GPT Chat),
Aliyun Bailian (Wanx / Qwen / HappyWan), ByteDance (Seedance / Seedream / Doubao / Jimeng),
Midjourney, MiniMax (Hailuo), Runway, Vidu, Black Forest Labs (FLUX), Meta (Muse / Movie Gen),
Tencent Hunyuan, Kuaishou Kling, Luma, PixVerse, Pika, CogVideo, and multi-vendor relays
(OpenRouter, Fireworks, OneAPI/NewAPI).
"""

import re
from typing import Any, Dict, List, Optional, Tuple


CORE_CAPABILITIES = [
    {"id": "text2video", "label": "文生视频", "en_label": "Text to Video", "media_type": "video"},
    {"id": "img2video", "label": "图生视频", "en_label": "Image to Video", "media_type": "video"},
    {"id": "first_last_frame", "label": "首尾帧生视频", "en_label": "First & Last Frame", "media_type": "video"},
    {"id": "ref2video", "label": "参考生视频", "en_label": "Reference to Video", "media_type": "video"},
    {"id": "video_edit", "label": "视频编辑", "en_label": "Video Edit", "media_type": "video"},
    {"id": "video_extend", "label": "视频续写", "en_label": "Video Extend", "media_type": "video"},
    {"id": "text2image", "label": "文生图", "en_label": "Text to Image", "media_type": "image"},
    {"id": "ref2image", "label": "参考生图", "en_label": "Reference to Image", "media_type": "image"},
    {"id": "image_edit", "label": "图片编辑", "en_label": "Image Edit", "media_type": "image"},
    {"id": "text_chat", "label": "上下文文本模型", "en_label": "Context Router LLM", "media_type": "text"},
]

CORE_CAPABILITY_IDS = {c["id"] for c in CORE_CAPABILITIES}
VIDEO_CAPABILITY_IDS = {
    "text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend",
}
IMAGE_CAPABILITY_IDS = {"text2image", "ref2image", "image_edit"}
VALID_MEDIA_TYPES = ("video", "image", "text", "audio", "multimodal")

# Template modes map transparently to core capabilities
TEMPLATE_CAPABILITY_MAP: Dict[str, List[str]] = {
    "tvc": ["text2video", "img2video", "first_last_frame", "ref2video"],
    "ecommerce": ["text2image", "ref2image", "image_edit"],
}


def strip_relay_prefix(model_id: str) -> str:
    """Strip relay prefixes like 'google/', 'openai/', 'accounts/fireworks/models/'."""
    s = (model_id or "").strip()
    if s.startswith("models/"):
        s = s[7:]
    if "/" in s:
        s = s.rsplit("/", 1)[-1]
    return s.lower()


def _dedupe_str_list(items: Any, *, lower: bool = False, limit: int = 40) -> List[str]:
    if not isinstance(items, (list, tuple, set)):
        return []
    out: List[str] = []
    seen = set()
    for x in items:
        s = str(x or "").strip()
        if lower:
            s = s.lower()
        if s and s not in seen:
            seen.add(s)
            out.append(s)
            if len(out) >= limit:
                break
    return out


def _parse_modality_string(modality_str: str) -> Tuple[List[str], List[str]]:
    """Parse modality strings like 'text+image+audio+video->text+image+audio+video'."""
    s = str(modality_str or "").strip().lower()
    if not s or "->" not in s:
        return [], []
    left, right = s.split("->", 1)
    in_mods = _dedupe_str_list(re.split(r"[+,/\s]+", left), lower=True)
    out_mods = _dedupe_str_list(re.split(r"[+,/\s]+", right), lower=True)
    return in_mods, out_mods


def extract_official_meta(raw_api_meta: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Extract a compact, JSON-serializable official metadata snapshot from a provider API model object.

    Also accepts an already-extracted `official_meta` dict (idempotent).
    """
    if not isinstance(raw_api_meta, dict) or not raw_api_meta:
        return {}

    arch = raw_api_meta.get("architecture") if isinstance(raw_api_meta.get("architecture"), dict) else {}
    methods = _dedupe_str_list(
        raw_api_meta.get("supportedGenerationMethods")
        or raw_api_meta.get("supported_methods")
        or []
    )
    in_mods = _dedupe_str_list(
        arch.get("input_modalities") or raw_api_meta.get("input_modalities") or [],
        lower=True,
    )
    out_mods = _dedupe_str_list(
        arch.get("output_modalities") or raw_api_meta.get("output_modalities") or [],
        lower=True,
    )
    modality_str = str(arch.get("modality") or raw_api_meta.get("modality") or "").strip()
    if modality_str and (not in_mods or not out_mods):
        parsed_in, parsed_out = _parse_modality_string(modality_str)
        if not in_mods and parsed_in:
            in_mods = parsed_in
        if not out_mods and parsed_out:
            out_mods = parsed_out

    supported_params = _dedupe_str_list(raw_api_meta.get("supported_parameters") or [], limit=30)
    desc = str(raw_api_meta.get("description") or "").strip()
    if len(desc) > 300:
        desc = desc[:297].rstrip() + "..."

    ctx_len = raw_api_meta.get("context_length") or raw_api_meta.get("inputTokenLimit")
    out_limit = raw_api_meta.get("output_token_limit") or raw_api_meta.get("outputTokenLimit")
    if out_limit is None and isinstance(raw_api_meta.get("top_provider"), dict):
        out_limit = raw_api_meta["top_provider"].get("max_completion_tokens")

    meta: Dict[str, Any] = {}
    if methods:
        meta["supported_methods"] = methods
    if in_mods:
        meta["input_modalities"] = in_mods
    if out_mods:
        meta["output_modalities"] = out_mods
    if modality_str:
        meta["modality"] = modality_str
    if supported_params:
        meta["supported_parameters"] = supported_params
    if desc:
        meta["description"] = desc
    if ctx_len is not None:
        try:
            meta["context_length"] = int(ctx_len)
        except (TypeError, ValueError):
            pass
    if out_limit is not None:
        try:
            meta["output_token_limit"] = int(out_limit)
        except (TypeError, ValueError):
            pass
    owned_by = str(raw_api_meta.get("owned_by") or "").strip()
    if owned_by:
        meta["owned_by"] = owned_by
    if isinstance(raw_api_meta.get("pricing"), dict) and raw_api_meta["pricing"]:
        pricing_clean: Dict[str, Any] = {}
        for k in ("prompt", "completion", "image", "request"):
            if k in raw_api_meta["pricing"] and raw_api_meta["pricing"][k] is not None:
                pricing_clean[k] = raw_api_meta["pricing"][k]
        if pricing_clean:
            meta["pricing"] = pricing_clean
    return meta


def _base_profile(
    *,
    media_type: str,
    capabilities: List[str],
    protocol: str,
    aspect_ratios: Optional[List[str]] = None,
    durations: Optional[List[int]] = None,
    resolutions: Optional[List[str]] = None,
    supports_negative_prompt: bool = False,
    mask_mode: str = "none",
    attachment_slots: Optional[List[str]] = None,
    max_attachments: int = 0,
    estimated_cost_usd: float = 0.05,
    recommended_media: bool = True,
) -> Dict[str, Any]:
    caps: List[str] = []
    for c in capabilities:
        if c in CORE_CAPABILITY_IDS and c not in caps:
            caps.append(c)
    if "image_edit" in caps and mask_mode == "none":
        mask_mode = "composite_inpaint"
    return {
        "media_type": media_type,
        "capabilities": caps,
        "protocol": protocol,
        "aspect_ratios": list(aspect_ratios or []),
        "durations": list(durations or []),
        "resolutions": list(resolutions or []),
        "supports_negative_prompt": bool(supports_negative_prompt),
        "mask_mode": mask_mode,
        "supports_canvas_edit": mask_mode in ("native_mask", "composite_inpaint"),
        "attachment_slots": _dedupe_str_list(attachment_slots or []),
        "max_attachments": int(max_attachments),
        "estimated_cost_usd": float(estimated_cost_usd),
        "recommended_media": bool(recommended_media),
    }


def _chat_protocol_for_vendor(vendor: str) -> str:
    if vendor == "google":
        return "gemini_chat"
    if vendor == "aliyun":
        return "dashscope_chat"
    return "openai_chat"


def _refine_video_caps_by_suffix(low: str, default_caps: List[str]) -> List[str]:
    """Respect explicit single-task video suffixes (-t2v, -i2v, -kf2v, -r2v, -v2v, -vace)."""
    has_t2v = bool(re.search(r"(^|[-_/])t2v($|[-_/0-9])", low))
    has_i2v = bool(re.search(r"(^|[-_/])i2v($|[-_/0-9])", low))
    has_kf2v = bool(re.search(r"(^|[-_/])kf2v($|[-_/0-9])", low))
    has_r2v = bool(re.search(r"(^|[-_/])r2v($|[-_/0-9])", low))
    has_v2v = bool(re.search(r"(^|[-_/])(v2v|vace)($|[-_/0-9])", low))

    if has_v2v:
        return ["ref2video", "video_edit"]
    if has_r2v and not has_t2v and not has_i2v:
        return ["ref2video"]
    if has_kf2v and not has_t2v:
        return ["img2video", "first_last_frame"]
    if has_t2v and not has_i2v:
        return ["text2video"]
    if has_i2v and not has_t2v:
        return ["img2video", "first_last_frame"]
    return list(default_caps)


# ---------------------------------------------------------------------------
# Audio / Embedding / Moderation / Text-Chat classification patterns
# ---------------------------------------------------------------------------
_AUDIO_PATTERNS = (
    "whisper", "tts-", "tts_", "cosyvoice", "paraformer", "sensevoice",
    "sambert", "speech-01", "speech-02", "music-", "audio", "chirp",
    "bark", "suno", "udio", "eleven", "lyria",
)

_EMBED_MOD_PATTERNS = (
    "embedding", "embed", "rerank", "moderation", "babbage", "davinci",
    "text-search", "text-similarity", "aqa",
)

_WORLD_3D_PATTERNS = (
    "hy-3d", "tripo-3d", "miora-3d", "rodin-gen-3d", "hi3d", "hy-world",
    "world-model", "genie-4", "genie-3", "hunyuan-3d",
)

_TEXT_CHAT_PATTERNS = (
    "claude", "deepseek", "llama", "mistral", "mixtral", "gemma",
    "qwq", "qwen-max", "qwen-plus", "qwen-turbo", "qwen-long", "qwen-coder",
    "qwen-vl", "qwen-omni", "qwen2", "qwen3", "qwen4", "kimi", "moonshot", "glm-4", "glm-5",
    "ernie", "yi-", "command-r", "sonar", "o1", "o3", "o4",
    "gpt-3.5", "gpt-4", "gpt-5", "chatgpt",
    "doubao-pro", "doubao-lite", "doubao-1.5", "doubao-seed-",
    "hunyuan-turbo", "hunyuan-pro", "hunyuan-lite", "minimax-text", "minimax-m", "abab",
    "hy4", "hy3", "hy-mt", "hy-role", "hy-vision", "step-5", "mimo-v2",
    "code-", "codex",
)


def _is_explicit_image_or_video_name(low: str) -> bool:
    media_hints = (
        "veo", "imagen", "nano-banana", "banana", "sora", "dall-e", "dalle",
        "gpt-image", "chatgpt-image", "image", "wan", "wanx", "happywan",
        "seedance", "seedream", "jimeng", "midjourney", "mj-", "niji",
        "hailuo", "minimax-video", "video", "gen-3", "gen-4", "gen3", "gen4",
        "runway", "vidu", "flux", "kontext", "muse", "movie-gen",
        "hunyuan-dit", "hunyuan-video", "hunyuan-image", "hy-image", "hy-video",
        "wand-vega", "hidream", "magi-video", "minimax-h3", "minimax-image", "kling", "sdxl",
        "sd3", "stable-diffusion", "ideogram", "recraft", "luma", "ray-2",
        "ray-flash", "photon", "pika", "pixverse", "cogvideo", "z-image",
        "t2v", "i2v", "v2v", "kf2v", "r2v", "vace", "s2v", "t2i", "i2i",
        "inpaint",
    )
    return any(h in low for h in media_hints)


def _match_curated_profile(low: str, vendor: str) -> Optional[Dict[str, Any]]:
    """Match a normalized lowercase model id against our curated multi-provider database."""

    # 0. Exclude 3D & World models from image/video pickers
    if any(p in low for p in _WORLD_3D_PATTERNS):
        return _base_profile(
            media_type="text",
            capabilities=[],
            protocol="non_chat",
            estimated_cost_usd=0.05,
            recommended_media=False,
        )

    # 1. Google Veo (Video — Veo 2/3/3.1)
    if "veo" in low:
        is_veo31 = "3.1" in low
        is_veo3 = is_veo31 or "3.0" in low or "veo-3" in low
        veo_caps = (
            ["text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend"]
            if is_veo31
            else ["text2video", "img2video", "video_extend"]
        )
        return _base_profile(
            media_type="video",
            capabilities=veo_caps,
            protocol="veo_predict" if vendor == "google" else "openai_video",
            aspect_ratios=["16:9", "9:16"],
            durations=[4, 6, 8] if is_veo3 else [5, 8],
            resolutions=["720p", "1080p"] if is_veo3 else ["720p"],
            supports_negative_prompt=True,
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=3,
            estimated_cost_usd=0.20 if "fast" in low else (0.10 if "lite" in low else 0.40),
        )

    # 2. Google Imagen (Image)
    if "imagen" in low:
        can_edit = "edit" in low or "capability" in low or "inpaint" in low
        caps = ["text2image", "image_edit"] if can_edit else ["text2image"]
        return _base_profile(
            media_type="image",
            capabilities=caps,
            protocol="imagen_predict" if vendor == "google" else "openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
            supports_negative_prompt=True,
            mask_mode="native_mask" if can_edit else "none",
            attachment_slots=["source_image", "reference_image"] if can_edit else [],
            max_attachments=2 if can_edit else 0,
            estimated_cost_usd=0.06 if "ultra" in low else 0.04,
        )

    # 3a. Google Gemini Omni (Interactions API Video Generation / Editing / Extension — NOT image generation)
    if "gemini" in low and "omni" in low:
        return _base_profile(
            media_type="video",
            capabilities=[
                "text2video",
                "img2video",
                "first_last_frame",
                "ref2video",
                "video_edit",
                "video_extend",
            ],
            protocol="gemini_interactions" if vendor == "google" else "openai_video",
            aspect_ratios=["16:9", "9:16"],
            durations=[3, 5, 8, 10, 15],
            resolutions=["360p", "720p", "1080p", "4k"],
            supports_negative_prompt=False,
            mask_mode="none",
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=6,
            estimated_cost_usd=0.70,
            recommended_media=True,
        )

    # 3b. Google Gemini Native Image / Nano-Banana (Image generation + editing)
    if ("gemini" in low and ("image" in low or "nano-banana" in low or "banana" in low or "flash-exp-image" in low)) or "nano-banana" in low:
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image", "image_edit"],
            protocol="gemini_image" if vendor == "google" else "openai_chat_image",
            aspect_ratios=["1:1", "3:4", "4:3", "4:5", "9:16", "16:9"],
            supports_negative_prompt=False,
            mask_mode="composite_inpaint",
            attachment_slots=["source_image", "reference_image"],
            max_attachments=6,
            estimated_cost_usd=0.08 if "pro" in low else 0.039,
        )

    # 4. OpenAI Sora (Video)
    if "sora" in low:
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video", "ref2video", "video_edit", "video_extend"],
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[4, 8, 12] if "sora-2" in low else [5, 10, 15, 20],
            resolutions=["480p", "720p", "1080p"],
            supports_negative_prompt=False,
            attachment_slots=["first_frame", "reference_image", "source_video"],
            max_attachments=3,
            estimated_cost_usd=0.35 if "pro" in low else 0.20,
        )

    # 5. OpenAI GPT Image / DALL-E
    if "gpt-image" in low or "chatgpt-image" in low:
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image", "image_edit"],
            protocol="openai_image",
            aspect_ratios=["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "4:5", "21:9"],
            supports_negative_prompt=False,
            mask_mode="native_mask",
            attachment_slots=["source_image", "reference_image"],
            max_attachments=4,
            estimated_cost_usd=0.04,
        )
    if "dall-e" in low or "dalle" in low:
        is_dalle2 = "dall-e-2" in low or "dalle-2" in low
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "image_edit"] if is_dalle2 else ["text2image"],
            protocol="openai_image",
            aspect_ratios=["1:1", "16:9", "9:16"] if not is_dalle2 else ["1:1"],
            supports_negative_prompt=False,
            mask_mode="native_mask" if is_dalle2 else "none",
            attachment_slots=["source_image"] if is_dalle2 else [],
            max_attachments=1 if is_dalle2 else 0,
            estimated_cost_usd=0.04,
        )

    # 6. Aliyun Bailian / Wanx / HappyWan / Qwen-Image / Qwen-Omni / Z-Image
    if "qwen" in low and "omni" in low:
        # Qwen-Omni accepts multimodal inputs and outputs text + audio (not image/video generation)
        return _base_profile(
            media_type="text",
            capabilities=["text_chat"],
            protocol=_chat_protocol_for_vendor(vendor),
            estimated_cost_usd=0.005,
            recommended_media=False,
        )

    if "happywan" in low or re.search(r"(^|[-_/])wan(\d|x|2\.|3\.|-)", low):
        video_markers = ("t2v", "i2v", "v2v", "video", "kf2v", "vace", "r2v")
        is_image_wan = (
            any(k in low for k in ("t2i", "i2i", "image", "style", "sketch", "inpaint", "x-v1", "wanx2", "wanx-"))
            and not any(k in low for k in video_markers)
        )
        if is_image_wan:
            can_edit = any(k in low for k in ("edit", "i2i", "inpaint", "x-v1", "wan2.7-image", "wan2.6-image", "wan2.5-i2i"))
            return _base_profile(
                media_type="image",
                capabilities=["text2image", "ref2image", "image_edit"] if can_edit else ["text2image"],
                protocol="dashscope_image" if vendor == "aliyun" else "openai_image",
                aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
                supports_negative_prompt=True,
                mask_mode="native_mask" if "inpaint" in low else ("composite_inpaint" if can_edit else "none"),
                attachment_slots=["source_image", "reference_image"] if can_edit else [],
                max_attachments=3 if can_edit else 0,
                estimated_cost_usd=0.03,
            )
        # Video Wan / HappyWan
        if "happywan" in low:
            caps = ["text2video", "img2video", "first_last_frame", "ref2video", "video_edit"]
        elif any(k in low for k in ("v2v", "vace", "video-edit", "edit")):
            caps = ["ref2video", "video_edit"]
        elif "r2v" in low:
            caps = ["ref2video"]
        elif "kf2v" in low:
            caps = ["img2video", "first_last_frame"]
        elif "i2v" in low:
            caps = ["img2video", "first_last_frame"]
        elif "t2v" in low:
            caps = ["text2video"]
        else:
            caps = ["text2video", "img2video", "first_last_frame", "ref2video", "video_edit"]
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="dashscope_video" if vendor == "aliyun" else "openai_video",
            aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4"],
            durations=[5, 10, 15] if any(v in low for v in ("3.0", "2.7", "2.6")) else [5, 10],
            resolutions=["480P", "720P"] if ("2.1" in low or "vace" in low) else ["480P", "720P", "1080P"],
            supports_negative_prompt=True,
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=3,
            estimated_cost_usd=0.18 if "v2v" in low else 0.14,
        )

    if "qwen-image" in low or "z-image" in low:
        is_edit_only = "edit" in low
        is_unified_qwen = any(v in low for v in ("qwen-image-3", "qwen-image-2.1", "qwen-image-2.0"))
        if is_edit_only:
            caps = ["ref2image", "image_edit"]
            can_edit = True
        elif is_unified_qwen:
            caps = ["text2image", "ref2image", "image_edit"]
            can_edit = True
        else:
            caps = ["text2image"]
            can_edit = False
        return _base_profile(
            media_type="image",
            capabilities=caps,
            protocol="dashscope_image" if vendor == "aliyun" else "openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
            supports_negative_prompt=True,
            mask_mode="composite_inpaint" if can_edit else "none",
            attachment_slots=["source_image", "reference_image"] if can_edit else [],
            max_attachments=3 if can_edit else 0,
            estimated_cost_usd=0.03,
        )

    # 7. ByteDance Seedance (Video) & Seedream / Jimeng (Image)
    if "seedance" in low or "doubao-video" in low or ("jimeng" in low and "video" in low):
        caps = _refine_video_caps_by_suffix(
            low,
            ["text2video", "img2video", "first_last_frame", "ref2video"],
        )
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4"],
            durations=[5, 10],
            resolutions=["720p", "1080p"],
            supports_negative_prompt=False,
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=4,
            estimated_cost_usd=0.18,
        )
    if "seedream" in low or "doubao-image" in low or "jimeng" in low:
        is_t2i_only = "t2i" in low and "edit" not in low and "4-0" not in low and "4.0" not in low
        return _base_profile(
            media_type="image",
            capabilities=["text2image"] if is_t2i_only else ["text2image", "ref2image", "image_edit"],
            protocol="openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2"],
            supports_negative_prompt=False,
            mask_mode="none" if is_t2i_only else "composite_inpaint",
            attachment_slots=[] if is_t2i_only else ["source_image", "reference_image"],
            max_attachments=0 if is_t2i_only else 4,
            estimated_cost_usd=0.03,
        )

    # 8. Kuaishou Kling (Video / Image)
    if "kling" in low:
        if low == "kling-v2" or "image" in low or "kolors" in low:
            return _base_profile(
                media_type="image",
                capabilities=["text2image", "ref2image", "image_edit"],
                protocol="openai_image",
                aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
                supports_negative_prompt=True,
                mask_mode="composite_inpaint",
                attachment_slots=["source_image", "reference_image"],
                max_attachments=3,
                estimated_cost_usd=0.03,
            )
        caps = _refine_video_caps_by_suffix(
            low,
            ["text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend"],
        )
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[5, 10],
            resolutions=["720p", "1080p"],
            supports_negative_prompt=True,
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=4,
            estimated_cost_usd=0.22,
        )

    # 9. Runway (Gen-3 / Gen-4)
    if "runway" in low or "gen-3" in low or "gen-4" in low or "gen3" in low or "gen4" in low:
        if "image" in low or "frames" in low:
            return _base_profile(
                media_type="image",
                capabilities=["text2image", "ref2image", "image_edit"],
                protocol="openai_image",
                aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4"],
                mask_mode="composite_inpaint",
                attachment_slots=["source_image", "reference_image"],
                max_attachments=3,
                estimated_cost_usd=0.05,
            )
        caps = _refine_video_caps_by_suffix(
            low,
            ["text2video", "img2video", "first_last_frame", "video_edit", "video_extend"],
        )
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4"],
            durations=[5, 10],
            resolutions=["720p", "1080p"],
            attachment_slots=["first_frame", "last_frame", "source_video"],
            max_attachments=2,
            estimated_cost_usd=0.25,
        )

    # 10. MiniMax / Hailuo (incl. Dec 2026 H3 Video V2 & H3 Image)
    if "minimax-h3-image" in low or "minimax-image-h3" in low or low.startswith("image-01") or "minimax-image" in low:
        is_h3_img = "h3" in low
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image", "image_edit"],
            protocol="minimax_h3_image" if (is_h3_img and vendor == "minimax") else "openai_image",
            aspect_ratios=["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"],
            mask_mode="composite_inpaint",
            attachment_slots=["source_image", "reference_image"],
            max_attachments=9 if is_h3_img else 2,
            estimated_cost_usd=0.02 if "highspeed" in low else 0.035,
        )
    if "minimax-h3" in low or "minimax-video-h3" in low:
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video", "first_last_frame", "ref2video"],
            protocol="minimax_h3_video" if vendor == "minimax" else "openai_video",
            aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
            durations=[4, 5, 6, 8, 10, 15],
            resolutions=["480P", "768P", "1080P", "2K"],
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=9,
            estimated_cost_usd=0.10 if "lite" in low else (0.30 if "max" in low else 0.20),
        )
    if any(k in low for k in ("hailuo", "minimax-video", "t2v-01", "i2v-01", "s2v-01")) or low.startswith("video-01"):
        if "t2v-01" in low:
            caps = ["text2video"]
        elif "i2v-01" in low:
            caps = ["img2video"]
        elif "s2v-01" in low:
            caps = ["ref2video"]
        else:
            caps = _refine_video_caps_by_suffix(
                low,
                ["text2video", "img2video", "first_last_frame", "ref2video"],
            )
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[6, 10],
            resolutions=["720p", "1080p"],
            attachment_slots=["first_frame", "reference_image", "source_video"],
            max_attachments=2,
            estimated_cost_usd=0.18,
        )
    if low.startswith("image-01") or "minimax-image" in low:
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image", "image_edit"],
            protocol="openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
            mask_mode="composite_inpaint",
            attachment_slots=["source_image", "reference_image"],
            max_attachments=2,
            estimated_cost_usd=0.03,
        )

    # 11. Vidu
    if "vidu" in low:
        caps = _refine_video_caps_by_suffix(
            low,
            ["text2video", "img2video", "first_last_frame", "ref2video"],
        )
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[4, 5, 8],
            resolutions=["720p", "1080p"],
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=3,
            estimated_cost_usd=0.16,
        )

    # 12. Midjourney
    if "midjourney" in low or low.startswith("mj-") or "niji" in low:
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image", "image_edit"],
            protocol="openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2"],
            supports_negative_prompt=True,
            mask_mode="composite_inpaint",
            attachment_slots=["source_image", "reference_image"],
            max_attachments=4,
            estimated_cost_usd=0.05,
        )

    # 13. Black Forest Labs FLUX
    if "flux" in low:
        is_fill = "fill" in low or "inpaint" in low
        is_kontext = "kontext" in low or "edit" in low
        caps = ["text2image", "ref2image", "image_edit"] if is_kontext else (["text2image", "image_edit"] if is_fill else ["text2image"])
        return _base_profile(
            media_type="image",
            capabilities=caps,
            protocol="openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2"],
            supports_negative_prompt=False,
            mask_mode="native_mask" if is_fill else ("composite_inpaint" if is_kontext else "none"),
            attachment_slots=["source_image", "reference_image"] if (is_fill or is_kontext) else [],
            max_attachments=3 if is_kontext else (1 if is_fill else 0),
            estimated_cost_usd=0.05 if "pro" in low else 0.025,
        )

    # 14. Meta Muse / Movie Gen
    if "movie-gen" in low or "moviegen" in low:
        return _base_profile(
            media_type="video",
            capabilities=_refine_video_caps_by_suffix(low, ["text2video", "img2video", "video_edit"]),
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[5, 10],
            resolutions=["720p", "1080p"],
            attachment_slots=["reference_image", "source_video"],
            max_attachments=2,
            estimated_cost_usd=0.25,
        )
    if "meta-muse" in low or re.search(r"(^|[-_/])muse(\d|-|$)", low):
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "image_edit"],
            protocol="openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
            mask_mode="native_mask",
            attachment_slots=["source_image"],
            max_attachments=2,
            estimated_cost_usd=0.04,
        )

    # 15. Tencent Hunyuan & TokenHub (Hy-Image / Hy-Video / WAND-Vega / HiDream)
    if "hy-video" in low or "wand-vega-video" in low or "magi-video" in low or "hunyuan-video" in low:
        is_hy_v15 = "hy-video" in low
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video"] if is_hy_v15 else _refine_video_caps_by_suffix(low, ["text2video", "img2video", "video_edit"]),
            protocol="tencent_hy_video" if (is_hy_v15 and vendor == "tencent") else "openai_video",
            aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4"],
            durations=[5] if is_hy_v15 else [5, 10],
            resolutions=["720p"] if is_hy_v15 else ["720p", "1080p"],
            supports_negative_prompt=not is_hy_v15,
            attachment_slots=["first_frame"] if is_hy_v15 else ["first_frame", "source_video"],
            max_attachments=1 if is_hy_v15 else 2,
            estimated_cost_usd=0.14 if is_hy_v15 else 0.16,
        )
    if "hy-image" in low or "wand-vega-image" in low or "hidream-image" in low or "hunyuan-dit" in low or "hunyuan-image" in low:
        can_edit = any(k in low for k in ("hy-image", "wand-vega", "hidream", "3.0", "3.5", "edit"))
        proto = (
            "tencent_wand_image"
            if ("wand-vega" in low and vendor == "tencent")
            else ("tencent_hy_image" if ("hy-image" in low and vendor == "tencent") else "openai_image")
        )
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image", "image_edit"] if can_edit else ["text2image"],
            protocol=proto,
            aspect_ratios=["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
            supports_negative_prompt=False if ("hy-image" in low or "wand-vega" in low) else True,
            mask_mode="composite_inpaint" if can_edit else "none",
            attachment_slots=["source_image", "reference_image"] if can_edit else [],
            max_attachments=5 if can_edit else 0,
            estimated_cost_usd=0.03,
        )

    # 16. Other popular media models (Luma Ray/Photon, Pika, PixVerse, CogVideo, Ideogram, Recraft, SDXL/SD3)
    if "photon" in low:
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image"],
            protocol="openai_image",
            aspect_ratios=["1:1", "16:9", "9:16", "4:3", "3:4"],
            mask_mode="composite_inpaint",
            attachment_slots=["source_image", "reference_image"],
            max_attachments=2,
            estimated_cost_usd=0.03,
        )
    if any(k in low for k in ("luma", "ray-2", "ray-flash", "pika", "pixverse", "cogvideo")):
        caps = _refine_video_caps_by_suffix(
            low,
            ["text2video", "img2video", "first_last_frame", "video_extend"],
        )
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[5, 9, 10] if "ray" in low else [5, 10],
            resolutions=["720p", "1080p"],
            attachment_slots=["first_frame", "last_frame", "source_video"],
            max_attachments=2,
            estimated_cost_usd=0.18,
        )
    if any(k in low for k in ("sdxl", "sd3", "stable-diffusion", "ideogram", "recraft")):
        can_edit = "inpaint" in low or "edit" in low
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "image_edit"] if can_edit else ["text2image"],
            protocol="openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
            supports_negative_prompt=True,
            mask_mode="native_mask" if "inpaint" in low else ("composite_inpaint" if can_edit else "none"),
            attachment_slots=["source_image"] if can_edit else [],
            max_attachments=1 if can_edit else 0,
            estimated_cost_usd=0.03,
        )

    return None


def _resolve_from_official_meta(
    official_meta: Dict[str, Any],
    low: str,
    vendor: str,
) -> Optional[Dict[str, Any]]:
    """Build an authoritative profile directly from official API metadata when available.

    Uses ADDITIVE multi-modal union (never mutually exclusive if/elif) so full-modal models
    that output multiple modalities (e.g. text + image + video + audio) retain every supported
    creative & chat capability.
    """
    if not official_meta:
        return None

    out_mods = set(official_meta.get("output_modalities") or [])
    in_mods = set(official_meta.get("input_modalities") or [])
    methods = set(official_meta.get("supported_methods") or [])

    # Case A: Provider API explicitly supplies `output_modalities` (e.g. OpenRouter, Gemini rich metadata)
    if out_mods:
        has_video = "video" in out_mods
        has_image = "image" in out_mods
        has_text = "text" in out_mods
        has_audio = "audio" in out_mods

        caps: List[str] = []
        slots: List[str] = []
        aspect_ratios: List[str] = []
        durations: List[int] = []
        mask_mode = "none"

        if has_video:
            vid_caps: List[str] = []
            if not in_mods or "text" in in_mods:
                vid_caps.append("text2video")
            if not in_mods or "image" in in_mods:
                vid_caps.extend(["img2video", "ref2video"])
                slots.extend(["first_frame", "reference_image"])
            if "video" in in_mods:
                vid_caps.extend(["video_edit", "video_extend"])
                slots.append("source_video")
            if not vid_caps:
                vid_caps.append("text2video")
            caps.extend(_refine_video_caps_by_suffix(low, vid_caps))
            aspect_ratios = ["16:9", "9:16", "1:1"]
            durations = [4, 6, 8] if vendor == "google" else [5, 10]

        if has_image:
            caps.append("text2image")
            if not in_mods or "image" in in_mods:
                caps.extend(["ref2image", "image_edit"])
                mask_mode = "composite_inpaint"
                slots.extend(["source_image", "reference_image"])
            if not aspect_ratios:
                aspect_ratios = ["1:1", "3:4", "4:3", "9:16", "16:9"]
            else:
                for ar in ("3:4", "4:3", "4:5"):
                    if ar not in aspect_ratios:
                        aspect_ratios.append(ar)

        if has_text:
            caps.append("text_chat")

        active_domains = sum(1 for flag in (has_video, has_image, has_text) if flag)
        if active_domains >= 2:
            media_type = "multimodal"
        elif has_video:
            media_type = "video"
        elif has_image:
            media_type = "image"
        elif has_text:
            media_type = "text"
        elif has_audio:
            media_type = "audio"
        else:
            media_type = "text"

        if vendor == "google":
            if media_type == "multimodal":
                proto = "gemini_multimodal"
            elif has_video:
                proto = "veo_predict" if ("predictLongRunning" in methods or "veo" in low) else "gemini_multimodal"
            elif has_image:
                proto = "imagen_predict" if ("predict" in methods and "generateContent" not in methods) else "gemini_image"
            elif has_text:
                proto = "gemini_chat"
            else:
                proto = "audio_only"
        elif vendor == "aliyun":
            if media_type == "multimodal":
                proto = "dashscope_multimodal"
            elif has_video:
                proto = "dashscope_video"
            elif has_image:
                proto = "dashscope_image"
            elif has_text:
                proto = "dashscope_chat"
            else:
                proto = "audio_only"
        else:
            if media_type == "multimodal":
                proto = "openai_multimodal" if has_video else "openai_chat_image"
            elif has_video:
                proto = "openai_video"
            elif has_image:
                proto = "openai_image"
            elif has_text:
                proto = "openai_chat"
            else:
                proto = "audio_only"

        return _base_profile(
            media_type=media_type,
            capabilities=caps,
            protocol=proto,
            aspect_ratios=aspect_ratios,
            durations=durations,
            resolutions=["480p", "720p", "1080p"] if has_video else [],
            mask_mode=mask_mode,
            attachment_slots=slots,
            max_attachments=6 if (has_video and has_image) else (3 if (has_video or has_image) else 0),
            estimated_cost_usd=0.20 if has_video else (0.04 if has_image else 0.005),
            recommended_media=bool(has_video or has_image),
        )

    # Case B: Google `/v1beta/models` returns `supportedGenerationMethods` without `output_modalities`
    if methods:
        is_embed_only = (
            any("embed" in m.lower() for m in methods)
            and "generateContent" not in methods
            and "predict" not in methods
            and "predictLongRunning" not in methods
        )
        if is_embed_only:
            return _base_profile(
                media_type="text",
                capabilities=[],
                protocol="non_chat",
                estimated_cost_usd=0.001,
                recommended_media=False,
            )

        if "predictLongRunning" in methods and "generateContent" not in methods:
            return _base_profile(
                media_type="video",
                capabilities=_refine_video_caps_by_suffix(low, ["text2video", "img2video", "video_edit"]),
                protocol="veo_predict" if vendor == "google" else "openai_video",
                aspect_ratios=["16:9", "9:16"],
                durations=[5, 8],
                resolutions=["720p", "1080p"],
                attachment_slots=["first_frame", "reference_image", "source_video"],
                max_attachments=3,
                estimated_cost_usd=0.20,
            )

        if "predict" in methods and "generateContent" not in methods and "predictLongRunning" not in methods:
            can_edit = "edit" in low or "inpaint" in low or "capability" in low
            return _base_profile(
                media_type="image",
                capabilities=["text2image", "image_edit"] if can_edit else ["text2image"],
                protocol="imagen_predict" if vendor == "google" else "openai_image",
                aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
                mask_mode="native_mask" if can_edit else "none",
                attachment_slots=["source_image"] if can_edit else [],
                max_attachments=2 if can_edit else 0,
                estimated_cost_usd=0.04,
            )

    return None


def _enrich_official_with_curated(
    official_profile: Dict[str, Any],
    curated: Dict[str, Any],
) -> Dict[str, Any]:
    """Merge curated parameter specs into an official-API-derived profile without overriding official modalities."""
    merged = dict(official_profile)
    off_caps = list(merged.get("capabilities") or [])
    cur_caps = list(curated.get("capabilities") or [])

    off_has_video = any(c in VIDEO_CAPABILITY_IDS for c in off_caps)
    off_has_image = any(c in IMAGE_CAPABILITY_IDS for c in off_caps)
    cur_vid_caps = [c for c in cur_caps if c in VIDEO_CAPABILITY_IDS]
    cur_img_caps = [c for c in cur_caps if c in IMAGE_CAPABILITY_IDS]

    # Refine sub-capabilities within modalities already confirmed by official API
    refined_caps: List[str] = []
    if off_has_video:
        refined_caps.extend(cur_vid_caps if cur_vid_caps else [c for c in off_caps if c in VIDEO_CAPABILITY_IDS])
    if off_has_image:
        refined_caps.extend(cur_img_caps if cur_img_caps else [c for c in off_caps if c in IMAGE_CAPABILITY_IDS])
    if "text_chat" in off_caps:
        refined_caps.append("text_chat")

    deduped_caps: List[str] = []
    for c in refined_caps:
        if c in CORE_CAPABILITY_IDS and c not in deduped_caps:
            deduped_caps.append(c)
    if deduped_caps:
        merged["capabilities"] = deduped_caps

    # Enrich parameter ranges from curated knowledge base
    if curated.get("aspect_ratios") and (off_has_video or off_has_image):
        merged["aspect_ratios"] = list(curated["aspect_ratios"])
    if curated.get("durations") and off_has_video:
        merged["durations"] = list(curated["durations"])
    if curated.get("resolutions") and off_has_video:
        merged["resolutions"] = list(curated["resolutions"])
    if curated.get("supports_negative_prompt"):
        merged["supports_negative_prompt"] = True
    if curated.get("mask_mode") and curated["mask_mode"] != "none" and "image_edit" in merged["capabilities"]:
        merged["mask_mode"] = curated["mask_mode"]
        merged["supports_canvas_edit"] = True
    if curated.get("attachment_slots"):
        slots = list(merged.get("attachment_slots") or [])
        for s in curated["attachment_slots"]:
            if s not in slots:
                slots.append(s)
        merged["attachment_slots"] = slots
    if curated.get("max_attachments"):
        merged["max_attachments"] = max(int(merged.get("max_attachments") or 0), int(curated["max_attachments"]))
    if curated.get("estimated_cost_usd") is not None:
        merged["estimated_cost_usd"] = float(curated["estimated_cost_usd"])
    return merged


def resolve_model_capabilities(
    variant: Dict[str, Any],
    model_id: str,
    *,
    display_name: Optional[str] = None,
    raw_api_meta: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Resolve authoritative capabilities, protocol, media_type & parameter constraints for any model."""
    mid = str(model_id or "").strip()
    low = strip_relay_prefix(mid)
    full_low = mid.lower()
    vendor = str(variant.get("vendor") or "").lower()
    raw = raw_api_meta if isinstance(raw_api_meta, dict) else {}

    official_meta = extract_official_meta(raw)
    curated = _match_curated_profile(low, vendor) or _match_curated_profile(full_low, vendor)
    official_profile = _resolve_from_official_meta(official_meta, low, vendor)

    metadata_source = "inferred"
    if "gemini" in low and "omni" in low and curated is not None:
        # Gemini Omni 1.x Flash exclusively uses Interactions API for video generation/editing/extension (no image generation)
        profile = dict(curated)
        metadata_source = "official_api+curated" if official_meta else "curated"
    elif official_profile is not None:
        if curated is not None:
            profile = _enrich_official_with_curated(official_profile, curated)
            metadata_source = "official_api+curated"
        else:
            profile = official_profile
            metadata_source = "official_api"
    elif curated is not None:
        profile = curated
        metadata_source = "official_api+curated" if official_meta else "curated"
    else:
        methods = official_meta.get("supported_methods") or []
        out_mods = official_meta.get("output_modalities") or []

        if any(p in low for p in _AUDIO_PATTERNS):
            profile = _base_profile(
                media_type="audio",
                capabilities=[],
                protocol="audio_only",
                estimated_cost_usd=0.01,
                recommended_media=False,
            )
        elif any(p in low for p in _EMBED_MOD_PATTERNS) and not _is_explicit_image_or_video_name(low):
            profile = _base_profile(
                media_type="text",
                capabilities=[],
                protocol="non_chat",
                estimated_cost_usd=0.001,
                recommended_media=False,
            )
        elif any(k in low for k in ("video", "t2v", "i2v", "v2v", "vace", "r2v", "kf2v")):
            proto = "veo_predict" if vendor == "google" else ("dashscope_video" if vendor == "aliyun" else "openai_video")
            caps = _refine_video_caps_by_suffix(low, ["text2video", "img2video", "video_edit"])
            profile = _base_profile(
                media_type="video",
                capabilities=caps,
                protocol=proto,
                aspect_ratios=["16:9", "9:16"],
                durations=[5, 10],
                resolutions=["480p", "720p", "1080p"],
                attachment_slots=["first_frame", "reference_image", "source_video"],
                max_attachments=2,
                estimated_cost_usd=0.20,
            )
        elif any(k in low for k in ("image", "t2i", "i2i", "paint", "draw", "photo")):
            proto = "gemini_image" if (vendor == "google" and "generateContent" in methods) else ("dashscope_image" if vendor == "aliyun" else "openai_image")
            can_edit = "edit" in low or "i2i" in low or "inpaint" in low
            profile = _base_profile(
                media_type="image",
                capabilities=["text2image", "image_edit"] if can_edit else ["text2image"],
                protocol=proto,
                aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
                mask_mode="composite_inpaint" if can_edit else "none",
                attachment_slots=["source_image"] if can_edit else [],
                max_attachments=2 if can_edit else 0,
                estimated_cost_usd=0.04,
            )
        elif any(p in low for p in _TEXT_CHAT_PATTERNS) and not _is_explicit_image_or_video_name(low):
            profile = _base_profile(
                media_type="text",
                capabilities=["text_chat"],
                protocol=_chat_protocol_for_vendor(vendor),
                estimated_cost_usd=0.005,
                recommended_media=False,
            )
        elif "gemini" in low and not _is_explicit_image_or_video_name(low):
            profile = _base_profile(
                media_type="text",
                capabilities=["text_chat"],
                protocol=_chat_protocol_for_vendor(vendor),
                estimated_cost_usd=0.005,
                recommended_media=False,
            )
        elif "generateContent" in methods or "text" in out_mods:
            profile = _base_profile(
                media_type="text",
                capabilities=["text_chat"],
                protocol=_chat_protocol_for_vendor(vendor),
                estimated_cost_usd=0.005,
                recommended_media=False,
            )
            metadata_source = "official_api"
        else:
            # Unknown model — default to text_chat so general LLMs remain usable for chat if enabled
            profile = _base_profile(
                media_type="text",
                capabilities=["text_chat"],
                protocol=_chat_protocol_for_vendor(vendor),
                estimated_cost_usd=0.005,
                recommended_media=False,
            )

    # Google protocol safety check: never route gemini* to imagen_predict
    if vendor == "google" and profile["media_type"] == "image":
        methods = official_meta.get("supported_methods") or []
        if "gemini" in low or "nano-banana" in low or "omni" in low or "generateContent" in methods:
            profile["protocol"] = "gemini_image"
        elif "imagen" in low or "predict" in methods:
            profile["protocol"] = "imagen_predict"

    profile["id"] = mid
    profile["name"] = (display_name or raw.get("displayName") or mid).strip()
    profile["is_custom"] = False
    profile["official_meta"] = official_meta
    profile["input_modalities"] = list(official_meta.get("input_modalities") or [])
    profile["output_modalities"] = list(official_meta.get("output_modalities") or [])
    profile["metadata_source"] = metadata_source
    return profile
