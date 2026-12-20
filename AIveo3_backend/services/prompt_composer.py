"""Structured prompt composer for TVC Commercials and Global E-Commerce Product Photography."""

from typing import Any, Dict, List, Tuple

TVC_STYLES = [
    {"id": "luxury", "label": "高端奢华质感 (Luxury)", "prompt_hint": "high-end luxury commercial cinematography, dramatic rim lighting, shallow depth of field, rich textures, anamorphic lens flare"},
    {"id": "tech_minimal", "label": "科技极简未来 (Tech Minimal)", "prompt_hint": "ultra-clean futuristic minimalist commercial, precision macro shots, cool volumetric ray-traced studio lighting, sleek glass reflections"},
    {"id": "warm_lifestyle", "label": "温暖生活叙事 (Warm Lifestyle)", "prompt_hint": "warm natural golden-hour lifestyle commercial, authentic human warmth, soft bokeh, organic handheld movement"},
    {"id": "energetic_trend", "label": "活力潮流快剪 (Energetic Trend)", "prompt_hint": "dynamic high-energy urban commercial, bold color grading, crisp match-cuts, kinetic camera whip-pans"},
    {"id": "oriental_zen", "label": "新中式雅致 (Oriental Zen)", "prompt_hint": "poetic modern oriental aesthetic, misty ink-wash atmosphere, soft diffused silk lighting, serene slow-motion composition"},
]

TVC_CAMERA_RHYTHMS = [
    {"id": "hero_reveal", "label": "悬念推进 → 主体特写 → 落版定格"},
    {"id": "lifestyle_arc", "label": "痛点场景 → 产品介入 → 愉悦体验 → 品牌定格"},
    {"id": "macro_showcase", "label": "360° 微距质感巡航 → 光影流转 → 材质细节"},
    {"id": "fast_social", "label": "黄金 3 秒强视觉钩子 → 卖点快切 → 行动号召"},
]

ECOMMERCE_PLATFORMS = [
    {
        "id": "amazon_main",
        "name": "Amazon 主图 (纯白底合规)",
        "aspect_ratio": "1:1",
        "resolution": "2000x2000",
        "rules": "Pure white background (#FFFFFF), product occupies 85%+ of frame, zero promotional text/badges/watermarks, crisp studio contact shadow.",
    },
    {
        "id": "amazon_aplus",
        "name": "Amazon A+ 场景横幅",
        "aspect_ratio": "16:9",
        "resolution": "1464x600",
        "rules": "Clean editorial lifestyle banner with negative space on one side for typography overlay, realistic lighting.",
    },
    {
        "id": "tiktok_shop",
        "name": "TikTok Shop / Reels 竖版主图",
        "aspect_ratio": "9:16",
        "resolution": "1080x1920",
        "rules": "Mobile-first vertical framing, eye-catching focal contrast in center safe zone (avoid top 15% and bottom 20% UI occlusion).",
    },
    {
        "id": "shopify_editorial",
        "name": "Shopify 独立站精品竖图",
        "aspect_ratio": "4:5",
        "resolution": "1600x2000",
        "rules": "DTC brand editorial photography, natural cohesive palette, tactile staging, clean luxury lookbook framing.",
    },
    {
        "id": "temu_shein",
        "name": "Temu / SHEIN 穿搭与商品竖图",
        "aspect_ratio": "3:4",
        "resolution": "1200x1600",
        "rules": "Bright even studio lighting, accurate true-to-life color reproduction, clear silhouette and fabric/material detail.",
    },
    {
        "id": "taobao_tmall",
        "name": "淘宝 / 天猫 3:4 竖版主图",
        "aspect_ratio": "3:4",
        "resolution": "1200x1600",
        "rules": "High-impact commercial studio lighting, strong product hierarchy, clean reserve area at top for minimal brand mark.",
    },
    {
        "id": "xiaohongshu",
        "name": "小红书 种草封面图",
        "aspect_ratio": "3:4",
        "resolution": "1242x1660",
        "rules": "Authentic aesthetic lifestyle photography, soft sunlit atmosphere, curated tabletop or real-person lookbook feel, non-stocky.",
    },
    {
        "id": "shopee_lazada",
        "name": "Shopee / Lazada 东南亚主图",
        "aspect_ratio": "1:1",
        "resolution": "1024x1024",
        "rules": "Vibrant daylight clarity, friendly high-contrast presentation, unmistakable product silhouette on clean backdrop.",
    },
    {
        "id": "rakuten_jp",
        "name": "Rakuten 乐天 / Amazon JP 主图",
        "aspect_ratio": "1:1",
        "resolution": "1200x1200",
        "rules": "Refined Japanese studio aesthetic, soft neutral lighting, meticulous detail clarity, restrained uncluttered composition.",
    },
    {
        "id": "wildberries_ozon",
        "name": "Wildberries / Ozon 俄区竖图",
        "aspect_ratio": "3:4",
        "resolution": "900x1200",
        "rules": "Crisp high-contrast European retail photography, clean solid or understated lifestyle background, clear product proportions.",
    },
]

GLOBAL_MARKETS = [
    {
        "id": "us_na",
        "name": "北美市场 (US / Canada)",
        "policy_summary": "遵循 FTC 真实展示规范；禁止夸大前后对比效果与医疗暗示；多元自然审美。",
        "prompt_directive": "North American commercial standard: authentic realistic rendering, inclusive natural casting if human present, zero misleading before/after claims, clean modern styling.",
        "negative_directive": "misleading medical claims, exaggerated fake results, cluttered discount stickers, low-res artifacts",
    },
    {
        "id": "eu",
        "name": "欧洲市场 (EU / UK)",
        "policy_summary": "强调环保可持续质感与克制高级感；避免过度炫耀或误导性环保标章。",
        "prompt_directive": "European editorial aesthetic: understated elegance, tactile sustainable materials, natural daylight, authentic unretouched skin texture if model present.",
        "negative_directive": "garish neon banners, unverified eco badges, overly airbrushed artificial skin",
    },
    {
        "id": "jp",
        "name": "日本市场 (Japan)",
        "policy_summary": "遵循景品表示法克制表达；避开数字 4/9 谐音元素、白菊丧葬意象及刺眼夸张构图。",
        "prompt_directive": "Japanese commercial aesthetic: refined minimalism, meticulous craftsmanship focus, soft pure illumination, harmonious balanced composition.",
        "negative_directive": "number 4 or 9 motifs, funeral white chrysanthemum imagery, aggressive loud promotional graphics, messy background",
    },
    {
        "id": "kr",
        "name": "韩国市场 (South Korea)",
        "policy_summary": "追求清透高级打光与精致细节；避开争议手势与敏感历史符号。",
        "prompt_directive": "Korean studio commercial look: luminous clean beauty/product lighting, crisp porcelain-clear highlights, refined modern styling.",
        "negative_directive": "controversial pinching hand gestures, awkward hand anatomy, muddy dim lighting",
    },
    {
        "id": "ru_cis",
        "name": "俄罗斯及独联体 (Russia / CIS)",
        "policy_summary": "注意跨语言谐音与当地文化禁忌（避免生硬音译/外来语歧义词、偶数花束、敏感政治宗教符号与不当手势）。",
        "prompt_directive": "Eastern European / CIS retail aesthetic: crisp high-contrast commercial clarity, tasteful winter-light or neutral studio tone, culturally respectful imagery without ambiguous foreign slang or gestures.",
        "negative_directive": "even number of flowers, ambiguous foreign transliterated text, offensive hand gestures, political or religious symbols",
    },
    {
        "id": "me_gcc",
        "name": "中东海湾市场 (UAE / Saudi / GCC)",
        "policy_summary": "尊重伊斯兰文化习俗：模特着装端庄得体，避免左手递物、酒类/猪元素及过于暴露的服装。",
        "prompt_directive": "Middle East GCC luxury retail standard: warm refined golden-neutral elegance, modest culturally respectful attire if model present, right-hand product presentation.",
        "negative_directive": "revealing clothing, alcohol glasses, pork motifs, left-hand offering gesture, disrespectful religious imagery",
    },
    {
        "id": "sea",
        "name": "东南亚市场 (SEA: SG / MY / TH / VN / ID)",
        "policy_summary": "兼顾多元宗教与亲和明亮视觉；避开触碰头部/脚部指向商品等禁忌动作，尊重清真市场习惯。",
        "prompt_directive": "Southeast Asian modern commerce aesthetic: bright sunlit tropical clarity, warm approachable colors, respectful posture and clean staging.",
        "negative_directive": "feet pointing toward product, culturally insensitive religious tropes, dark gloomy shadows",
    },
    {
        "id": "cn",
        "name": "中国大陆市场 (Mainland China)",
        "policy_summary": "遵循广告法规范（避免“第一/最/国家级”等极限词与伪造认证图标），注重精致光影与卖点可视化。",
        "prompt_directive": "Modern Chinese e-commerce studio photography: crisp commercial rim lighting, refined luxury texture, clean composition with natural depth.",
        "negative_directive": "superlative illegal ad claims, fake certification stamps, distorted Chinese characters, messy watermarks",
    },
]

ECOMMERCE_VISUAL_STYLES = [
    {"id": "pure_white", "label": "纯白底合规主图", "prompt_hint": "seamless pure white #FFFFFF studio cyclorama, soft realistic ground contact shadow, crisp product edges"},
    {"id": "studio_luxury", "label": "高端棚拍光影图", "prompt_hint": "architectural podium staging, sculpted volumetric studio key light, subtle stone and glass props"},
    {"id": "lifestyle_scene", "label": "真实生活使用场景", "prompt_hint": "authentic real-world home/outdoor usage environment, natural window daylight, shallow depth of field"},
    {"id": "model_tryon", "label": "真人模特手持/穿戴展示", "prompt_hint": "professional commercial model naturally wearing or holding the exact product, preserving product shape, logo and texture faithfully"},
    {"id": "macro_detail", "label": "材质微距卖点特写", "prompt_hint": "extreme macro commercial close-up highlighting material craftsmanship, stitching, metallic sheen or botanical texture"},
]


def get_studio_presets() -> Dict[str, Any]:
    return {
        "tvc": {
            "styles": TVC_STYLES,
            "camera_rhythms": TVC_CAMERA_RHYTHMS,
            "fields": [
                {"key": "product_image_id", "label": "产品主体图片", "type": "image", "required": True},
                {"key": "product_name", "label": "产品名称", "type": "text", "required": True},
                {"key": "core_selling_points", "label": "核心产品特色与卖点", "type": "textarea", "required": True},
                {"key": "style_tone", "label": "广告美学风格", "type": "select", "required": True},
                {"key": "aspect_ratio", "label": "成片画幅比例", "type": "select", "required": True},
                {"key": "spokesperson_image_id", "label": "代言人 / 模特参考图", "type": "image", "required": False},
                {"key": "scene_image_id", "label": "场景 / 背景参考图", "type": "image", "required": False},
                {"key": "voice_tone", "label": "音色 / 配音与音效风格参考", "type": "text_or_file", "required": False},
                {"key": "usage_scenario", "label": "产品使用场景描述", "type": "textarea", "required": False},
                {"key": "brand_slogan", "label": "品牌 Slogan / 落版文案", "type": "text", "required": False},
                {"key": "camera_rhythm", "label": "镜头语言与节奏", "type": "select", "required": False},
            ],
        },
        "ecommerce": {
            "platforms": ECOMMERCE_PLATFORMS,
            "markets": GLOBAL_MARKETS,
            "visual_styles": ECOMMERCE_VISUAL_STYLES,
            "fields": [
                {"key": "product_image_id", "label": "产品主体图片", "type": "image", "required": True},
                {"key": "platform_id", "label": "目标电商平台与尺寸规格", "type": "select", "required": True},
                {"key": "market_id", "label": "目标销售国家 / 文化市场", "type": "select", "required": True},
                {"key": "visual_style", "label": "视觉拍摄风格", "type": "select", "required": True},
                {"key": "model_image_id", "label": "真人模特替换参考图", "type": "image", "required": False},
                {"key": "composition_ref_id", "label": "构图 / 场景参考图", "type": "image", "required": False},
                {"key": "copy_highlights", "label": "产品材质与重点突出说明", "type": "textarea", "required": False},
                {"key": "forbidden_elements", "label": "自定义禁止出现元素", "type": "text", "required": False},
            ],
        },
    }


def compose_tvc_prompt(payload: Dict[str, Any]) -> Tuple[str, str, Dict[str, Any]]:
    """Validate required TVC structured fields and compose a cinematic TVC director prompt."""
    product_image_id = (payload.get("product_image_id") or "").strip()
    product_name = (payload.get("product_name") or "").strip()
    selling_points = (payload.get("core_selling_points") or "").strip()
    style_id = (payload.get("style_tone") or "luxury").strip()
    aspect_ratio = (payload.get("aspect_ratio") or "16:9").strip()

    missing = []
    if not product_image_id:
        missing.append("产品主体图片")
    if not product_name:
        missing.append("产品名称")
    if not selling_points:
        missing.append("核心产品特色与卖点")
    if missing:
        raise ValueError(f"TVC 合成缺少必填字段: {', '.join(missing)}")

    style_obj = next((s for s in TVC_STYLES if s["id"] == style_id), TVC_STYLES[0])
    rhythm_id = (payload.get("camera_rhythm") or "hero_reveal").strip()
    rhythm_obj = next((r for r in TVC_CAMERA_RHYTHMS if r["id"] == rhythm_id), TVC_CAMERA_RHYTHMS[0])

    segments: List[str] = [
        f"[TVC COMMERCIAL PRODUCTION] Hero Product: {product_name}.",
        "Preserve the exact visual identity, geometry, logo, and surface texture of the uploaded hero product reference.",
        f"Key Selling Points to Visually Highlight: {selling_points}.",
        f"Visual Aesthetic & Lighting: {style_obj['prompt_hint']}.",
        f"Shot Progression & Pacing: {rhythm_obj['label']}.",
    ]
    if payload.get("usage_scenario"):
        segments.append(f"Usage Scenario: {payload['usage_scenario'].strip()}.")
    if payload.get("spokesperson_image_id"):
        segments.append("Include the uploaded spokesperson/model naturally interacting with the product while maintaining consistent facial features and natural expression.")
    if payload.get("scene_image_id"):
        segments.append("Match the lighting, architecture, and color atmosphere of the uploaded scene reference image.")
    if payload.get("voice_tone"):
        segments.append(f"Audio & Voiceover Direction: {payload['voice_tone'].strip()}.")
    if payload.get("brand_slogan"):
        segments.append(f"Closing Hero Frame Atmosphere inspired by brand message: {payload['brand_slogan'].strip()}.")

    prompt = " ".join(segments)
    negative = "warped product logo, deformed hands, flickering artifacts, cheap stock video look, blurry text, watermark"
    meta = {"aspect_ratio": aspect_ratio, "style_label": style_obj["label"], "rhythm_label": rhythm_obj["label"]}
    return prompt, negative, meta


def compose_ecommerce_prompt(payload: Dict[str, Any]) -> Tuple[str, str, Dict[str, Any]]:
    """Validate required E-Commerce structured fields and inject global platform + cultural compliance policies."""
    product_image_id = (payload.get("product_image_id") or "").strip()
    platform_id = (payload.get("platform_id") or "").strip()
    market_id = (payload.get("market_id") or "").strip()
    visual_style_id = (payload.get("visual_style") or "").strip()

    missing = []
    if not product_image_id:
        missing.append("产品主体图片")
    if not platform_id:
        missing.append("目标电商平台与尺寸规格")
    if not market_id:
        missing.append("目标销售国家/市场")
    if not visual_style_id:
        missing.append("视觉拍摄风格")
    if missing:
        raise ValueError(f"电商产品图缺少必填字段: {', '.join(missing)}")

    platform = next((p for p in ECOMMERCE_PLATFORMS if p["id"] == platform_id), None)
    market = next((m for m in GLOBAL_MARKETS if m["id"] == market_id), None)
    vstyle = next((v for v in ECOMMERCE_VISUAL_STYLES if v["id"] == visual_style_id), None)
    if not platform or not market or not vstyle:
        raise ValueError("电商平台、目标市场或视觉风格参数无效")

    segments: List[str] = [
        f"[GLOBAL E-COMMERCE PRODUCT PHOTOGRAPHY] Target Platform: {platform['name']} ({platform['aspect_ratio']}, {platform['resolution']}).",
        "Keep the uploaded hero product's exact shape, proportions, branding, material finish, and color 100% faithful without distortion.",
        f"Visual Style: {vstyle['prompt_hint']}.",
        f"Platform Framing Rules: {platform['rules']}",
        f"Regional Cultural & Compliance Guardrail ({market['name']}): {market['prompt_directive']}",
    ]
    if payload.get("model_image_id"):
        segments.append("Use the uploaded real-person model reference to naturally showcase, wear, or hold the product with realistic skin texture, natural hand anatomy, and cohesive lighting.")
    if payload.get("composition_ref_id"):
        segments.append("Follow the camera angle, lighting direction, and spatial composition of the uploaded reference layout image.")
    if payload.get("copy_highlights"):
        segments.append(f"Additional Material / Detail Emphasis: {payload['copy_highlights'].strip()}.")

    neg_parts = [
        "distorted product shape, altered brand logo, extra fingers, plastic CGI look, unsolicited text overlays",
        market["negative_directive"],
    ]
    if payload.get("forbidden_elements"):
        neg_parts.append(payload["forbidden_elements"].strip())

    prompt = " ".join(segments)
    negative = ", ".join(p for p in neg_parts if p)
    meta = {
        "aspect_ratio": platform["aspect_ratio"],
        "resolution": platform["resolution"],
        "platform_name": platform["name"],
        "market_name": market["name"],
        "policy_summary": market["policy_summary"],
    }
    return prompt, negative, meta
