"""Comprehensive multi-provider AI model capability & parameter knowledge base (v2.7.0).

Covers official model metadata plus curated capability profiles for:
Google (Veo / Imagen / Gemini), OpenAI (Sora / GPT Image / DALL-E / GPT Chat), Aliyun Bailian (Wanx / Qwen / HappyWan),
ByteDance (Seedance / Seedream / Doubao / Jimeng), Midjourney, MiniMax (Hailuo), Runway, Vidu,
Black Forest Labs (FLUX), Meta (Muse / Movie Gen), Tencent Hunyuan, Kuaishou Kling, Luma,
and multi-vendor relays (OpenRouter, Fireworks, OneAPI/NewAPI).
"""

import re
from typing import Any, Dict, List, Optional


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


def _base_profile(
    *,
    media_type: str,
    capabilities: List[str],
    protocol: str,
    aspect_ratios: Optional[List[str]] = None,
    durations: Optional[List[int]] = None,
    supports_negative_prompt: bool = False,
    mask_mode: str = "none",
    attachment_slots: Optional[List[str]] = None,
    max_attachments: int = 0,
    estimated_cost_usd: float = 0.05,
    recommended_media: bool = True,
) -> Dict[str, Any]:
    caps = [c for c in capabilities if c in CORE_CAPABILITY_IDS]
    if "image_edit" in caps and mask_mode == "none":
        mask_mode = "composite_inpaint"
    return {
        "media_type": media_type,
        "capabilities": caps,
        "protocol": protocol,
        "aspect_ratios": list(aspect_ratios or []),
        "durations": list(durations or []),
        "supports_negative_prompt": bool(supports_negative_prompt),
        "mask_mode": mask_mode,
        "supports_canvas_edit": mask_mode in ("native_mask", "composite_inpaint"),
        "attachment_slots": list(attachment_slots or []),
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

_TEXT_CHAT_PATTERNS = (
    "claude", "deepseek", "llama", "mistral", "mixtral", "gemma",
    "qwq", "qwen-max", "qwen-plus", "qwen-turbo", "qwen-long", "qwen-coder",
    "qwen-vl", "qwen2", "qwen3", "kimi", "moonshot", "glm-4", "glm-5",
    "ernie", "yi-", "command-r", "sonar", "o1", "o3", "o4",
    "gpt-3.5", "gpt-4", "gpt-5", "chatgpt",
    "doubao-pro", "doubao-lite", "doubao-1.5", "doubao-seed-",
    "hunyuan-turbo", "hunyuan-pro", "hunyuan-lite", "minimax-text", "abab",
    "code-", "codex",
)


def _is_explicit_image_or_video_name(low: str) -> bool:
    media_hints = (
        "veo", "imagen", "nano-banana", "banana", "sora", "dall-e", "dalle",
        "gpt-image", "chatgpt-image", "image", "wan", "wanx", "happywan",
        "seedance", "seedream", "jimeng", "midjourney", "mj-", "niji",
        "hailuo", "minimax-video", "video", "gen-3", "gen-4", "gen3", "gen4",
        "runway", "vidu", "flux", "kontext", "muse", "movie-gen",
        "hunyuan-dit", "hunyuan-video", "hunyuan-image", "kling", "sdxl",
        "sd3", "stable-diffusion", "ideogram", "recraft", "luma", "ray-2",
        "ray-flash", "photon", "pika", "pixverse", "cogvideo", "z-image",
        "t2v", "i2v", "v2v", "kf2v", "r2v", "vace", "s2v", "t2i", "i2i",
        "inpaint",
    )
    return any(h in low for h in media_hints)


def _match_curated_profile(low: str, vendor: str) -> Optional[Dict[str, Any]]:
    """Match a normalized lowercase model id against our curated multi-provider database."""

    # 1. Google Veo (Video — all Veo 2/3/3.1 models support t2v, i2v & video_edit/extend)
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

    # 3. Google Gemini Native Image / Nano-Banana / Omni
    if ("gemini" in low and ("image" in low or "nano-banana" in low or "banana" in low or "omni" in low or "flash-exp-image" in low)) or "nano-banana" in low:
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
            aspect_ratios=["1:1", "3:2", "2:3"],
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

    # 6. Aliyun Bailian / Wanx / HappyWan / Qwen-Image / Z-Image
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
            durations=[5, 10, 15] if "2.7" in low else [5, 10],
            supports_negative_prompt=True,
            attachment_slots=["first_frame", "last_frame", "reference_image", "source_video"],
            max_attachments=3,
            estimated_cost_usd=0.18 if "v2v" in low else 0.14,
        )

    if "qwen-image" in low or "z-image" in low:
        can_edit = "edit" in low
        return _base_profile(
            media_type="image",
            capabilities=["ref2image", "image_edit"] if can_edit else ["text2image"],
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
        if "t2v" in low and "i2v" not in low:
            caps = ["text2video"]
        elif "i2v" in low and "t2v" not in low:
            caps = ["img2video", "first_last_frame"]
        else:
            caps = ["text2video", "img2video", "first_last_frame", "ref2video"]
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4"],
            durations=[5, 10],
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
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend"],
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[5, 10],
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
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video", "first_last_frame", "video_edit", "video_extend"],
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1", "4:3", "3:4"],
            durations=[5, 10],
            attachment_slots=["first_frame", "last_frame", "source_video"],
            max_attachments=2,
            estimated_cost_usd=0.25,
        )

    # 10. MiniMax / Hailuo
    if any(k in low for k in ("hailuo", "minimax-video", "t2v-01", "i2v-01", "s2v-01")) or low.startswith("video-01"):
        if "t2v-01" in low:
            caps = ["text2video"]
        elif "i2v-01" in low:
            caps = ["img2video"]
        elif "s2v-01" in low:
            caps = ["ref2video"]
        else:
            caps = ["text2video", "img2video", "first_last_frame", "ref2video"]
        return _base_profile(
            media_type="video",
            capabilities=caps,
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[6, 10],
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
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video", "first_last_frame", "ref2video"],
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[4, 5, 8],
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
            capabilities=["text2video", "img2video", "video_edit"],
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[5, 10],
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

    # 15. Tencent Hunyuan (Video / Image)
    if "hunyuan-video" in low:
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video", "video_edit"],
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[5, 10],
            supports_negative_prompt=True,
            attachment_slots=["first_frame", "source_video"],
            max_attachments=2,
            estimated_cost_usd=0.16,
        )
    if "hunyuan-dit" in low or "hunyuan-image" in low:
        can_edit = "3.0" in low or "edit" in low
        return _base_profile(
            media_type="image",
            capabilities=["text2image", "ref2image", "image_edit"] if can_edit else ["text2image"],
            protocol="openai_image",
            aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
            supports_negative_prompt=True,
            mask_mode="composite_inpaint" if can_edit else "none",
            attachment_slots=["source_image"] if can_edit else [],
            max_attachments=2 if can_edit else 0,
            estimated_cost_usd=0.03,
        )

    # 16. Other popular media models (Luma Ray/Photon, Pika, PixVerse, Ideogram, Recraft, SDXL/SD3)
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
        return _base_profile(
            media_type="video",
            capabilities=["text2video", "img2video", "first_last_frame", "video_extend"],
            protocol="openai_video",
            aspect_ratios=["16:9", "9:16", "1:1"],
            durations=[5, 9, 10] if "ray" in low else [5, 10],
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

    # 1. Check curated multi-provider knowledge base first
    profile = _match_curated_profile(low, vendor) or _match_curated_profile(full_low, vendor)

    # 2. If not in curated DB, inspect official API metadata (Google supportedGenerationMethods / OpenRouter modalities)
    if profile is None:
        methods = [str(m) for m in (raw.get("supportedGenerationMethods") or [])]
        arch = raw.get("architecture") if isinstance(raw.get("architecture"), dict) else {}
        out_mods = [str(m).lower() for m in (arch.get("output_modalities") or raw.get("output_modalities") or [])]

        if "video" in out_mods or "predictLongRunning" in methods:
            proto = "veo_predict" if vendor == "google" else ("dashscope_video" if vendor == "aliyun" else "openai_video")
            profile = _base_profile(
                media_type="video",
                capabilities=["text2video", "img2video", "video_edit"],
                protocol=proto,
                aspect_ratios=["16:9", "9:16"],
                durations=[5, 8],
                attachment_slots=["first_frame", "reference_image", "source_video"],
                max_attachments=2,
                estimated_cost_usd=0.20,
            )
        elif "image" in out_mods:
            proto = "gemini_image" if (vendor == "google" and "generateContent" in methods) else ("dashscope_image" if vendor == "aliyun" else "openai_image")
            profile = _base_profile(
                media_type="image",
                capabilities=["text2image", "image_edit"],
                protocol=proto,
                aspect_ratios=["1:1", "3:4", "4:3", "9:16", "16:9"],
                mask_mode="composite_inpaint",
                attachment_slots=["source_image", "reference_image"],
                max_attachments=3,
                estimated_cost_usd=0.04,
            )
        elif any(p in low for p in _AUDIO_PATTERNS):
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
            if any(k in low for k in ("v2v", "vace", "r2v", "edit")):
                caps = ["video_edit", "img2video", "text2video"]
            elif "t2v" in low and "i2v" not in low:
                caps = ["text2video"]
            elif "i2v" in low and "t2v" not in low:
                caps = ["img2video", "video_edit"]
            else:
                caps = ["text2video", "img2video", "video_edit"]
            profile = _base_profile(
                media_type="video",
                capabilities=caps,
                protocol=proto,
                aspect_ratios=["16:9", "9:16"],
                durations=[5, 10],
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
        else:
            # Unknown model — default to text_chat so general LLMs remain usable for chat if enabled
            profile = _base_profile(
                media_type="text",
                capabilities=["text_chat"],
                protocol=_chat_protocol_for_vendor(vendor),
                estimated_cost_usd=0.005,
                recommended_media=False,
            )

    # 3. Google protocol safety check: never route gemini* to imagen_predict
    if vendor == "google" and profile["media_type"] == "image":
        methods = [str(m) for m in (raw.get("supportedGenerationMethods") or [])]
        if "gemini" in low or "nano-banana" in low or "omni" in low or "generateContent" in methods:
            profile["protocol"] = "gemini_image"
        elif "imagen" in low or "predict" in methods:
            profile["protocol"] = "imagen_predict"

    profile["id"] = mid
    profile["name"] = (display_name or raw.get("displayName") or mid).strip()
    profile["is_custom"] = False
    return profile
