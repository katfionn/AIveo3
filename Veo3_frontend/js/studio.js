/* AIVeo3 Creative Studio v2.6.0 — 2x3 Model Cards, @ Mention Assets, Dual-Mode Canvas Edit, HLS.js Player & Race-Safe Switching */

(function () {
  const { request, cachedRequest, getCached, invalidateCache, uploadFile, toast, mediaUrlWithAuth, requireNonGuest } = window.AIVeo3API;

  function ico(name, cls = "") {
    return window.AIVeo3Icons ? window.AIVeo3Icons.svg(name, cls) : "";
  }

  const CAP_GROUPS = {
    video: ["text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend"],
    image: ["text2image", "ref2image", "image_edit"],
  };

  const MODE_HINTS = {
    text2video: "纯文本描述生成视频",
    img2video: "首帧参考图驱动视频生成",
    first_last_frame: "指定首帧与尾帧平滑过渡生成视频",
    ref2video: "多图或主体/视频参考驱动一致生成视频",
    video_edit: "源视频编辑、重绘与风格重构",
    video_extend: "基于源视频自然续写延展后续镜头",
    text2image: "文生高清图像与调色控制",
    ref2image: "多参考图垫图融合与风格/主体参考生图",
    image_edit: "原图修改、指令修图与局部画布重绘",
    tvc: "视频创作模板",
    ecommerce: "图片创作模板",
  };

  const MODE_LABELS = {
    text2video: "文生视频",
    img2video: "图生视频",
    first_last_frame: "首尾帧生视频",
    ref2video: "参考生视频",
    video_edit: "视频编辑",
    video_extend: "视频续写",
    text2image: "文生图",
    ref2image: "参考生图",
    image_edit: "图片编辑",
    tvc: "视频模板",
    ecommerce: "图片模板",
  };

  const STRUCTURED_FIELD_LABELS = {
    product_name: "产品名称",
    core_selling_points: "核心卖点",
    style_tone: "视觉风格",
    aspect_ratio: "画幅比例",
    camera_rhythm: "镜头节奏",
    voice_tone: "音色/旁白",
    usage_scenario: "使用场景",
    brand_slogan: "品牌 Slogan",
    platform_id: "适用规格",
    market_id: "目标市场",
    visual_style: "视觉风格",
    copy_highlights: "重点说明",
    forbidden_elements: "禁用元素",
  };

  /* Visual Creative Templates (Video -> tvc, Image -> ecommerce) */
  const VIDEO_TEMPLATES = [
    {
      id: "vid-luxury-hero",
      group: "video",
      mode: "tvc",
      name: "高端奢华质感",
      desc: "电影级高光慢推，突出金属、玻璃与奢品工艺质感",
      cover: "/assets/templates/vid_luxury_169.svg",
      aspect_ratio: "16:9",
      duration_sec: 5,
      style_tone: "luxury",
      camera_rhythm: "hero_reveal",
      tags: ["16:9", "5s", "奢华光影"],
    },
    {
      id: "vid-tech-minimal",
      group: "video",
      mode: "tvc",
      name: "科技极简未来",
      desc: "冷调纯色空间与微距特写，展现精密硬件与工业设计",
      cover: "/assets/templates/vid_tech_169.svg",
      aspect_ratio: "16:9",
      duration_sec: 5,
      style_tone: "tech_minimal",
      camera_rhythm: "macro_showcase",
      tags: ["16:9", "5s", "微距特写"],
    },
    {
      id: "vid-warm-lifestyle",
      group: "video",
      mode: "tvc",
      name: "温暖生活叙事",
      desc: "自然晨光与日常使用故事线，适合竖屏短视频种草",
      cover: "/assets/templates/vid_warm_916.svg",
      aspect_ratio: "9:16",
      duration_sec: 6,
      style_tone: "warm_lifestyle",
      camera_rhythm: "lifestyle_arc",
      tags: ["9:16", "6s", "生活叙事"],
    },
    {
      id: "vid-trend-social",
      group: "video",
      mode: "tvc",
      name: "活力潮流快剪",
      desc: "高饱和霓虹节奏快切，快速抓住信息流前 3 秒注意力",
      cover: "/assets/templates/vid_trend_916.svg",
      aspect_ratio: "9:16",
      duration_sec: 5,
      style_tone: "energetic_trend",
      camera_rhythm: "fast_social",
      tags: ["9:16", "5s", "节奏快剪"],
    },
    {
      id: "vid-oriental-zen",
      group: "video",
      mode: "tvc",
      name: "新中式雅致",
      desc: "温润留白与东方意境光影，适合茶饮、香氛与国风好物",
      cover: "/assets/templates/vid_zen_169.svg",
      aspect_ratio: "16:9",
      duration_sec: 6,
      style_tone: "oriental_zen",
      camera_rhythm: "hero_reveal",
      tags: ["16:9", "6s", "东方美学"],
    },
    {
      id: "vid-macro-portrait",
      group: "video",
      mode: "tvc",
      name: "竖屏奢华微距",
      desc: "9:16 全屏浅景深特写，放大材质纹理与折射光感",
      cover: "/assets/templates/vid_macro_916.svg",
      aspect_ratio: "9:16",
      duration_sec: 5,
      style_tone: "luxury",
      camera_rhythm: "macro_showcase",
      tags: ["9:16", "5s", "全屏微距"],
    },
  ];

  const IMAGE_TEMPLATES = [
    {
      id: "img-pure-white",
      group: "image",
      mode: "ecommerce",
      name: "纯净棚拍主图",
      desc: "1:1 纯白棚拍布光，主体居中清晰，高转化首图标准",
      cover: "/assets/templates/img_white_11.svg",
      aspect_ratio: "1:1",
      platform_id: "amazon_main",
      visual_style: "pure_white",
      tags: ["1:1", "纯白棚拍"],
    },
    {
      id: "img-studio-luxury",
      group: "image",
      mode: "ecommerce",
      name: "高定棚拍光影",
      desc: "3:4 深色暗调高定布光与石材倒影，凸显高级质感",
      cover: "/assets/templates/img_luxury_34.svg",
      aspect_ratio: "3:4",
      platform_id: "taobao_tmall",
      visual_style: "studio_luxury",
      tags: ["3:4", "高定光影"],
    },
    {
      id: "img-lifestyle-xhs",
      group: "image",
      mode: "ecommerce",
      name: "种草生活实拍",
      desc: "3:4 窗边自然光氛围实拍，适合图文种草与详情展示",
      cover: "/assets/templates/img_lifestyle_34.svg",
      aspect_ratio: "3:4",
      platform_id: "xiaohongshu",
      visual_style: "lifestyle_scene",
      tags: ["3:4", "自然实拍"],
    },
    {
      id: "img-model-vertical",
      group: "image",
      mode: "ecommerce",
      name: "竖屏模特展示",
      desc: "9:16 竖屏穿搭与上身实拍，适合全屏信息流展示",
      cover: "/assets/templates/img_model_916.svg",
      aspect_ratio: "9:16",
      platform_id: "tiktok_shop",
      visual_style: "model_tryon",
      tags: ["9:16", "模特展示"],
    },
    {
      id: "img-editorial-45",
      group: "image",
      mode: "ecommerce",
      name: "独立站画报风",
      desc: "4:5 杂志级视觉构图，适合官网首屏与社媒海报",
      cover: "/assets/templates/img_editorial_45.svg",
      aspect_ratio: "4:5",
      platform_id: "shopify_editorial",
      visual_style: "studio_luxury",
      tags: ["4:5", "杂志画报"],
    },
    {
      id: "img-macro-banner",
      group: "image",
      mode: "ecommerce",
      name: "微距工艺横幅",
      desc: "16:9 宽幅微距细节特写，展示面料纹理与精密工艺",
      cover: "/assets/templates/img_macro_169.svg",
      aspect_ratio: "16:9",
      platform_id: "amazon_aplus",
      visual_style: "macro_detail",
      tags: ["16:9", "微距横幅"],
    },
  ];

  const ASPECT_RATIOS_ALL = [
    { id: "16:9", label: "16:9", sub: "横屏", w: 22, h: 13 },
    { id: "9:16", label: "9:16", sub: "竖屏", w: 13, h: 22 },
    { id: "1:1", label: "1:1", sub: "方形", w: 17, h: 17 },
    { id: "3:4", label: "3:4", sub: "竖图", w: 15, h: 20 },
    { id: "4:3", label: "4:3", sub: "横图", w: 20, h: 15 },
  ];

  const VIDEO_DURATIONS = [4, 5, 6, 8, 10];

  /* Curated Obsidian-Sapphire & Cinematic Color Palettes ("调色盘 / 色卡") */
  const CUSTOM_PALETTES_KEY = "aiveo3_custom_palettes_v1";
  const PRESET_PALETTES = [
    {
      id: "cobalt-blues",
      name: "蓝调",
      en: "Cobalt Nocturne",
      mood: "cool deep sapphire and ice-cyan cinematic moonlight grading",
      colors: ["#BAE6FD", "#38BDF8", "#1D4ED8", "#1E3A8A", "#172554", "#090D1F"],
      banner: "radial-gradient(circle at 28% 35%, #60a5fa 0%, #1d4ed8 42%, #09112b 100%)",
    },
    {
      id: "crimson-passion",
      name: "热情",
      en: "Crimson Cinema",
      mood: "dramatic crimson red, burnt tangerine and obsidian chiaroscuro lighting",
      colors: ["#FB923C", "#EA580C", "#DC2626", "#991B1B", "#450A0A", "#0C0608"],
      banner: "radial-gradient(circle at 38% 30%, #f97316 0%, #dc2626 46%, #1f0507 100%)",
    },
    {
      id: "amber-memory",
      name: "回忆",
      en: "Vintage Memory",
      mood: "nostalgic warm film amber, muted lavender haze and twilight slate shadows",
      colors: ["#E2E8F0", "#FDE68A", "#E2B275", "#A5B4FC", "#7C83BC", "#1E293B"],
      banner: "linear-gradient(135deg, #475569 0%, #94a3b8 38%, #d9a05b 72%, #1e293b 100%)",
    },
    {
      id: "cyber-neon",
      name: "赛博霓虹",
      en: "Cyber Neon",
      mood: "high-contrast electric cyan, magenta neon reflections and deep night violet",
      colors: ["#22D3EE", "#3B82F6", "#A855F7", "#EC4899", "#311042", "#090617"],
      banner: "linear-gradient(125deg, #06b6d4 0%, #6366f1 48%, #db2777 100%)",
    },
    {
      id: "morandi-mist",
      name: "莫兰迪",
      en: "Morandi Mist",
      mood: "desaturated soft sage, dusty rose, warm greige and editorial matte tones",
      colors: ["#E7E5E4", "#D6CCC2", "#B7B7A4", "#A5A58D", "#9A8C98", "#4A4E69"],
      banner: "linear-gradient(135deg, #c9ada7 0%, #9a8c98 52%, #4a4e69 100%)",
    },
    {
      id: "forest-dew",
      name: "森系治愈",
      en: "Forest Dew",
      mood: "lush emerald foliage, soft sunlit moss and misty morning pine atmosphere",
      colors: ["#D9F99D", "#86EFAC", "#34D399", "#059669", "#065F46", "#052E16"],
      banner: "radial-gradient(circle at 30% 25%, #6ee7b7 0%, #059669 48%, #052e16 100%)",
    },
    {
      id: "sunset-gold",
      name: "落日余晖",
      en: "Golden Hour",
      mood: "luminous golden hour amber, soft peach sky and warm bronze rim light",
      colors: ["#FEF08A", "#FDBA74", "#FB7185", "#C084FC", "#6B21A8", "#1E1B4B"],
      banner: "linear-gradient(135deg, #fde047 0%, #fb7185 52%, #4c1d95 100%)",
    },
    {
      id: "pastel-cream",
      name: "奶油马卡龙",
      en: "Pastel Cream",
      mood: "airy creamy pastel macaron hues, soft diffused studio light and clean highlights",
      colors: ["#FFF7ED", "#FECDD3", "#FDE68A", "#BAE6FD", "#DDD6FE", "#94A3B8"],
      banner: "linear-gradient(135deg, #fecdd3 0%, #fde68a 45%, #bae6fd 100%)",
    },
    {
      id: "noir-mono",
      name: "极简黑白",
      en: "Noir Monochrome",
      mood: "high-fashion monochrome silver gelatin contrast, crisp specular highlights and deep ink blacks",
      colors: ["#F8FAFC", "#CBD5E1", "#94A3B8", "#475569", "#1E293B", "#020617"],
      banner: "linear-gradient(135deg, #e2e8f0 0%, #475569 52%, #020617 100%)",
    },
    {
      id: "architect-slate",
      name: "冷灰建筑",
      en: "Architectural Slate",
      mood: "minimalist concrete slate, brushed titanium silver and subtle ice-blue ambient light",
      colors: ["#F1F5F9", "#CBD5E1", "#94A3B8", "#64748B", "#334155", "#0F172A"],
      banner: "linear-gradient(135deg, #94a3b8 0%, #334155 56%, #0f172a 100%)",
    },
  ];

  const state = {
    capabilities: [],
    presets: null,
    group: "video",
    mode: "text2video",
    models: [],
    modelsLoading: false,
    modelsReqSeq: 0,
    modelsAbort: null,
    sessions: [],
    activeSessionId: null,
    activeSession: null,
    messages: [],
    lastWaterfallFp: "",
    uploadedAssets: {},
    editTargetMedia: null,
    pollTimers: {},
    lightboxMedia: null,
    portfolioCat: "all",
    portfolioSearch: "",
    portfolioDebounce: null,
    composerExpanded: false,
    composerIdleTimer: null,
    composerObserver: null,
    // Consolidated settings state (preserved across mode switches)
    aspectRatio: "16:9",
    durationSec: 5,
    resolution: "",
    negativePrompt: "",
    marketId: "us_na",
    // Template state
    selectedTemplate: null,
    // Color palette state
    selectedPalette: null,
    paletteTab: "all",
    customPalettes: [],
    // @ Mention assets state
    mentionedMedia: [],
    mentionLibrary: [],
    mentionOpen: false,
    mentionStartIdx: -1,
    mentionQuery: "",
    pendingMentionSlot: null,
    // Dual-mode canvas edit state
    compositeInpaintActive: false,
    // Dynamic capability gating (capabilities that have >=1 enabled model)
    supportedCaps: new Set(),
    supportedCapsLoaded: false,
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function groupForMode(mode) {
    if (mode === "tvc") return "video";
    if (mode === "ecommerce") return "image";
    for (const [g, list] of Object.entries(CAP_GROUPS)) {
      if (list.includes(mode)) return g;
    }
    return "video";
  }

  function loadCustomPalettes() {
    try {
      const raw = localStorage.getItem(CUSTOM_PALETTES_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      state.customPalettes = Array.isArray(arr) ? arr : [];
    } catch (_e) {
      state.customPalettes = [];
    }
  }

  function saveCustomPalettes() {
    try {
      localStorage.setItem(CUSTOM_PALETTES_KEY, JSON.stringify(state.customPalettes));
    } catch (_e) {}
  }

  function isMobileViewport() {
    return window.matchMedia && window.matchMedia("(max-width: 860px)").matches;
  }

  async function init() {
    loadCustomPalettes();
    const [capRes, presetRes] = await Promise.all([
      cachedRequest("/api/studio/capabilities", { ttlMs: 300000 }),
      cachedRequest("/api/studio/presets", { ttlMs: 300000 }),
    ]);
    state.capabilities = capRes.capabilities || [];
    state.presets = presetRes;

    const urlMode = new URLSearchParams(window.location.search).get("mode");
    if (urlMode && state.capabilities.some((c) => c.id === urlMode)) {
      state.mode = urlMode;
      state.group = groupForMode(urlMode);
      if (urlMode === "tvc") state.selectedTemplate = VIDEO_TEMPLATES[0];
      if (urlMode === "ecommerce") state.selectedTemplate = IMAGE_TEMPLATES[0];
    }

    bindStaticEvents();
    initComposerInteractions();
    initComposerClearanceObserver();
    renderCapabilityGroups();
    updatePaletteTriggerUI();
    updateTemplateTriggerUI();

    try {
      await loadSessions();
      if (!state.activeSessionId && !window.AIVeo3Main?.isGuest?.()) {
        await createNewSession();
      }
    } catch (e) {
      toast(e?.message || "加载会话失败", true);
    }

    await refreshSupportedCapabilities(false);
    if (state.supportedCapsLoaded && state.supportedCaps.size > 0 && !isCapabilitySupported(state.mode)) {
      const firstInGroup = getFirstSupportedMode(state.group);
      if (firstInGroup) {
        state.mode = firstInGroup;
      }
    }

    await switchMode(state.mode, { preserveTemplate: !!state.selectedTemplate });
    syncComposerClearance();
    scrollToLatest("instant");
    refreshPortfolioCount();
  }

  function isCapabilitySupported(cap) {
    if (!state.supportedCapsLoaded || state.supportedCaps.size === 0) return true;
    if (cap === "tvc") return CAP_GROUPS.video.some((c) => state.supportedCaps.has(c));
    if (cap === "ecommerce") return CAP_GROUPS.image.some((c) => state.supportedCaps.has(c));
    return state.supportedCaps.has(cap);
  }

  function getSupportedModesForGroup(group) {
    const all = CAP_GROUPS[group] || [];
    if (!state.supportedCapsLoaded || state.supportedCaps.size === 0) return all;
    return all.filter((c) => state.supportedCaps.has(c));
  }

  function getFirstSupportedMode(group) {
    const list = getSupportedModesForGroup(group);
    return list.length ? list[0] : null;
  }

  async function refreshSupportedCapabilities(force = false) {
    try {
      if (force) invalidateCache("/api/models");
      const res = await cachedRequest("/api/models", { ttlMs: force ? 0 : 60000 });
      const caps = new Set();
      if (Array.isArray(res.supported_capabilities)) {
        res.supported_capabilities.forEach((c) => caps.add(c));
      } else {
        (res.models || []).forEach((m) => {
          (m.capabilities || []).forEach((c) => caps.add(c));
        });
      }
      state.supportedCaps = caps;
      state.supportedCapsLoaded = true;
      renderCapabilityGroups();
    } catch (_e) {
      // Keep graceful fallback if request fails
    }
  }

  function closeComposerPopovers(exceptId = "") {
    const ids = [
      "composer-submode-popover",
      "composer-settings-popover",
      "palette-popover",
      "composer-model-popover",
      "at-mention-popover",
      "at-slot-popover",
      "slot-action-bubble",
    ];
    ids.forEach((id) => {
      if (id === exceptId) return;
      document.getElementById(id)?.classList.add("hidden");
    });
    if (exceptId !== "composer-settings-popover") {
      document.getElementById("composer-settings-backdrop")?.classList.add("hidden");
      document.getElementById("composer-settings-btn")?.setAttribute("aria-expanded", "false");
    }
    if (exceptId !== "composer-model-popover") {
      document.getElementById("composer-model-backdrop")?.classList.add("hidden");
      document.getElementById("composer-model-btn")?.setAttribute("aria-expanded", "false");
    }
    if (exceptId !== "palette-popover") {
      document.getElementById("palette-backdrop")?.classList.add("hidden");
    }
    if (exceptId !== "composer-submode-popover") {
      document.getElementById("composer-submode-btn")?.setAttribute("aria-expanded", "false");
    }
    if (exceptId !== "at-mention-popover") {
      state.mentionOpen = false;
    }
    if (exceptId !== "at-slot-popover" && state.pendingMentionSlot) {
      cancelPendingMentionSlot();
    }
  }

  function openTemplateModal(groupOverride) {
    const grp = groupOverride || state.group || "video";
    const modal = document.getElementById("template-picker-modal");
    const titleEl = document.getElementById("template-modal-title");
    const subEl = document.getElementById("template-modal-sub");
    const grid = document.getElementById("template-card-grid");
    if (!modal || !grid) return;

    closeComposerPopovers();
    const list = grp === "image" ? IMAGE_TEMPLATES : VIDEO_TEMPLATES;
    if (titleEl) titleEl.textContent = grp === "image" ? "图片创作模板" : "视频创作模板";
    if (subEl) {
      subEl.textContent =
        grp === "image"
          ? "已组合好画幅比例与棚拍/实拍风格，选中后仅需补充关键细节与素材"
          : "已组合好质感风格、镜头节奏与画幅比例，选中后仅需填写核心内容";
    }

    const activeId = state.selectedTemplate ? state.selectedTemplate.id : "";
    grid.innerHTML = list
      .map((tpl) => {
        const isActive = tpl.id === activeId;
        const cssRatio = parseAspectRatioCss(tpl.aspect_ratio) || "16 / 9";
        const isPortrait = tpl.aspect_ratio === "9:16" || tpl.aspect_ratio === "3:4" || tpl.aspect_ratio === "4:5";
        return `
          <button type="button" class="template-card${isActive ? " active" : ""}${isPortrait ? " is-portrait" : ""}" data-tpl-id="${esc(tpl.id)}">
            <div class="template-card-cover" style="aspect-ratio:${cssRatio};">
              <img src="${esc(tpl.cover)}" alt="${esc(tpl.name)}" loading="lazy" decoding="async" />
              <div class="template-card-badges">
                ${tpl.tags.map((t) => `<span class="tpl-tag">${esc(t)}</span>`).join("")}
              </div>
              ${isActive ? `<span class="tpl-active-mark">${ico("check", "ui-ico-xs")} 已应用</span>` : ""}
            </div>
            <div class="template-card-body">
              <div class="template-card-name">${esc(tpl.name)}</div>
              <div class="template-card-desc">${esc(tpl.desc)}</div>
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-tpl-id]").forEach((btn) => {
      btn.onclick = () => {
        const found = list.find((t) => t.id === btn.dataset.tplId);
        if (!found) return;
        applyTemplate(found);
        closeTemplateModal();
      };
    });

    modal.classList.remove("hidden");
  }

  function closeTemplateModal() {
    document.getElementById("template-picker-modal")?.classList.add("hidden");
  }

  async function applyTemplate(tpl) {
    state.selectedTemplate = tpl;
    state.group = tpl.group;
    state.aspectRatio = tpl.aspect_ratio;
    if (tpl.duration_sec) state.durationSec = tpl.duration_sec;
    updateTemplateTriggerUI();
    await switchMode(tpl.mode, { preserveTemplate: true });
    toast(`已应用模板「${tpl.name}」`);
  }

  function clearActiveTemplate() {
    if (!state.selectedTemplate && state.mode !== "tvc" && state.mode !== "ecommerce") return;
    const grp = state.group || "video";
    state.selectedTemplate = null;
    updateTemplateTriggerUI();
    const fallbackMode = grp === "image" ? "text2image" : "text2video";
    switchMode(fallbackMode);
  }

  function updateTemplateTriggerUI() {
    const btn = document.getElementById("composer-template-btn");
    const lbl = document.getElementById("composer-template-label");
    const clr = document.getElementById("composer-template-clear");
    if (!btn || !lbl) return;
    const tpl = state.selectedTemplate;
    if (tpl) {
      btn.classList.add("has-template");
      lbl.textContent = tpl.name;
      if (clr) clr.classList.remove("hidden");
    } else {
      btn.classList.remove("has-template");
      lbl.textContent = "模板";
      if (clr) clr.classList.add("hidden");
    }
  }

  function positionFloatingPopover(anchorEl, popoverEl, alignRight = false) {
    if (!anchorEl || !popoverEl) return;
    if (isMobileViewport()) {
      popoverEl.style.left = "";
      popoverEl.style.top = "";
      popoverEl.style.right = "";
      popoverEl.style.bottom = "";
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 10;

    popoverEl.style.visibility = "hidden";
    popoverEl.classList.remove("hidden");

    const popRect = popoverEl.getBoundingClientRect();
    const pw = popRect.width || 360;
    const ph = popRect.height || 300;

    let left = alignRight ? rect.right - pw : rect.left;
    if (left + pw > vw - margin) left = vw - margin - pw;
    if (left < margin) left = margin;

    let top = rect.top - gap - ph;
    if (top < margin) {
      top = Math.min(vh - margin - ph, rect.bottom + gap);
    }
    if (top < margin) top = margin;

    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
    popoverEl.style.right = "auto";
    popoverEl.style.bottom = "auto";
    popoverEl.style.visibility = "visible";
  }

  function bindStaticEvents() {
    ["top-new-session-btn", "header-new-session-btn", "mobile-new-session-btn", "drawer-new-session-btn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.onclick = async () => {
          closeDrawer();
          closeHistoryModal();
          closeComposerPopovers();
          closeTemplateModal();
          if (window.AIVeo3Main) window.AIVeo3Main.switchView("studio");
          await createNewSession();
        };
      }
    });

    ["top-history-btn", "header-history-btn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = openHistoryModal;
    });

    const mobileDrawerBtn = document.getElementById("mobile-drawer-btn");
    if (mobileDrawerBtn) mobileDrawerBtn.onclick = openDrawer;

    const histBackdrop = document.getElementById("history-center-modal");
    if (histBackdrop) {
      histBackdrop.onclick = (e) => {
        if (e.target.id === "history-center-modal") closeHistoryModal();
      };
    }
    const histSearch = document.getElementById("history-modal-search");
    if (histSearch) {
      histSearch.oninput = () => renderHistoryModalList(histSearch.value);
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeHistoryModal();
        closeComposerPopovers();
        closeTemplateModal();
      }
    });

    // Template Picker Modal triggers
    const tplBtn = document.getElementById("composer-template-btn");
    const tplClear = document.getElementById("composer-template-clear");
    if (tplClear) {
      tplClear.onclick = (e) => {
        e.stopPropagation();
        clearActiveTemplate();
      };
    }
    if (tplBtn) {
      tplBtn.onclick = (e) => {
        e.stopPropagation();
        if (e.target.closest && e.target.closest("#composer-template-clear")) return;
        openTemplateModal(state.group);
      };
    }
    document.getElementById("template-modal-close")?.addEventListener("click", closeTemplateModal);
    document.getElementById("template-picker-modal")?.addEventListener("click", (e) => {
      if (e.target.id === "template-picker-modal") closeTemplateModal();
    });

    document.getElementById("drawer-close-btn").onclick = closeDrawer;
    document.getElementById("session-drawer-backdrop").onclick = (e) => {
      if (e.target.id === "session-drawer-backdrop") closeDrawer();
    };

    document.getElementById("refresh-session-btn").onclick = () => {
      if (state.activeSessionId) {
        invalidateCache(`/api/sessions/${state.activeSessionId}`);
        loadSessionDetail(state.activeSessionId, false, true);
      }
    };
    document.getElementById("studio-form").onsubmit = handleGenerateSubmit;
    document.getElementById("modal-close-btn").onclick = closeLightbox;
    document.getElementById("media-modal").onclick = (e) => {
      if (e.target.id === "media-modal") closeLightbox();
    };
    document.getElementById("modal-edit-btn").onclick = () => {
      if (state.lightboxMedia) {
        const media = state.lightboxMedia;
        closeLightbox();
        openMediaInEditor(media);
      }
    };

    // Left Domain Rail clicks (Video / Image)
    document.querySelectorAll("#cap-group-tabs .domain-rail-btn").forEach((btn) => {
      btn.onclick = () => {
        const grp = btn.dataset.group;
        state.group = grp;
        state.selectedTemplate = null;
        updateTemplateTriggerUI();
        const firstMode = getFirstSupportedMode(grp) || (CAP_GROUPS[grp] || ["text2video"])[0];
        closeComposerPopovers();
        switchMode(firstMode);
      };
    });

    // Submode dropdown trigger
    const subBtn = document.getElementById("composer-submode-btn");
    if (subBtn) {
      subBtn.onclick = (e) => {
        e.stopPropagation();
        const pop = document.getElementById("composer-submode-popover");
        const isOpen = pop && !pop.classList.contains("hidden");
        closeComposerPopovers(isOpen ? "" : "composer-submode-popover");
        if (!isOpen && pop) {
          renderSubmodePopover();
          positionFloatingPopover(subBtn, pop, false);
          subBtn.setAttribute("aria-expanded", "true");
        }
      };
    }

    // 2x3 Model Card Popover trigger
    const modBtn = document.getElementById("composer-model-btn");
    if (modBtn) {
      modBtn.onclick = (e) => {
        e.stopPropagation();

        const pop = document.getElementById("composer-model-popover");
        const bd = document.getElementById("composer-model-backdrop");
        const isOpen = pop && !pop.classList.contains("hidden");
        closeComposerPopovers(isOpen ? "" : "composer-model-popover");
        if (!isOpen && pop) {
          renderModelCardPopover();
          if (isMobileViewport() && bd) bd.classList.remove("hidden");
          positionFloatingPopover(modBtn, pop, true);
          pop.classList.remove("hidden");
          modBtn.setAttribute("aria-expanded", "true");
        }
      };
    }
    document.getElementById("composer-model-close")?.addEventListener("click", () => closeComposerPopovers());
    document.getElementById("composer-model-backdrop")?.addEventListener("click", () => closeComposerPopovers());

    // @ Mention search input
    const atSearch = document.getElementById("at-mention-search");
    if (atSearch) {
      atSearch.oninput = () => {
        state.mentionQuery = atSearch.value.trim();
        renderAtMentionList();
      };
    }

    // Consolidated Settings popover trigger
    const setBtn = document.getElementById("composer-settings-btn");
    if (setBtn) {
      setBtn.onclick = (e) => {
        e.stopPropagation();
        const pop = document.getElementById("composer-settings-popover");
        const bd = document.getElementById("composer-settings-backdrop");
        const isOpen = pop && !pop.classList.contains("hidden");
        closeComposerPopovers(isOpen ? "" : "composer-settings-popover");
        if (!isOpen && pop) {
          renderSettingsPopover();
          if (isMobileViewport() && bd) bd.classList.remove("hidden");
          positionFloatingPopover(setBtn, pop, true);
          pop.classList.remove("hidden");
          setBtn.setAttribute("aria-expanded", "true");
        }
      };
    }
    document.getElementById("composer-settings-close")?.addEventListener("click", () => closeComposerPopovers());
    document.getElementById("composer-settings-backdrop")?.addEventListener("click", () => closeComposerPopovers());

    // Color Palette Picker trigger
    const palBtn = document.getElementById("composer-palette-btn");
    const palClear = document.getElementById("composer-palette-clear");
    if (palClear) {
      palClear.onclick = (e) => {
        e.stopPropagation();
        state.selectedPalette = null;
        updatePaletteTriggerUI();
        renderPaletteGrid();
        toast("已清除画面调色盘");
      };
    }
    if (palBtn) {
      palBtn.onclick = (e) => {
        e.stopPropagation();
        if (e.target.closest && e.target.closest("#composer-palette-clear")) return;
        const pop = document.getElementById("palette-popover");
        const bd = document.getElementById("palette-backdrop");
        const isOpen = pop && !pop.classList.contains("hidden");
        closeComposerPopovers(isOpen ? "" : "palette-popover");
        if (!isOpen && pop) {
          renderPaletteGrid();
          if (isMobileViewport() && bd) bd.classList.remove("hidden");
          positionFloatingPopover(palBtn, pop, true);
          pop.classList.remove("hidden");
        }
      };
    }
    document.getElementById("palette-close-btn")?.addEventListener("click", () => closeComposerPopovers());
    document.getElementById("palette-backdrop")?.addEventListener("click", () => closeComposerPopovers());

    document.querySelectorAll("#palette-tabs .palette-tab-btn").forEach((tb) => {
      tb.onclick = () => {
        state.paletteTab = tb.dataset.ptab || "all";
        document.querySelectorAll("#palette-tabs .palette-tab-btn").forEach((b) =>
          b.classList.toggle("active", b.dataset.ptab === state.paletteTab)
        );
        renderPaletteGrid();
      };
    });

    document.getElementById("palette-cancel-custom-btn")?.addEventListener("click", () => {
      document.getElementById("palette-creator-box")?.classList.add("hidden");
    });

    document.getElementById("palette-save-custom-btn")?.addEventListener("click", () => {
      const nameEl = document.getElementById("palette-custom-name");
      const name = (nameEl?.value || "").trim() || `自定义配色 ${state.customPalettes.length + 1}`;
      const swatches = Array.from(document.querySelectorAll("#palette-swatches-editor input[type='color']")).map((i) => i.value.toUpperCase());
      const custom = {
        id: `custom-${Date.now()}`,
        name,
        en: "Custom Palette",
        mood: `custom cohesive color palette dominated by ${swatches.join(", ")}`,
        colors: swatches,
        banner: `linear-gradient(135deg, ${swatches[0]} 0%, ${swatches[1]} 35%, ${swatches[2]} 68%, ${swatches[4] || swatches[3]} 100%)`,
        isCustom: true,
      };
      state.customPalettes.unshift(custom);
      saveCustomPalettes();
      state.selectedPalette = custom;
      if (nameEl) nameEl.value = "";
      document.getElementById("palette-creator-box")?.classList.add("hidden");
      updatePaletteTriggerUI();
      renderPaletteGrid();
      toast(`已保存并应用配色「${name}」`);
    });

    // Global click outside closes floating composer popovers
    document.addEventListener("click", (e) => {
      if (
        e.target.closest &&
        e.target.closest(
          "#composer-submode-popover, #composer-settings-popover, #palette-popover, #composer-model-popover, #at-mention-popover, #at-slot-popover, #slot-action-bubble, .media-slot-chip, #composer-submode-btn, #composer-settings-btn, #composer-palette-btn, #composer-model-btn"
        )
      ) {
        return;
      }
      closeComposerPopovers();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.pendingMentionSlot) {
        e.preventDefault();
        cancelPendingMentionSlot();
      }
    });

    // Portfolio filters
    document.querySelectorAll("#portfolio-cat-tabs .group-pill").forEach((btn) => {
      btn.onclick = () => {
        state.portfolioCat = btn.dataset.cat;
        document.querySelectorAll("#portfolio-cat-tabs .group-pill").forEach((b) =>
          b.classList.toggle("active", b.dataset.cat === state.portfolioCat)
        );
        loadPortfolio();
      };
    });
    document.getElementById("portfolio-search-input").oninput = (e) => {
      state.portfolioSearch = e.target.value.trim();
      clearTimeout(state.portfolioDebounce);
      state.portfolioDebounce = setTimeout(loadPortfolio, 220);
    };
  }

  function renderSubmodePopover() {
    const list = document.getElementById("composer-submode-list");
    if (!list) return;
    const supported = getSupportedModesForGroup(state.group);
    const allowed = supported.length ? supported : (CAP_GROUPS[state.group] || ["text2video"]);
    list.innerHTML = allowed
      .map((modeId) => {
        const meta = getModeBadgeMeta(modeId);
        const active = modeId === state.mode;
        return `
          <button type="button" class="submode-pop-item${active ? " active" : ""}" data-submode-id="${esc(modeId)}">
            <span class="submode-pop-ico" aria-hidden="true">${meta.icon}</span>
            <span class="submode-pop-copy">
              <span class="submode-pop-title">${esc(MODE_LABELS[modeId] || modeId)}</span>
              <span class="submode-pop-desc">${esc(MODE_HINTS[modeId] || "")}</span>
            </span>
            ${active ? `<span class="submode-pop-check" aria-hidden="true">${ico("check", "ui-ico-xs")}</span>` : ""}
          </button>
        `;
      })
      .join("");

    list.querySelectorAll("[data-submode-id]").forEach((btn) => {
      btn.onclick = () => {
        const mid = btn.dataset.submodeId;
        state.selectedTemplate = null;
        updateTemplateTriggerUI();
        closeComposerPopovers();
        switchMode(mid);
      };
    });
  }

  function updateSettingsSummaryPill() {
    const el = document.getElementById("composer-settings-summary");
    if (!el) return;
    const m = state.mode;
    const isVideo = ["text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend", "tvc"].includes(m);
    const isEdit = m === "image_edit" || m === "video_edit";
    const ratioLabel = isEdit || state.aspectRatio === "match_input" ? "跟随原素材" : state.aspectRatio;
    const resSuffix = isVideo && state.resolution ? ` · ${state.resolution}` : "";
    if (m === "ecommerce") {
      el.textContent = `${state.aspectRatio} · 模板`;
    } else if (isVideo) {
      el.textContent = `${ratioLabel} · ${state.durationSec}s${resSuffix}`;
    } else {
      el.textContent = state.negativePrompt ? `${ratioLabel} · 含反向词` : `${ratioLabel}`;
    }
  }

  function computeRatioIconDims(ratioId) {
    const found = ASPECT_RATIOS_ALL.find((r) => r.id === ratioId);
    if (found) return { w: found.w, h: found.h };
    const m = String(ratioId || "").match(/(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)/);
    if (!m) return { w: 16, h: 16 };
    const rw = parseFloat(m[1]) || 1;
    const rh = parseFloat(m[2]) || 1;
    if (rw >= rh) return { w: 20, h: Math.max(10, Math.round((20 * rh) / rw)) };
    return { w: Math.max(10, Math.round((20 * rw) / rh)), h: 20 };
  }

  function getModelConstrainedParams() {
    const m = state.mode;
    const curModel = getSelectedModelObject();
    const isVideo = ["text2video", "img2video", "first_last_frame", "ref2video", "video_edit", "video_extend", "tvc"].includes(m);
    const isEdit = m === "image_edit" || m === "video_edit";

    let ratioIds = m === "tvc" || m === "video_edit" ? ["16:9", "9:16"] : ASPECT_RATIOS_ALL.map((r) => r.id);
    if (curModel && Array.isArray(curModel.aspect_ratios) && curModel.aspect_ratios.length) {
      ratioIds = curModel.aspect_ratios.slice();
    }
    const ratios = ratioIds.map((id) => {
      const dims = computeRatioIconDims(id);
      return { id, label: id, w: dims.w, h: dims.h };
    });

    let durations = VIDEO_DURATIONS.slice();
    if (curModel && Array.isArray(curModel.durations) && curModel.durations.length) {
      durations = curModel.durations.map((d) => parseInt(d, 10)).filter((d) => Number.isFinite(d) && d > 0);
      if (!durations.length) durations = VIDEO_DURATIONS.slice();
    }

    let resolutions = [];
    if (isVideo && curModel && Array.isArray(curModel.resolutions) && curModel.resolutions.length) {
      resolutions = curModel.resolutions.map((r) => String(r).trim()).filter(Boolean);
    }

    const supportsNeg = curModel ? curModel.supports_negative_prompt !== false : m === "text2image";
    const showNeg = supportsNeg && (m === "text2image" || m === "image_edit" || m === "text2video");

    return { isVideo, isEdit, ratios, durations, resolutions, showNeg, curModel };
  }

  function syncStateToModelConstraints() {
    const { isVideo, isEdit, ratios, durations, resolutions } = getModelConstrainedParams();
    if (isEdit) {
      state.aspectRatio = "match_input";
    } else if (state.mode !== "ecommerce") {
      if (state.aspectRatio === "match_input" || (ratios.length && !ratios.some((r) => r.id === state.aspectRatio))) {
        state.aspectRatio = ratios[0] ? ratios[0].id : "16:9";
      }
    }
    if (isVideo && durations.length && !durations.includes(state.durationSec)) {
      state.durationSec = durations[0];
    }
    if (isVideo && resolutions.length) {
      if (!resolutions.includes(state.resolution)) {
        state.resolution = resolutions.includes("720p") ? "720p" : resolutions[0];
      }
    } else {
      state.resolution = "";
    }
    updateSettingsSummaryPill();
  }

  function renderSettingsPopover() {
    const body = document.getElementById("composer-settings-body");
    const sub = document.getElementById("settings-popover-sub");
    if (!body) return;

    const m = state.mode;
    const { isVideo, isEdit, ratios, durations, resolutions, showNeg, curModel } = getModelConstrainedParams();

    if (isEdit) {
      state.aspectRatio = "match_input";
    } else if (m !== "ecommerce" && ratios.length && !ratios.some((r) => r.id === state.aspectRatio)) {
      state.aspectRatio = ratios[0].id;
    }
    if (isVideo && durations.length && !durations.includes(state.durationSec)) {
      state.durationSec = durations[0];
    }
    if (isVideo && resolutions.length && !resolutions.includes(state.resolution)) {
      state.resolution = resolutions.includes("720p") ? "720p" : resolutions[0];
    } else if (!isVideo || !resolutions.length) {
      state.resolution = "";
    }

    if (sub) {
      const lbl = state.selectedTemplate ? state.selectedTemplate.name : (MODE_LABELS[m] || m);
      sub.textContent = curModel ? `${lbl} · ${curModel.model_name}` : `${lbl} · 参数配置`;
    }

    const markets = state.presets?.ecommerce?.markets || [];
    const marketSectionHtml =
      m === "ecommerce" && markets.length
        ? `
          <div class="settings-section">
            <div class="settings-section-label">目标市场与区域风格</div>
            <div class="duration-pills" style="flex-wrap:wrap;">
              ${markets
                .map(
                  (mk) =>
                    `<button type="button" class="duration-pill${state.marketId === mk.id ? " active" : ""}" data-market-id="${esc(mk.id)}">${esc(mk.name.split(" ")[0])}</button>`
                )
                .join("")}
            </div>
          </div>
        `
        : "";

    const ratioSectionHtml =
      m === "ecommerce"
        ? `<div class="settings-section"><div class="muted-text">当前模板画幅已锁定为 <strong class="mono-num">${esc(state.aspectRatio)}</strong>，可点击上方模板按钮切换其他规格。</div></div>`
        : isEdit
          ? `<div class="settings-section"><div class="settings-section-label">画幅比例</div><div class="settings-lock-note">编辑模式已自动锁定为 <strong>跟随原素材比例</strong>，生成结果将自动匹配输入${m === "video_edit" ? "视频" : "图片"}的原始宽高比，避免画面被裁切变形。</div></div>`
          : `
            <div class="settings-section">
              <div class="settings-section-label">画幅比例</div>
              <div class="ratio-grid">
                ${ratios
                  .map(
                    (r) => `
                    <button type="button" class="ratio-chip${state.aspectRatio === r.id ? " active" : ""}" data-ratio="${esc(r.id)}">
                      <span class="ratio-frame-ico" style="width:${r.w}px;height:${r.h}px;"></span>
                      <span class="ratio-chip-txt">${esc(r.label)}</span>
                    </button>
                  `
                  )
                  .join("")}
              </div>
            </div>
          `;

    const resolutionSectionHtml =
      isVideo && resolutions.length
        ? `
          <div class="settings-section">
            <div class="settings-section-head">
              <span class="settings-section-label">视频分辨率</span>
              <span class="mono-num settings-val-badge" id="settings-res-badge">${esc(state.resolution)}</span>
            </div>
            <div class="duration-pills">
              ${resolutions
                .map(
                  (r) => `<button type="button" class="duration-pill${state.resolution === r ? " active" : ""}" data-res="${esc(r)}">${esc(r.toUpperCase())}</button>`
                )
                .join("")}
            </div>
          </div>
        `
        : "";

    const durationSectionHtml = isVideo
      ? `
        <div class="settings-section">
          <div class="settings-section-head">
            <span class="settings-section-label">生成时长</span>
            <span class="mono-num settings-val-badge" id="settings-dur-badge">${state.durationSec}s</span>
          </div>
          <div class="duration-pills">
            ${durations
              .map(
                (d) => `<button type="button" class="duration-pill${state.durationSec === d ? " active" : ""}" data-dur="${d}">${d}s</button>`
              )
              .join("")}
          </div>
        </div>
      `
      : "";

    const negSectionHtml = showNeg
      ? `
          <div class="settings-section">
            <div class="settings-section-label">反向提示词（可选）</div>
            <input type="text" id="settings-neg-input" class="glass-input" value="${esc(state.negativePrompt)}" placeholder="例：模糊、低清晰度、水印、畸形手指" />
          </div>
        `
      : "";

    body.innerHTML = `${marketSectionHtml}${ratioSectionHtml}${resolutionSectionHtml}${durationSectionHtml}${negSectionHtml}`;

    body.querySelectorAll("[data-market-id]").forEach((btn) => {
      btn.onclick = () => {
        state.marketId = btn.dataset.marketId;
        body.querySelectorAll("[data-market-id]").forEach((b) => b.classList.toggle("active", b === btn));
        const hid = document.querySelector('#studio-form input[name="market_id"]');
        if (hid) hid.value = state.marketId;
      };
    });

    body.querySelectorAll("[data-ratio]").forEach((btn) => {
      btn.onclick = () => {
        state.aspectRatio = btn.dataset.ratio;
        body.querySelectorAll("[data-ratio]").forEach((b) => b.classList.toggle("active", b === btn));
        const formRatio = document.querySelector('#studio-form select[name="aspect_ratio"], #studio-form input[name="aspect_ratio"]');
        if (formRatio) formRatio.value = state.aspectRatio;
        updateSettingsSummaryPill();
      };
    });

    body.querySelectorAll("[data-res]").forEach((btn) => {
      btn.onclick = () => {
        state.resolution = btn.dataset.res;
        body.querySelectorAll("[data-res]").forEach((b) => b.classList.toggle("active", b === btn));
        const resBadge = document.getElementById("settings-res-badge");
        if (resBadge) resBadge.textContent = state.resolution;
        updateSettingsSummaryPill();
      };
    });

    body.querySelectorAll("[data-dur]").forEach((btn) => {
      btn.onclick = () => {
        state.durationSec = parseInt(btn.dataset.dur, 10) || 5;
        body.querySelectorAll("[data-dur]").forEach((b) => b.classList.toggle("active", b === btn));
        const valBadge = document.getElementById("settings-dur-badge");
        if (valBadge) valBadge.textContent = `${state.durationSec}s`;
        updateSettingsSummaryPill();
      };
    });

    const negInput = document.getElementById("settings-neg-input");
    if (negInput) {
      negInput.oninput = () => {
        state.negativePrompt = negInput.value;
        updateSettingsSummaryPill();
      };
    }
  }

  function updatePaletteTriggerUI() {
    const btn = document.getElementById("composer-palette-btn");
    const lbl = document.getElementById("composer-palette-label");
    const clr = document.getElementById("composer-palette-clear");
    if (!btn || !lbl) return;

    const pal = state.selectedPalette;
    if (pal) {
      btn.classList.add("has-palette");
      btn.style.background = pal.banner;
      lbl.textContent = pal.name;
      if (clr) clr.classList.remove("hidden");
    } else {
      btn.classList.remove("has-palette");
      btn.style.background = "";
      lbl.textContent = "调色盘";
      if (clr) clr.classList.add("hidden");
    }
  }

  function renderPaletteCardHtml(pal, isActive) {
    const swatchesHtml = (pal.colors || [])
      .map((hex) => `<span class="palette-swatch-cell" style="background:${esc(hex)};" title="${esc(hex)}"></span>`)
      .join("");
    return `
      <div class="palette-card${isActive ? " active" : ""}" data-pal-id="${esc(pal.id)}" role="button" tabindex="0">
        <div class="palette-card-banner" style="background:${esc(pal.banner)};">
          ${isActive ? `<span class="palette-selected-badge">${ico("check", "ui-ico-xs")} 已选</span>` : ""}
          ${pal.isCustom ? `<button type="button" class="palette-del-btn" data-del-pal="${esc(pal.id)}" title="删除自定义配色">${ico("close", "ui-ico-xs")}</button>` : ""}
        </div>
        <div class="palette-card-swatches">${swatchesHtml}</div>
        <div class="palette-card-title">${esc(pal.name)}</div>
      </div>
    `;
  }

  function renderPaletteGrid() {
    const body = document.getElementById("palette-grid-body");
    if (!body) return;
    const activeId = state.selectedPalette ? state.selectedPalette.id : "";

    const addCardHtml = `
      <button type="button" id="palette-open-creator-btn" class="palette-add-card">
        <span class="palette-add-plus">${ico("plus")}</span>
        <span>新增配色方案</span>
      </button>
    `;

    if (state.paletteTab === "mine") {
      body.innerHTML = `
        <div class="palette-section-title">我的配色 (${state.customPalettes.length})</div>
        <div class="palette-card-grid">
          ${addCardHtml}
          ${state.customPalettes.map((p) => renderPaletteCardHtml(p, p.id === activeId)).join("")}
        </div>
      `;
    } else {
      const myBlock = state.customPalettes.length
        ? `
          <div class="palette-section-title">我的配色 (${state.customPalettes.length})</div>
          <div class="palette-card-grid" style="margin-bottom:16px;">
            ${addCardHtml}
            ${state.customPalettes.map((p) => renderPaletteCardHtml(p, p.id === activeId)).join("")}
          </div>
        `
        : `
          <div class="palette-section-title">我的配色 (0)</div>
          <div class="palette-card-grid" style="margin-bottom:16px;">${addCardHtml}</div>
        `;

      body.innerHTML = `
        ${myBlock}
        <div class="palette-section-title">推荐配色</div>
        <div class="palette-card-grid">
          ${PRESET_PALETTES.map((p) => renderPaletteCardHtml(p, p.id === activeId)).join("")}
        </div>
      `;
    }

    document.getElementById("palette-open-creator-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      document.getElementById("palette-creator-box")?.classList.remove("hidden");
      document.getElementById("palette-custom-name")?.focus();
    });

    const allPals = [...state.customPalettes, ...PRESET_PALETTES];
    body.querySelectorAll(".palette-card").forEach((card) => {
      card.onclick = (e) => {
        const delBtn = e.target.closest("[data-del-pal]");
        if (delBtn) {
          e.stopPropagation();
          const delId = delBtn.dataset.delPal;
          state.customPalettes = state.customPalettes.filter((p) => p.id !== delId);
          saveCustomPalettes();
          if (state.selectedPalette && state.selectedPalette.id === delId) {
            state.selectedPalette = null;
            updatePaletteTriggerUI();
          }
          renderPaletteGrid();
          toast("已删除自定义配色");
          return;
        }
        const pid = card.dataset.palId;
        const found = allPals.find((p) => p.id === pid);
        if (!found) return;
        if (state.selectedPalette && state.selectedPalette.id === pid) {
          state.selectedPalette = null;
          toast("已取消调色盘");
        } else {
          state.selectedPalette = found;
          toast(`已应用调色盘「${found.name}」`);
        }
        updatePaletteTriggerUI();
        renderPaletteGrid();
        closeComposerPopovers();
      };
    });
  }

  function openDrawer() {
    document.getElementById("session-drawer-backdrop").classList.remove("hidden");
  }

  function closeDrawer() {
    document.getElementById("session-drawer-backdrop").classList.add("hidden");
  }

  function openHistoryModal() {
    const modal = document.getElementById("history-center-modal");
    if (!modal) return;
    const searchEl = document.getElementById("history-modal-search");
    if (searchEl) searchEl.value = "";
    renderHistoryModalList("");
    modal.classList.remove("hidden");
    setTimeout(() => searchEl?.focus(), 40);
  }

  function closeHistoryModal() {
    const modal = document.getElementById("history-center-modal");
    if (modal) modal.classList.add("hidden");
  }

  function isNearBottom(threshold = 180) {
    const doc = document.documentElement;
    return doc.scrollHeight - (window.scrollY + window.innerHeight) <= threshold;
  }

  function scrollToLatest(behavior = "smooth") {
    const applyScroll = (mode) => {
      const doc = document.documentElement;
      const targetTop = Math.max(0, doc.scrollHeight - window.innerHeight);
      window.scrollTo({ top: targetTop, behavior: mode });
      updateScrollLatestBtn();
      window.AIVeo3Main?.syncTopBar?.();
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        applyScroll(behavior);
        if (behavior === "instant" || behavior === "auto") {
          setTimeout(() => {
            if (!isNearBottom(36)) applyScroll("instant");
          }, 120);
        }
      });
    });
  }

  function updateScrollLatestBtn() {
    const btn = document.getElementById("scroll-latest-btn");
    const studioView = document.getElementById("studio-view");
    if (!btn || !studioView || studioView.classList.contains("hidden")) {
      if (btn) btn.classList.add("hidden");
      return;
    }
    const scrollable = document.documentElement.scrollHeight > window.innerHeight + 120;
    btn.classList.toggle("hidden", !scrollable || isNearBottom(200));
  }

  function syncComposerClearance() {
    const dock = document.getElementById("morph-composer");
    if (!dock) return;
    const h = Math.ceil(dock.getBoundingClientRect().height || 88);
    const clearance = h + 64;
    document.documentElement.style.setProperty("--composer-clearance", `${clearance}px`);
  }

  function initComposerClearanceObserver() {
    const dock = document.getElementById("morph-composer");
    if (!dock) return;
    syncComposerClearance();
    if (window.ResizeObserver) {
      if (state.composerObserver) state.composerObserver.disconnect();
      state.composerObserver = new ResizeObserver(() => {
        const wasNear = isNearBottom(140);
        syncComposerClearance();
        if (wasNear && state.messages.length > 0) {
          scrollToLatest("instant");
        }
      });
      state.composerObserver.observe(dock);
    }
    window.addEventListener("resize", syncComposerClearance, { passive: true });
    window.addEventListener("scroll", updateScrollLatestBtn, { passive: true });
    const latestBtn = document.getElementById("scroll-latest-btn");
    if (latestBtn) latestBtn.onclick = () => scrollToLatest("smooth");
  }

  function resetComposerIdleTimer() {
    if (state.composerIdleTimer) clearTimeout(state.composerIdleTimer);
    if (state.composerExpanded && !isMobileViewport()) {
      state.composerIdleTimer = setTimeout(() => {
        const hasUploads = Object.keys(state.uploadedAssets || {}).length > 0;
        if (!hasUploads && state.mode !== "tvc" && state.mode !== "ecommerce") {
          collapseComposer();
        }
      }, 60000);
    }
  }

  function expandComposer(focusInput = true) {
    const dock = document.getElementById("morph-composer");
    const shell = document.getElementById("composer-shell");
    const pillRow = document.getElementById("composer-pill-row");
    const panel = document.getElementById("composer-expanded-panel");
    const quickInp = document.getElementById("composer-quick-input");
    if (!shell || !panel || !pillRow) return;
    state.composerExpanded = true;
    if (dock) dock.setAttribute("data-expanded", "true");
    shell.classList.remove("composer-collapsed");
    shell.classList.add("composer-expanded");
    pillRow.classList.add("hidden");
    panel.classList.remove("hidden");
    const ta = document.querySelector('#studio-form textarea[name="prompt"]');
    if (quickInp && ta && quickInp.value && !ta.value) {
      ta.value = quickInp.value;
    }
    resetComposerIdleTimer();
    syncComposerClearance();
    if (focusInput && ta) {
      setTimeout(() => ta.focus(), 25);
    }
  }

  function collapseComposer() {
    if (state.composerIdleTimer) clearTimeout(state.composerIdleTimer);
    closeComposerPopovers();
    const dock = document.getElementById("morph-composer");
    const shell = document.getElementById("composer-shell");
    const pillRow = document.getElementById("composer-pill-row");
    const panel = document.getElementById("composer-expanded-panel");
    const quickInp = document.getElementById("composer-quick-input");
    if (!shell || !panel || !pillRow) return;
    const ta = document.querySelector('#studio-form textarea[name="prompt"]');
    if (quickInp && ta) quickInp.value = ta.value;
    if (window.AIVeo3UI) window.AIVeo3UI.closeAllSelects();
    state.composerExpanded = false;
    if (dock) dock.setAttribute("data-expanded", "false");
    shell.classList.add("composer-collapsed");
    shell.classList.remove("composer-expanded");
    panel.classList.add("hidden");
    pillRow.classList.remove("hidden");
    syncComposerClearance();
  }

  function bindExpandedTextareaKeydown() {
    const ta = document.querySelector('#studio-form textarea[name="prompt"]');
    if (!ta || ta.dataset.enterBound === "1") return;
    ta.dataset.enterBound = "1";
    ta.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (state.mentionOpen && e.key === "Escape") {
        e.preventDefault();
        closeComposerPopovers();
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        if (state.mentionOpen) {
          const firstItem = document.querySelector("#at-mention-body .at-mention-item");
          if (firstItem) {
            e.preventDefault();
            firstItem.click();
            return;
          }
        }
        e.preventDefault();
        document.getElementById("studio-form")?.requestSubmit();
      }
    });
    ta.addEventListener("input", () => handlePromptMentionInput(ta));
    ta.addEventListener("scroll", () => syncPromptHighlightScroll(ta));
    renderPromptMentionHighlights(ta);
  }

  async function openAtMentionPopover(anchorEl, query) {
    const pop = document.getElementById("at-mention-popover");
    const searchEl = document.getElementById("at-mention-search");
    if (!pop) return;
    state.mentionOpen = true;
    state.mentionQuery = query || "";
    if (searchEl && searchEl.value !== state.mentionQuery) {
      searchEl.value = state.mentionQuery;
    }
    renderAtMentionList();
    positionFloatingPopover(anchorEl, pop, false);
    pop.classList.remove("hidden");

    if (!state.mentionLibrary.length) {
      try {
        const res = await cachedRequest("/api/media/library?limit=60", { ttlMs: 30000 });
        state.mentionLibrary = res.items || [];
        if (state.mentionOpen) renderAtMentionList();
      } catch (_e) {}
    }
  }

  function getTargetSlotsForMode(mode) {
    const m = mode || state.mode;
    if (m === "text2image") {
      return [
        { key: "ref_image_1", label: "主参考图（AI反推提示词）", accept: "image" },
        { key: "__extra_ref__", label: "追加多图参考（按序编号）", accept: "image" },
      ];
    }
    if (m === "ref2image") {
      return [
        { key: "ref_image_1", label: "主参考图", accept: "image" },
        { key: "extra_ref_image", label: "辅参考图", accept: "image" },
        { key: "__extra_ref__", label: "追加多图参考（按序编号）", accept: "image" },
      ];
    }
    if (m === "image_edit") {
      return [
        { key: "source_media_id", label: "待编辑源图片", accept: "image" },
        { key: "extra_ref_image", label: "融合参考图", accept: "image" },
        { key: "__extra_ref__", label: "追加多图参考（按序编号）", accept: "image" },
      ];
    }
    if (m === "ecommerce") {
      return [
        { key: "product_image_id", label: "主体图片", accept: "image" },
        { key: "model_image_id", label: "模特参考", accept: "image" },
        { key: "composition_ref_id", label: "构图参考", accept: "image" },
      ];
    }
    if (m === "img2video") {
      return [{ key: "first_frame", label: "首帧图片", accept: "image" }];
    }
    if (m === "first_last_frame") {
      return [
        { key: "ref_image_1", label: "首帧图片", accept: "image" },
        { key: "last_frame_media_id", label: "尾帧图片", accept: "image" },
      ];
    }
    if (m === "ref2video") {
      return [
        { key: "ref_image_1", label: "参考图 / 主体", accept: "image" },
        { key: "source_media_id", label: "参考视频", accept: "video" },
        { key: "__extra_ref__", label: "追加多图参考（按序编号）", accept: "image" },
      ];
    }
    if (m === "video_extend") {
      return [{ key: "source_media_id", label: "待续写源视频", accept: "video" }];
    }
    if (m === "video_edit") {
      return [
        { key: "source_media_id", label: "待编辑源视频", accept: "video" },
        { key: "last_frame_media_id", label: "尾帧参考图", accept: "image" },
      ];
    }
    if (m === "tvc") {
      return [
        { key: "product_image_id", label: "产品主图", accept: "image" },
        { key: "spokesperson_image_id", label: "代言人/模特", accept: "image" },
        { key: "scene_image_id", label: "场景参考", accept: "image" },
      ];
    }
    return [];
  }

  function getAllowedMentionTypesForMode(mode) {
    const slots = getTargetSlotsForMode(mode);
    return Array.from(new Set(slots.map((s) => s.accept)));
  }

  function formatTruncatedFilename(name, maxLen = 12) {
    const clean = String(name || "asset").trim().replace(/\s+/g, "_");
    if (clean.length <= maxLen) return clean;
    return `${clean.slice(0, Math.max(4, maxLen - 3))}...`;
  }

  function buildMentionTag(media, orderIdx) {
    const shortName = formatTruncatedFilename(media.filename || (media.id ? media.id.slice(0, 8) : "asset"), 12);
    return `@#${orderIdx}_${shortName}`;
  }

  function syncPromptHighlightScroll(ta) {
    if (!ta) return;
    const backdrop = ta.closest(".composer-prompt-wrap")?.querySelector(".composer-prompt-backdrop");
    if (!backdrop) return;
    backdrop.scrollTop = ta.scrollTop;
    backdrop.scrollLeft = ta.scrollLeft;
  }

  function renderPromptMentionHighlights(ta) {
    const target = ta || document.querySelector('#studio-form textarea[name="prompt"]');
    if (!target) return;
    const backdrop = target.closest(".composer-prompt-wrap")?.querySelector(".composer-prompt-backdrop");
    if (!backdrop) return;
    const text = target.value || "";
    if (!text) {
      backdrop.innerHTML = "";
      return;
    }
    const tags = (state.mentionedMedia || [])
      .filter((m) => m && m.refTag)
      .sort((a, b) => b.refTag.length - a.refTag.length);

    const safeEnd = text.endsWith("\n") ? text + " " : text;
    if (!tags.length) {
      backdrop.textContent = safeEnd;
      syncPromptHighlightScroll(target);
      return;
    }

    const tagMap = new Map();
    tags.forEach((m) => {
      if (!tagMap.has(m.refTag)) tagMap.set(m.refTag, m.media_type === "video" ? "video" : "image");
    });
    const escapedPattern = Array.from(tagMap.keys())
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    const re = new RegExp(`(${escapedPattern})`, "g");
    const html = safeEnd
      .split(re)
      .map((part, idx) => {
        if (idx % 2 === 1 && tagMap.has(part)) {
          const kind = tagMap.get(part);
          return `<mark class="prompt-mention-tag prompt-mention-tag--${kind}">${esc(part)}</mark>`;
        }
        return esc(part);
      })
      .join("");
    backdrop.innerHTML = html;
    syncPromptHighlightScroll(target);
  }

  function reconcileMentionsFromTextarea(ta) {
    if (!ta || !state.mentionedMedia.length) return;
    const text = ta.value || "";
    const kept = [];
    let changed = false;
    state.mentionedMedia.forEach((item) => {
      if (item.refTag && text.includes(item.refTag)) {
        kept.push(item);
      } else {
        changed = true;
        if (item.boundSlotKey && item.boundSlotKey !== "__extra_ref__") {
          if (state.uploadedAssets[item.boundSlotKey]?.id === item.id) {
            delete state.uploadedAssets[item.boundSlotKey];
          }
        }
      }
    });
    if (changed) {
      state.mentionedMedia = kept;
      renderMediaStripForMode();
      if (state.mentionOpen) renderAtMentionList();
    }
  }

  function cancelPendingMentionSlot() {
    const pending = state.pendingMentionSlot;
    state.pendingMentionSlot = null;
    document.getElementById("at-slot-popover")?.classList.add("hidden");
    if (!pending) return;
    const ta = document.querySelector('#studio-form textarea[name="prompt"]');
    if (ta && pending.insertedText) {
      const val = ta.value;
      const start = pending.insertStart;
      if (start >= 0 && val.slice(start, start + pending.insertedText.length) === pending.insertedText) {
        ta.value = val.slice(0, start) + val.slice(start + pending.insertedText.length);
        ta.setSelectionRange(start, start);
      } else {
        const lastIdx = val.lastIndexOf(pending.insertedText);
        if (lastIdx >= 0) {
          ta.value = val.slice(0, lastIdx) + val.slice(lastIdx + pending.insertedText.length);
          ta.setSelectionRange(lastIdx, lastIdx);
        }
      }
      renderPromptMentionHighlights(ta);
      ta.focus();
    }
  }

  function commitPendingMentionSlot(slotKey) {
    const pending = state.pendingMentionSlot;
    state.pendingMentionSlot = null;
    document.getElementById("at-slot-popover")?.classList.add("hidden");
    if (!pending) return;

    const { media, refTag, refIndex, insertEnd } = pending;
    const existingIdx = state.mentionedMedia.findIndex((m) => m.id === media.id);
    if (existingIdx >= 0) {
      state.mentionedMedia[existingIdx].boundSlotKey = slotKey;
    } else {
      state.mentionedMedia.push({ ...media, refTag, refIndex, boundSlotKey: slotKey });
    }

    if (slotKey && slotKey !== "__extra_ref__") {
      state.uploadedAssets[slotKey] = media;
      if (slotKey === "source_media_id" && (state.mode === "image_edit" || state.mode === "video_edit")) {
        state.editTargetMedia = media;
        delete state.uploadedAssets.mask_media_id;
      }
    }

    renderMediaStripForMode();
    const ta = document.querySelector('#studio-form textarea[name="prompt"]');
    if (ta) {
      const pos = Math.min(insertEnd, ta.value.length);
      ta.setSelectionRange(pos, pos);
      renderPromptMentionHighlights(ta);
      ta.focus();
    }
  }

  function openAtSlotPopover(pendingInfo, anchorEl) {
    const pop = document.getElementById("at-slot-popover");
    const listEl = document.getElementById("at-slot-list");
    const subEl = document.getElementById("at-slot-sub");
    const closeBtn = document.getElementById("at-slot-close-btn");
    if (!pop || !listEl) {
      commitPendingMentionSlot("__extra_ref__");
      return;
    }

    const matchingSlots = getTargetSlotsForMode(state.mode).filter((s) => s.accept === pendingInfo.media.media_type);
    if (!matchingSlots.length) {
      cancelPendingMentionSlot();
      toast("当前模式不支持该类型的素材引用", true);
      return;
    }

    if (subEl) {
      const fname = formatTruncatedFilename(pendingInfo.media.filename || pendingInfo.media.id.slice(0, 8), 18);
      subEl.textContent = `素材「${fname}」(${pendingInfo.refTag}) → 请选择目标参数位`;
    }

    listEl.innerHTML = matchingSlots
      .map((s) => {
        const cur = s.key !== "__extra_ref__" ? state.uploadedAssets[s.key] : null;
        const statusHtml = cur
          ? `<span class="at-slot-status occupied">替换: ${esc(formatTruncatedFilename(cur.filename || "已有素材", 10))}</span>`
          : `<span class="at-slot-status">点击填充</span>`;
        return `
          <button type="button" class="at-slot-btn" data-slot-key="${esc(s.key)}">
            <span class="at-slot-btn-label">${esc(s.label)}</span>
            ${statusHtml}
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-slot-key]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        commitPendingMentionSlot(btn.dataset.slotKey);
      };
    });

    if (closeBtn) {
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        cancelPendingMentionSlot();
      };
    }

    positionFloatingPopover(anchorEl, pop, false);
    pop.classList.remove("hidden");
  }

  function handlePromptMentionInput(ta) {
    reconcileMentionsFromTextarea(ta);
    renderPromptMentionHighlights(ta);
    const pos = ta.selectionStart || 0;
    const before = ta.value.slice(0, pos);
    const match = before.match(/(?:^|\s)@([^\s@]{0,24})$/);
    if (!match) {
      if (state.mentionOpen) {
        document.getElementById("at-mention-popover")?.classList.add("hidden");
        state.mentionOpen = false;
      }
      return;
    }
    // Avoid re-opening when cursor sits right inside an already committed @#N_... token
    const candidate = `@${match[1]}`;
    if (state.mentionedMedia.some((m) => m.refTag === candidate)) {
      return;
    }
    state.mentionStartIdx = pos - match[1].length - 1;
    openAtMentionPopover(ta, match[1]);
  }

  function addMentionedMedia(media) {
    const ta = document.querySelector('#studio-form textarea[name="prompt"]');
    const existing = state.mentionedMedia.find((m) => m.id === media.id);
    let refIndex;
    let refTag;
    if (existing) {
      refIndex = existing.refIndex;
      refTag = existing.refTag;
    } else {
      const usedNums = new Set(state.mentionedMedia.map((m) => m.refIndex));
      refIndex = 1;
      while (usedNums.has(refIndex)) refIndex += 1;
      refTag = buildMentionTag(media, refIndex);
    }

    let insertStart = 0;
    let insertEnd = 0;
    const insertedText = `${refTag} `;
    if (ta) {
      const pos = ta.selectionStart || ta.value.length;
      const start = state.mentionStartIdx >= 0 ? state.mentionStartIdx : pos;
      insertStart = start;
      const before = ta.value.slice(0, start);
      const after = ta.value.slice(pos);
      ta.value = `${before}${insertedText}${after}`;
      insertEnd = before.length + insertedText.length;
      ta.setSelectionRange(insertEnd, insertEnd);
    }

    state.mentionOpen = false;
    state.mentionStartIdx = -1;
    document.getElementById("at-mention-popover")?.classList.add("hidden");

    state.pendingMentionSlot = {
      media,
      refTag,
      refIndex,
      insertStart,
      insertEnd,
      insertedText,
    };
    openAtSlotPopover(state.pendingMentionSlot, ta || document.getElementById("morph-composer"));
  }

  function renderAtMentionList() {
    const body = document.getElementById("at-mention-body");
    if (!body) return;
    const q = (state.mentionQuery || "").toLowerCase();
    const allowedTypes = getAllowedMentionTypesForMode(state.mode);

    if (!allowedTypes.length) {
      body.innerHTML = `<div class="muted-text" style="padding:18px 12px;text-align:center;font-size:12px;">当前「${esc(MODE_LABELS[state.mode] || state.mode)}」模式无需引用外部素材，请切换至图生视频 / 参考图等模式后再使用 @ 引用</div>`;
      return;
    }

    const poolMap = new Map();
    Object.values(state.uploadedAssets || {}).forEach((m) => {
      if (m && m.id && allowedTypes.includes(m.media_type)) poolMap.set(m.id, { ...m, _inComposer: true });
    });
    (state.mentionLibrary || []).forEach((m) => {
      if (m && m.id && allowedTypes.includes(m.media_type) && !poolMap.has(m.id)) poolMap.set(m.id, m);
    });
    const allItems = Array.from(poolMap.values()).filter((m) => {
      if (!q) return true;
      return `${m.filename || ""} ${m.media_type || ""} ${m.asset_source || ""}`.toLowerCase().includes(q);
    });

    const alreadyIds = new Set(state.mentionedMedia.map((m) => m.id));
    const cited = state.mentionedMedia.filter(
      (m) => allowedTypes.includes(m.media_type) && (!q || `${m.filename || ""} ${m.refTag}`.toLowerCase().includes(q))
    );
    const images = allItems.filter((m) => !alreadyIds.has(m.id) && m.media_type === "image");
    const videos = allItems.filter((m) => !alreadyIds.has(m.id) && m.media_type === "video");

    const renderRow = (m, badgeText = "") => {
      const thumb = m.thumb_url || m.file_url;
      const displayName = formatTruncatedFilename(m.filename || m.id.slice(0, 8), 22);
      return `
        <button type="button" class="at-mention-item" data-mention-id="${esc(m.id)}" title="${esc(m.filename || m.id)}">
          <span class="at-mention-thumb">
            ${thumb ? `<img src="${mediaUrlWithAuth(thumb)}" alt="" loading="lazy" />` : ico(m.media_type === "video" ? "video" : "image", "ui-ico-xs")}
          </span>
          <span class="at-mention-copy">
            <span class="at-mention-name">${esc(displayName)}</span>
            <span class="at-mention-sub">${esc(m.asset_source === "attachment" ? "上传附件" : m.media_type === "video" ? "视频作品" : "图片作品")}</span>
          </span>
          ${badgeText ? `<span class="at-mention-badge">${esc(badgeText)}</span>` : ""}
        </button>
      `;
    };

    const sections = [];
    if (cited.length) {
      sections.push(`<div class="at-mention-group-label">已引用</div>${cited.map((m) => renderRow(m, m.refTag)).join("")}`);
    }
    if (images.length && allowedTypes.includes("image")) {
      sections.push(`<div class="at-mention-group-label">素材引用 · 图片</div>${images.slice(0, 12).map((m) => renderRow(m)).join("")}`);
    }
    if (videos.length && allowedTypes.includes("video")) {
      sections.push(`<div class="at-mention-group-label">素材引用 · 视频</div>${videos.slice(0, 8).map((m) => renderRow(m)).join("")}`);
    }

    const typeHint = allowedTypes.includes("video") && !allowedTypes.includes("image") ? "视频" : allowedTypes.includes("image") && !allowedTypes.includes("video") ? "图片" : "图片/视频";
    body.innerHTML = sections.length
      ? sections.join("")
      : `<div class="muted-text" style="padding:18px 12px;text-align:center;font-size:12px;">当前模式仅支持引用${typeHint}素材，暂无可用项目</div>`;

    body.querySelectorAll("[data-mention-id]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const mid = btn.dataset.mentionId;
        const found = poolMap.get(mid) || state.mentionedMedia.find((x) => x.id === mid);
        if (found) addMentionedMedia(found);
      };
    });
  }

  function initComposerInteractions() {
    const dock = document.getElementById("morph-composer");
    const quickInp = document.getElementById("composer-quick-input");
    const pillBadge = document.getElementById("pill-mode-badge");
    const pillAttach = document.getElementById("pill-expand-attach-btn");
    const pillSubmit = document.getElementById("pill-quick-submit-btn");

    if (quickInp) {
      quickInp.addEventListener("focus", () => expandComposer(true));
      quickInp.addEventListener("keydown", (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") {
          e.preventDefault();
          expandComposer(false);
          const ta = document.querySelector('#studio-form textarea[name="prompt"]');
          if (ta && quickInp.value.trim()) ta.value = quickInp.value.trim();
          document.getElementById("studio-form")?.requestSubmit();
        }
      });
    }
    if (pillBadge) pillBadge.onclick = () => expandComposer(true);
    if (pillAttach) pillAttach.onclick = () => expandComposer(false);
    if (pillSubmit) {
      pillSubmit.onclick = () => {
        expandComposer(false);
        const ta = document.querySelector('#studio-form textarea[name="prompt"]');
        if (ta && quickInp && quickInp.value.trim()) ta.value = quickInp.value.trim();
        document.getElementById("studio-form")?.requestSubmit();
      };
    }

    if (dock) {
      ["input", "keydown", "pointerdown", "focusin"].forEach((evt) => {
        dock.addEventListener(evt, resetComposerIdleTimer, { passive: true });
      });
    }

    document.addEventListener("mousedown", (e) => {
      if (!state.composerExpanded || isMobileViewport()) return;
      if (dock && dock.contains(e.target)) return;
      if (
        e.target.closest &&
        e.target.closest(
          ".modal-backdrop, .history-center-backdrop, .drawer-backdrop, .composer-popover, .glass-select-portal, .sheet-backdrop"
        )
      ) {
        return;
      }
      const hasUploads = Object.keys(state.uploadedAssets || {}).length > 0;
      if (!hasUploads && state.mode !== "tvc" && state.mode !== "ecommerce") {
        collapseComposer();
      }
    });
  }

  function renderCapabilityGroups() {
    document.querySelectorAll("#cap-group-tabs .domain-rail-btn").forEach((btn) => {
      const grp = btn.dataset.group;
      btn.classList.remove("hidden");
      btn.classList.toggle("active", grp === state.group);
    });
    const meta = getModeBadgeMeta(state.mode);
    const subIco = document.getElementById("composer-submode-icon");
    const subLbl = document.getElementById("composer-submode-label");
    if (subIco) subIco.innerHTML = meta.icon;
    if (subLbl) subLbl.textContent = MODE_LABELS[state.mode] || state.mode;
    ["composer-template-btn", "composer-palette-btn", "composer-settings-btn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.remove("hidden");
    });
    const submitBtn = document.getElementById("studio-submit-btn");
    if (submitBtn && !submitBtn.disabled) {
      submitBtn.innerHTML = `${ico("sparkles", "ui-ico-sm")}<span>开始生成</span>`;
    }
  }

  function updateModelTriggerLabel(loading = false) {
    const lbl = document.getElementById("composer-model-label");
    const modBtn = document.getElementById("composer-model-btn");
    if (!lbl) return;
    if (modBtn) {
      modBtn.classList.remove("is-auto-routed");
      const chev = modBtn.querySelector(".ctl-chevron");
      if (chev) chev.style.display = "";
    }
    if (loading) {
      lbl.textContent = "加载模型...";
      return;
    }
    const cur = getSelectedModelObject();
    if (cur) {
      lbl.textContent = cur.model_name || cur.model_id;
      lbl.title = `${cur.model_name} · ${cur.account_name}`;
    } else {
      lbl.textContent = "暂无可用模型";
      lbl.title = "";
    }
  }

  function renderModelCardPopover() {
    const grid = document.getElementById("composer-model-grid");
    const sub = document.getElementById("model-popover-sub");
    if (!grid) return;
    const sel = document.getElementById("model-select");
    const curVal = sel ? sel.value : "";
    if (sub) {
      sub.textContent = `${MODE_LABELS[state.mode] || state.mode} · 共 ${state.models.length} 个可用模型`;
    }
    if (!state.models.length) {
      grid.innerHTML = `<div class="muted-text" style="grid-column:1/-1;padding:24px 12px;text-align:center;">当前模式暂无可用模型，请前往管理后台配置服务商</div>`;
      return;
    }
    grid.innerHTML = state.models
      .map((mod) => {
        const val = `${mod.account_id}::${mod.model_id}`;
        const active = val === curVal;
        const providerTag = mod.account_name || mod.provider_type || "";
        const ratiosHint = Array.isArray(mod.aspect_ratios) && mod.aspect_ratios.length
          ? mod.aspect_ratios.slice(0, 3).join("/")
          : "";
        return `
          <button type="button" class="model-card-tile${active ? " active" : ""}" data-pick-model="${esc(val)}">
            <div class="mct-top">
              <span class="mct-name" title="${esc(mod.model_name)}">${esc(mod.model_name)}</span>
              ${active ? `<span class="mct-check">${ico("check", "ui-ico-xs")}</span>` : ""}
            </div>
            <div class="mct-meta">
              <span class="mct-provider">${esc(providerTag)}</span>
              ${ratiosHint ? `<span class="mct-spec mono-num">${esc(ratiosHint)}</span>` : ""}
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-pick-model]").forEach((btn) => {
      btn.onclick = () => {
        if (sel) {
          sel.value = btn.dataset.pickModel;
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        updateModelTriggerLabel(false);
        syncStateToModelConstraints();
        updateBrushSupportBanner();
        closeComposerPopovers();
      };
    });
  }

  function applyModelsToSelect(models) {
    state.models = models || [];
    const sel = document.getElementById("model-select");
    const warn = document.getElementById("no-model-warning");
    const submitBtn = document.getElementById("studio-submit-btn");
    if (!sel) return;

    const prevVal = sel.value;
    sel.innerHTML = "";
    if (!state.models.length) {
      if (warn) warn.classList.remove("hidden");
      if (submitBtn) submitBtn.disabled = true;
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "暂无可用模型";
      sel.appendChild(opt);
    } else {
      if (warn) warn.classList.add("hidden");
      if (submitBtn) submitBtn.disabled = false;
      let restored = false;
      state.models.forEach((m, idx) => {
        const opt = document.createElement("option");
        const val = `${m.account_id}::${m.model_id}`;
        opt.value = val;
        opt.textContent = `${m.model_name} · ${m.account_name}`;
        if (val === prevVal) {
          opt.selected = true;
          restored = true;
        } else if (!restored && idx === 0) {
          opt.selected = true;
        }
        sel.appendChild(opt);
      });
    }
    sel.onchange = () => {
      updateModelTriggerLabel(false);
      syncStateToModelConstraints();
      updateBrushSupportBanner();
    };
    updateModelTriggerLabel(false);
    syncStateToModelConstraints();
    updateBrushSupportBanner();
    const modPop = document.getElementById("composer-model-popover");
    if (modPop && !modPop.classList.contains("hidden")) {
      renderModelCardPopover();
    }
  }

  async function switchMode(mode, opts = {}) {
    state.mode = mode;
    state.group = groupForMode(mode);
    if (!opts.preserveTemplate) {
      state.selectedTemplate = null;
      updateTemplateTriggerUI();
    }
    if (!opts.preserveAssets) {
      state.uploadedAssets = {};
      state.mentionedMedia = [];
      state.compositeInpaintActive = false;
    }
    if (mode !== "video_edit" && mode !== "image_edit") {
      state.editTargetMedia = null;
    }

    // Frame-1 synchronous UI update (zero network blocking, zero flash)
    renderCapabilityGroups();
    const pillLbl = document.getElementById("pill-mode-label");
    const pillIco = document.getElementById("pill-mode-icon");
    if (pillLbl) pillLbl.textContent = state.selectedTemplate ? state.selectedTemplate.name : (MODE_LABELS[mode] || mode);
    if (pillIco) pillIco.innerHTML = getModeBadgeMeta(mode).icon;

    renderModeFormFields();
    updateSettingsSummaryPill();
    bindExpandedTextareaKeydown();
    syncComposerClearance();

    // Race-safe SWR model load
    await loadModelsForCapability(mode, !!opts.forceModels);
  }

  async function loadModelsForCapability(capability, force = false) {
    if (state.modelsAbort) {
      try { state.modelsAbort.abort(); } catch (_e) {}
    }
    const ctrl = new AbortController();
    state.modelsAbort = ctrl;
    const seq = ++state.modelsReqSeq;
    const path = `/api/models?capability=${encodeURIComponent(capability)}`;

    if (force) {
      invalidateCache("/api/models");
    }

    const cached = !force ? getCached(path, 120000) : null;
    if (cached) {
      applyModelsToSelect(cached.models || []);
      request(path, { signal: ctrl.signal })
        .then((fresh) => {
          if (seq !== state.modelsReqSeq || state.mode !== capability) return;
          if (JSON.stringify(fresh.models || []) !== JSON.stringify(state.models)) {
            applyModelsToSelect(fresh.models || []);
          }
        })
        .catch(() => {});
      return;
    }

    updateModelTriggerLabel(true);
    try {
      const res = await request(path, { signal: ctrl.signal });
      if (seq !== state.modelsReqSeq || state.mode !== capability) return;
      applyModelsToSelect(res.models || []);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (seq !== state.modelsReqSeq || state.mode !== capability) return;
      applyModelsToSelect([]);
      toast(err.message || "加载模型列表失败", true);
    }
  }

  async function refreshModels(force = true) {
    if (force) invalidateCache("/api/models");
    await refreshSupportedCapabilities(force);
    await loadModelsForCapability(state.mode, force);
  }

  /* Compact Visual Media Slot Chip (rendered inside #composer-media-strip) */
  function renderMediaSlotChip(key, label, required, accept = "image/*", prefilledMedia = null) {
    if (prefilledMedia) state.uploadedAssets[key] = prefilledMedia;
    const existing = state.uploadedAssets[key];
    return `
      <div class="media-slot-wrap" data-slot-wrap="${key}">
        <label class="media-slot-chip${existing ? " has-file" : ""}" data-upload-key="${key}" title="${esc(label)}">
          <input type="file" accept="${accept}" class="hidden upload-input" data-upload-key="${key}" />
          <span class="media-slot-preview" id="preview-${key}">
            ${
              existing
                ? `<img src="${mediaUrlWithAuth(existing.thumb_url || existing.file_url)}" alt="preview" />`
                : `<span class="media-slot-plus">${ico("plus", "ui-ico-xs")}</span>`
            }
          </span>
          <span class="media-slot-label" id="fname-${key}">
            ${existing ? esc(existing.filename || label) : `${esc(label)}${required ? "*" : ""}`}
          </span>
        </label>
        ${
          existing
            ? `<button type="button" class="media-slot-clear" data-clear-key="${key}" title="移除素材" aria-label="移除素材">${ico("close", "ui-ico-xs")}</button>`
            : ""
        }
      </div>
    `;
  }

  let _allowNativeFileTriggerKey = "";
  const _mediaLibPickerState = {
    slotKey: "",
    acceptType: "image",
    maxSelect: 1,
    items: [],
    selectedIds: [],
    search: "",
  };

  function getSlotMaxSelect(slotKey) {
    if (slotKey === "ref_image_1" && ["text2image", "ref2image", "ref2video"].includes(state.mode)) {
      return 4;
    }
    return 1;
  }

  function closeMediaLibraryPicker() {
    document.getElementById("media-library-picker-modal")?.classList.add("hidden");
  }

  function renderMediaLibraryPickerGrid() {
    const grid = document.getElementById("media-lib-grid");
    const countBadge = document.getElementById("media-lib-count-badge");
    const confirmBtn = document.getElementById("media-lib-confirm-btn");
    if (countBadge) {
      countBadge.textContent = `已选 ${_mediaLibPickerState.selectedIds.length} / ${_mediaLibPickerState.maxSelect}`;
    }
    if (confirmBtn) {
      confirmBtn.disabled = _mediaLibPickerState.selectedIds.length === 0;
    }
    if (!grid) return;
    const q = (_mediaLibPickerState.search || "").toLowerCase();
    const filtered = _mediaLibPickerState.items.filter((m) => {
      if (!q) return true;
      return `${m.filename || ""} ${m.id || ""}`.toLowerCase().includes(q);
    });
    if (!filtered.length) {
      grid.innerHTML = `<div class="muted-text" style="grid-column:1/-1;text-align:center;padding:36px 12px;">暂无匹配的${_mediaLibPickerState.acceptType === "video" ? "视频" : "图片"}素材</div>`;
      return;
    }
    grid.innerHTML = filtered
      .map((m) => {
        const idx = _mediaLibPickerState.selectedIds.indexOf(m.id);
        const sel = idx >= 0;
        const thumb = m.thumb_url || m.file_url;
        return `
          <button type="button" class="media-lib-card${sel ? " selected" : ""}" data-lib-id="${esc(m.id)}" title="${esc(m.filename || m.id)}">
            <div class="media-lib-thumb">
              ${thumb ? `<img src="${mediaUrlWithAuth(thumb)}" alt="" loading="lazy" />` : ico(m.media_type === "video" ? "video" : "image", "ui-ico-md")}
              ${sel ? `<span class="media-lib-order-badge">#${idx + 1}</span>` : ""}
            </div>
            <div class="media-lib-meta">
              <div class="media-lib-name">${esc(formatTruncatedFilename(m.filename || m.id.slice(0, 8), 18))}</div>
              <div class="media-lib-time mono-num">${esc((m.created_at || "").replace("T", " ").slice(0, 16))}</div>
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-lib-id]").forEach((btn) => {
      btn.onclick = () => {
        const mid = btn.dataset.libId;
        const pos = _mediaLibPickerState.selectedIds.indexOf(mid);
        if (pos >= 0) {
          _mediaLibPickerState.selectedIds.splice(pos, 1);
        } else if (_mediaLibPickerState.maxSelect === 1) {
          _mediaLibPickerState.selectedIds = [mid];
        } else if (_mediaLibPickerState.selectedIds.length < _mediaLibPickerState.maxSelect) {
          _mediaLibPickerState.selectedIds.push(mid);
        } else {
          toast(`当前参数位最多可选择 ${_mediaLibPickerState.maxSelect} 个素材`, true);
          return;
        }
        renderMediaLibraryPickerGrid();
      };
    });
  }

  async function openMediaLibraryPicker(slotKey, acceptAttr) {
    const modal = document.getElementById("media-library-picker-modal");
    const titleEl = document.getElementById("media-lib-modal-title");
    const subEl = document.getElementById("media-lib-modal-sub");
    const searchEl = document.getElementById("media-lib-search");
    const grid = document.getElementById("media-lib-grid");
    if (!modal) return;

    const acceptType = String(acceptAttr || "").includes("video") ? "video" : "image";
    const maxSelect = getSlotMaxSelect(slotKey);
    _mediaLibPickerState.slotKey = slotKey;
    _mediaLibPickerState.acceptType = acceptType;
    _mediaLibPickerState.maxSelect = maxSelect;
    _mediaLibPickerState.selectedIds = [];
    _mediaLibPickerState.search = "";
    if (searchEl) searchEl.value = "";
    if (titleEl) titleEl.textContent = `从素材库选取${acceptType === "video" ? "视频" : "图片"}`;
    if (subEl) subEl.textContent = maxSelect > 1 ? `当前参数位支持多选（最多 ${maxSelect} 个，按点击顺序填充）` : "当前参数位需选择 1 个素材";
    if (grid) grid.innerHTML = `<div class="muted-text" style="grid-column:1/-1;text-align:center;padding:36px 12px;">正在加载素材库...</div>`;

    modal.classList.remove("hidden");

    const closeBtn = document.getElementById("media-lib-close-btn");
    const cancelBtn = document.getElementById("media-lib-cancel-btn");
    const confirmBtn = document.getElementById("media-lib-confirm-btn");
    if (closeBtn) closeBtn.onclick = closeMediaLibraryPicker;
    if (cancelBtn) cancelBtn.onclick = closeMediaLibraryPicker;
    modal.onclick = (ev) => {
      if (ev.target === modal) closeMediaLibraryPicker();
    };
    if (searchEl) {
      searchEl.oninput = () => {
        _mediaLibPickerState.search = searchEl.value.trim();
        renderMediaLibraryPickerGrid();
      };
    }
    if (confirmBtn) {
      confirmBtn.onclick = () => {
        const picked = _mediaLibPickerState.selectedIds
          .map((id) => _mediaLibPickerState.items.find((x) => x.id === id))
          .filter(Boolean);
        if (!picked.length) return;
        const primary = picked[0];
        state.uploadedAssets[slotKey] = primary;
        if (slotKey === "source_media_id" && (state.mode === "image_edit" || state.mode === "video_edit")) {
          state.editTargetMedia = primary;
          delete state.uploadedAssets.mask_media_id;
        }
        // Extra selected items (when maxSelect > 1) are appended to mentionedMedia/extra slot cleanly
        if (picked.length > 1) {
          picked.slice(1).forEach((extra) => {
            if (!state.mentionedMedia.some((m) => m.id === extra.id)) {
              const idx = state.mentionedMedia.length + 1;
              state.mentionedMedia.push({
                ...extra,
                refTag: buildMentionTag(extra, idx),
                refIndex: idx,
                boundSlotKey: "__extra_ref__",
              });
            }
          });
        }
        closeMediaLibraryPicker();
        renderMediaStripForMode();
        updateBrushSupportBanner();
        toast(`已从素材库填入 ${picked.length} 个素材`);
      };
    }

    try {
      const res = await request(`/api/media/library?limit=80&media_type=${encodeURIComponent(acceptType)}`, { noDedupe: true });
      _mediaLibPickerState.items = res.items || [];
      renderMediaLibraryPickerGrid();
    } catch (err) {
      toast(err.message || "加载素材库失败", true);
    }
  }

  function openSlotActionBubble(chipEl, slotKey, acceptAttr, fileInput) {
    const bubble = document.getElementById("slot-action-bubble");
    const libBtn = document.getElementById("slot-bubble-library-btn");
    const upBtn = document.getElementById("slot-bubble-upload-btn");
    if (!bubble || !libBtn || !upBtn) return;

    closeComposerPopovers("slot-action-bubble");
    positionFloatingPopover(chipEl, bubble, false);
    bubble.classList.remove("hidden");

    libBtn.onclick = (ev) => {
      ev.stopPropagation();
      bubble.classList.add("hidden");
      openMediaLibraryPicker(slotKey, acceptAttr);
    };
    upBtn.onclick = (ev) => {
      ev.stopPropagation();
      bubble.classList.add("hidden");
      if (!requireNonGuest("上传参考素材")) return;
      _allowNativeFileTriggerKey = slotKey;
      fileInput.click();
      setTimeout(() => {
        if (_allowNativeFileTriggerKey === slotKey) _allowNativeFileTriggerKey = "";
      }, 300);
    };
  }

  function bindUploadInputs() {
    document.querySelectorAll(".media-slot-chip[data-upload-key]").forEach((chip) => {
      chip.onclick = (e) => {
        const key = chip.dataset.uploadKey;
        if (_allowNativeFileTriggerKey === key) return;
        e.preventDefault();
        e.stopPropagation();
        const inp = chip.querySelector(".upload-input");
        if (!inp) return;
        openSlotActionBubble(chip, key, inp.getAttribute("accept") || "image/*", inp);
      };
    });
    document.querySelectorAll(".upload-input").forEach((inp) => {
      inp.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (!requireNonGuest("上传参考素材")) {
          e.target.value = "";
          return;
        }
        const key = inp.dataset.uploadKey;
        const nameEl = document.getElementById(`fname-${key}`);
        if (nameEl) nameEl.textContent = "上传中...";
        try {
          const media = await uploadFile(file, state.activeSessionId || "");
          state.uploadedAssets[key] = media;
          if (key === "source_media_id" && (state.mode === "image_edit" || state.mode === "video_edit")) {
            delete state.uploadedAssets.mask_media_id;
          }
          renderMediaStripForMode();
          updateBrushSupportBanner();
          toast(media.deduplicated ? "检测到重复文件（SHA-1 一致），已直接引用素材库原文件" : "素材上传成功");
        } catch (err) {
          toast(err.message, true);
          if (nameEl) nameEl.textContent = "上传失败，重试";
        }
      };
    });

    document.querySelectorAll(".media-slot-clear").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const k = btn.dataset.clearKey;
        delete state.uploadedAssets[k];
        if (k === "source_media_id") {
          state.editTargetMedia = null;
          delete state.uploadedAssets.mask_media_id;
        }
        renderMediaStripForMode();
        updateBrushSupportBanner();
      };
    });
  }

  function renderBrushControlHtml() {
    return `
      <button type="button" id="open-brush-editor-btn" class="composer-ctl-pill brush-open-btn hidden" title="涂抹局部重绘区域">
        ${ico("brush", "ui-ico-sm")}
        <span>画布编辑</span>
      </button>
      <img id="brush-mask-thumb" class="brush-mask-thumb hidden" alt="蒙版预览" />
      <button type="button" id="clear-brush-mask-btn" class="btn-ghost btn-xs hidden" title="清除蒙版" aria-label="清除蒙版">${ico("close", "ui-ico-xs")}</button>
    `;
  }

  function bindBrushControls() {
    document.getElementById("open-brush-editor-btn")?.addEventListener("click", openMaskEditor);
    document.getElementById("clear-brush-mask-btn")?.addEventListener("click", () => {
      delete state.uploadedAssets.mask_media_id;
      updateBrushSupportBanner();
      toast("已清除画布蒙版");
    });
  }

  function renderMediaStripForMode() {
    const strip = document.getElementById("composer-media-strip");
    if (!strip) return;
    const m = state.mode;

    if (m === "img2video") {
      strip.innerHTML = renderMediaSlotChip("first_frame", "首帧图", true, "image/*");
    } else if (m === "first_last_frame") {
      strip.innerHTML =
        renderMediaSlotChip("ref_image_1", "首帧图片", true, "image/*") +
        renderMediaSlotChip("last_frame_media_id", "尾帧图片", true, "image/*");
    } else if (m === "ref2video") {
      strip.innerHTML =
        renderMediaSlotChip("ref_image_1", "参考图 / 主体", false, "image/*") +
        renderMediaSlotChip("source_media_id", "参考视频", false, "video/*");
    } else if (m === "video_extend") {
      strip.innerHTML =
        renderMediaSlotChip("source_media_id", "源视频", true, "video/*", state.editTargetMedia);
    } else if (m === "video_edit") {
      strip.innerHTML = `
        ${renderMediaSlotChip("source_media_id", "源视频", true, "video/*", state.editTargetMedia)}
        ${renderMediaSlotChip("last_frame_media_id", "尾帧参考", false, "image/*")}
        ${renderBrushControlHtml()}
      `;
      bindBrushControls();
    } else if (m === "ref2image") {
      strip.innerHTML =
        renderMediaSlotChip("ref_image_1", "主参考图", true, "image/*") +
        renderMediaSlotChip("extra_ref_image", "辅参考图", false, "image/*");
    } else if (m === "image_edit") {
      strip.innerHTML = `
        ${renderMediaSlotChip("source_media_id", "源图片", true, "image/*", state.editTargetMedia)}
        ${renderMediaSlotChip("extra_ref_image", "融合参考", false, "image/*")}
        ${renderBrushControlHtml()}
      `;
      bindBrushControls();
    } else if (m === "tvc") {
      strip.innerHTML =
        renderMediaSlotChip("product_image_id", "产品主图", true, "image/*") +
        renderMediaSlotChip("spokesperson_image_id", "代言人/模特", false, "image/*") +
        renderMediaSlotChip("scene_image_id", "场景参考", false, "image/*");
    } else if (m === "ecommerce") {
      strip.innerHTML =
        renderMediaSlotChip("product_image_id", "主体图片", true, "image/*") +
        renderMediaSlotChip("model_image_id", "模特参考", false, "image/*") +
        renderMediaSlotChip("composition_ref_id", "构图参考", false, "image/*");
    } else if (m === "text2image") {
      strip.innerHTML =
        renderMediaSlotChip("ref_image_1", "参考图 (AI反推提示词)", false, "image/*") +
        `<span class="composer-strip-tip muted-text">可上传或输入 @ 引用参考图，发送后自动反推 200~1000 字详尽提示词</span>`;
    } else {
      strip.innerHTML = `<span class="composer-strip-tip muted-text">Enter 发送 · Shift+Enter 换行</span>`;
    }

    // Note: @-mentioned assets are kept in state.mentionedMedia and sent directly in payload without duplicating thumbnails in the reference strip.

    bindUploadInputs();
    if (m === "image_edit" || m === "video_edit") updateBrushSupportBanner();
  }

  function renderModeFormFields() {
    const container = document.getElementById("mode-form-fields");
    const m = state.mode;

    if (m === "tvc") {
      const tpl = (state.selectedTemplate && state.selectedTemplate.mode === "tvc")
        ? state.selectedTemplate
        : VIDEO_TEMPLATES[0];
      if (!state.selectedTemplate) {
        state.selectedTemplate = tpl;
        updateTemplateTriggerUI();
      }
      container.innerHTML = `
        <input type="hidden" name="style_tone" value="${esc(tpl.style_tone)}" />
        <input type="hidden" name="camera_rhythm" value="${esc(tpl.camera_rhythm)}" />
        <input type="hidden" name="aspect_ratio" value="${esc(state.aspectRatio || tpl.aspect_ratio)}" />
        <div class="form-grid-2">
          <div class="field-group">
            <label>产品名称<span class="req-star">*</span></label>
            <input name="product_name" class="glass-input" placeholder="输入产品或主体名称" required />
          </div>
          <div class="field-group">
            <label>核心特色与卖点<span class="req-star">*</span></label>
            <input name="core_selling_points" class="glass-input" placeholder="描述材质工艺、核心功能或亮点" required />
          </div>
        </div>
        <details class="tpl-more-details">
          <summary>更多可选细节（使用场景、旁白音色、品牌 Slogan）</summary>
          <div class="form-grid-3" style="margin-top:10px;">
            <div class="field-group">
              <label>使用场景<span class="opt-tag">(选填)</span></label>
              <input name="usage_scenario" class="glass-input" placeholder="描述典型使用环境" />
            </div>
            <div class="field-group">
              <label>音色 / 旁白<span class="opt-tag">(选填)</span></label>
              <input name="voice_tone" class="glass-input" placeholder="如：低沉磁性男声" />
            </div>
            <div class="field-group">
              <label>品牌 Slogan<span class="opt-tag">(选填)</span></label>
              <input name="brand_slogan" class="glass-input" placeholder="结尾口号或标语" />
            </div>
          </div>
        </details>
      `;
      renderMediaStripForMode();
      return;
    }

    if (m === "ecommerce") {
      const tpl = (state.selectedTemplate && state.selectedTemplate.mode === "ecommerce")
        ? state.selectedTemplate
        : IMAGE_TEMPLATES[0];
      if (!state.selectedTemplate) {
        state.selectedTemplate = tpl;
        state.aspectRatio = tpl.aspect_ratio;
        updateTemplateTriggerUI();
      }
      container.innerHTML = `
        <input type="hidden" name="platform_id" value="${esc(tpl.platform_id)}" />
        <input type="hidden" name="visual_style" value="${esc(tpl.visual_style)}" />
        <input type="hidden" name="market_id" value="${esc(state.marketId || "us_na")}" />
        <div class="form-grid-2">
          <div class="field-group">
            <label>重点突出与画面细节<span class="opt-tag">(选填)</span></label>
            <input name="copy_highlights" class="glass-input" placeholder="如：突出金属光泽、保留面料纹理" />
          </div>
          <div class="field-group">
            <label>排除元素<span class="opt-tag">(选填)</span></label>
            <input name="forbidden_elements" class="glass-input" placeholder="如：不要水印、文字或多余装饰" />
          </div>
        </div>
      `;
      renderMediaStripForMode();
      return;
    }

    // Clean uncluttered prompt area for text2video / img2video / video_edit / text2image / image_edit
    const placeholders = {
      text2video: "描述画面主体、光影氛围、镜头运动与叙事节奏...",
      img2video: "上传首帧图后，描述镜头推进、主体动作与光影变化...",
      first_last_frame: "上传首帧与尾帧后，描述中间过渡运镜与动作变化...",
      ref2video: "上传参考图/视频后，描述主体动作、场景与镜头表现...",
      video_edit: "输入视频编辑指令（留空则自动识别修改意图）...",
      video_extend: "输入视频续写指令（留空则自动识别续写意图）...",
      text2image: "描述你想生成的画面构图、光影质感与细节...",
      ref2image: "上传参考图后，描述你想融合生成的新画面构图与风格...",
      image_edit: "输入图片编辑指令（留空则自动识别修改意图）...",
    };
    const isPromptOptional = ["image_edit", "video_edit", "video_extend"].includes(m);

    container.innerHTML = `
      <div class="composer-prompt-wrap">
        <div class="composer-prompt-backdrop" aria-hidden="true"></div>
        <textarea name="prompt" class="composer-main-textarea" placeholder="${esc(placeholders[m] || placeholders.text2video)}"${isPromptOptional ? "" : " required"}></textarea>
      </div>
    `;
    renderMediaStripForMode();
  }

  function buildPaletteDirective() {
    const pal = state.selectedPalette;
    if (!pal) return "";
    const hexList = (pal.colors || []).slice(0, 6).join(", ");
    return `\n[Color Palette: ${pal.name} (${pal.en || "Custom"}) — ${pal.mood}; dominant tones: ${hexList}]`;
  }

  async function handleGenerateSubmit(e) {
    e.preventDefault();
    if (!requireNonGuest("发起 AI 创作生成")) return;
    const selVal = document.getElementById("model-select").value;
    if (!selVal || !selVal.includes("::")) {
      toast("请先选择可用模型", true);
      return;
    }
    const [account_id, model_id] = selVal.split("::");
    const fd = new FormData(e.target);
    const paletteDirective = buildPaletteDirective();
    const rawPrompt = (fd.get("prompt") || "").toString();

    const isEditMode = state.mode === "image_edit" || state.mode === "video_edit";
    const payload = {
      mode: state.mode,
      account_id,
      model_id,
      session_id: state.activeSessionId,
      aspect_ratio: isEditMode ? "match_input" : (state.aspectRatio || fd.get("aspect_ratio") || "16:9"),
      duration_sec: state.durationSec || parseInt(fd.get("duration_sec") || "5", 10),
      resolution: state.resolution || "",
      negative_prompt: state.negativePrompt || fd.get("negative_prompt") || "",
      prompt: paletteDirective && rawPrompt ? `${rawPrompt}${paletteDirective}` : rawPrompt,
      reference_media_ids: [],
      structured: {},
    };

    if (state.mode === "tvc") {
      const basePoints = (fd.get("core_selling_points") || "").toString();
      payload.structured = {
        product_image_id: state.uploadedAssets.product_image_id?.id || "",
        spokesperson_image_id: state.uploadedAssets.spokesperson_image_id?.id || "",
        scene_image_id: state.uploadedAssets.scene_image_id?.id || "",
        product_name: fd.get("product_name") || "",
        core_selling_points: paletteDirective ? `${basePoints}${paletteDirective}` : basePoints,
        style_tone: fd.get("style_tone") || state.selectedTemplate?.style_tone || "luxury",
        aspect_ratio: state.aspectRatio || state.selectedTemplate?.aspect_ratio || "16:9",
        camera_rhythm: fd.get("camera_rhythm") || state.selectedTemplate?.camera_rhythm || "hero_reveal",
        voice_tone: fd.get("voice_tone") || "",
        usage_scenario: fd.get("usage_scenario") || "",
        brand_slogan: fd.get("brand_slogan") || "",
      };
    } else if (state.mode === "ecommerce") {
      const baseHighlights = (fd.get("copy_highlights") || "").toString();
      payload.structured = {
        product_image_id: state.uploadedAssets.product_image_id?.id || "",
        model_image_id: state.uploadedAssets.model_image_id?.id || "",
        composition_ref_id: state.uploadedAssets.composition_ref_id?.id || "",
        platform_id: fd.get("platform_id") || state.selectedTemplate?.platform_id || "amazon_main",
        market_id: fd.get("market_id") || state.marketId || "us_na",
        visual_style: fd.get("visual_style") || state.selectedTemplate?.visual_style || "pure_white",
        copy_highlights: paletteDirective ? `${baseHighlights}${paletteDirective}`.trim() : baseHighlights,
        forbidden_elements: fd.get("forbidden_elements") || "",
      };
    } else if (state.mode === "video_edit") {
      if (state.compositeInpaintActive && state.uploadedAssets.composite_source_media_id?.id) {
        payload.source_media_id = state.uploadedAssets.composite_source_media_id.id;
        payload.composite_inpaint = true;
      } else {
        payload.source_media_id = state.uploadedAssets.source_media_id?.id || "";
        if (state.uploadedAssets.mask_media_id?.id) {
          payload.mask_media_id = state.uploadedAssets.mask_media_id.id;
        }
      }
      payload.last_frame_media_id = state.uploadedAssets.last_frame_media_id?.id || null;
    } else if (state.mode === "image_edit") {
      if (state.compositeInpaintActive && state.uploadedAssets.composite_source_media_id?.id) {
        payload.source_media_id = state.uploadedAssets.composite_source_media_id.id;
        payload.composite_inpaint = true;
      } else {
        payload.source_media_id = state.uploadedAssets.source_media_id?.id || "";
        if (state.uploadedAssets.mask_media_id?.id) {
          payload.mask_media_id = state.uploadedAssets.mask_media_id.id;
        }
      }
      if (state.uploadedAssets.extra_ref_image?.id) {
        payload.reference_media_ids.push(state.uploadedAssets.extra_ref_image.id);
      }
    } else if (state.mode === "img2video") {
      if (!state.uploadedAssets.first_frame?.id) {
        toast("请先上传首帧参考图片", true);
        return;
      }
      payload.reference_media_ids.push(state.uploadedAssets.first_frame.id);
    } else if (state.mode === "first_last_frame") {
      if (!state.uploadedAssets.ref_image_1?.id || !state.uploadedAssets.last_frame_media_id?.id) {
        toast("请先上传首帧和尾帧图片", true);
        return;
      }
      payload.reference_media_ids.push(state.uploadedAssets.ref_image_1.id);
      payload.last_frame_media_id = state.uploadedAssets.last_frame_media_id.id;
    } else if (state.mode === "ref2video") {
      if (state.uploadedAssets.ref_image_1?.id) {
        payload.reference_media_ids.push(state.uploadedAssets.ref_image_1.id);
      }
      if (state.uploadedAssets.source_media_id?.id) {
        payload.source_media_id = state.uploadedAssets.source_media_id.id;
      }
    } else if (state.mode === "video_extend") {
      if (!state.uploadedAssets.source_media_id?.id) {
        toast("请先上传待续写的源视频", true);
        return;
      }
      payload.source_media_id = state.uploadedAssets.source_media_id.id;
    } else if (state.mode === "ref2image") {
      if (!state.uploadedAssets.ref_image_1?.id) {
        toast("请先上传主参考图", true);
        return;
      }
      payload.reference_media_ids.push(state.uploadedAssets.ref_image_1.id);
      if (state.uploadedAssets.extra_ref_image?.id) {
        payload.reference_media_ids.push(state.uploadedAssets.extra_ref_image.id);
      }
    } else if (state.mode === "text2image") {
      if (state.uploadedAssets.ref_image_1?.id) {
        payload.reference_media_ids.push(state.uploadedAssets.ref_image_1.id);
      }
    }

    // Merge all multi-reference images uploaded via studio-v262.js
    const v262Refs =
      window.AIVeo3V262 && typeof window.AIVeo3V262.getExtraRefs === "function"
        ? window.AIVeo3V262.getExtraRefs()
        : [];
    if (v262Refs.length) {
      if (state.mode === "image_edit" && !payload.source_media_id) {
        payload.source_media_id = v262Refs[0].id;
        v262Refs.slice(1).forEach((m) => {
          if (m && m.id && m.id !== payload.source_media_id && !payload.reference_media_ids.includes(m.id)) {
            payload.reference_media_ids.push(m.id);
          }
        });
      } else {
        v262Refs.forEach((m) => {
          if (m && m.id && m.id !== payload.source_media_id && !payload.reference_media_ids.includes(m.id)) {
            payload.reference_media_ids.push(m.id);
          }
        });
      }
    }

    if (state.mentionedMedia.length) {
      payload.mentioned_media = state.mentionedMedia.map((m, idx) => ({
        media_id: m.id,
        ref_tag: m.refTag,
        name: m.filename || "",
        index: idx + 1,
      }));
      state.mentionedMedia.forEach((m) => {
        if (m && m.id && m.id !== payload.source_media_id && !payload.reference_media_ids.includes(m.id)) {
          payload.reference_media_ids.push(m.id);
        }
      });
    }

    await submitPayload(payload);
  }

  async function submitPayload(payload) {
    const btn = document.getElementById("studio-submit-btn");
    btn.disabled = true;
    btn.innerHTML = `${ico("clock", "ui-ico-sm")}<span>提交中...</span>`;
    try {
      const res = await request("/api/generate", { method: "POST", body: JSON.stringify(payload) });
      toast("任务已提交，正在实时追踪进度");
      const ta = document.querySelector('#studio-form textarea[name="prompt"]');
      if (ta) ta.value = "";
      const qi = document.getElementById("composer-quick-input");
      if (qi) qi.value = "";
      state.mentionedMedia = [];
      state.compositeInpaintActive = false;
      delete state.uploadedAssets.composite_source_media_id;
      delete state.uploadedAssets.mask_media_id;
      if (window.AIVeo3V262 && typeof window.AIVeo3V262.clearExtraRefs === "function") {
        window.AIVeo3V262.clearExtraRefs();
      }
      renderMediaStripForMode();
      if (state.mode !== "tvc" && state.mode !== "ecommerce") {
        collapseComposer();
      }
      invalidateCache("/api/sessions");
      await loadSessions(true);
      await loadSessionDetail(res.session_id, true, true);
      startTaskPolling(res.task.id, res.session_id);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = state.models.length === 0;
      btn.innerHTML = `${ico("sparkles", "ui-ico-sm")}<span>开始生成</span>`;
    }
  }

  function startTaskPolling(taskId, sessionId) {
    if (state.pollTimers[taskId]) clearInterval(state.pollTimers[taskId]);
    state.pollTimers[taskId] = setInterval(async () => {
      try {
        const res = await request(`/api/tasks/${taskId}`, { noDedupe: true });
        const st = res.task.status;
        if (state.activeSessionId === sessionId) {
          await loadSessionDetail(sessionId, isNearBottom(220), true);
        }
        if (st === "succeeded" || st === "failed") {
          clearInterval(state.pollTimers[taskId]);
          delete state.pollTimers[taskId];
          toast(st === "succeeded" ? "作品生成完成" : `任务失败: ${res.task.error_message || "未知错误"}`, st === "failed");
          if (st === "succeeded") {
            invalidateCache("/api/studio/portfolio");
            refreshPortfolioCount();
          }
        }
      } catch (_err) {
        clearInterval(state.pollTimers[taskId]);
      }
    }, 3000);
  }

  async function loadSessions(force = false) {
    const res = await cachedRequest("/api/sessions", { ttlMs: 15000, force });
    state.sessions = res.sessions || [];
    renderSessionList();
    if (!state.activeSessionId && state.sessions.length > 0) {
      await loadSessionDetail(state.sessions[0].id);
    }
  }

  async function createNewSession() {
    if (!requireNonGuest("创建新会话")) return;
    if (state.creatingSession) return;
    state.creatingSession = true;
    try {
      const res = await request("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ title: "新创作会话", mode: state.mode }),
      });
      const newId = res?.session?.id;
      if (!newId) {
        throw new Error("服务端未返回新会话 ID");
      }
      state.activeSessionId = newId;
      state.lastWaterfallFp = "";
      invalidateCache("/api/sessions");
      await loadSessions(true);
      await loadSessionDetail(newId, true, true);
      toast("已开启新创作会话");
    } catch (e) {
      toast(e?.message || "创建新会话失败，请稍后重试", true);
    } finally {
      state.creatingSession = false;
    }
  }

  function formatSessionTime(iso) {
    if (!iso) return "";
    return String(iso).replace("T", " ").replace("Z", "").slice(0, 16);
  }

  function getModeBadgeMeta(mode) {
    if (mode === "text_chat") return { icon: ico("sparkles"), cls: "mode-chat" };
    if (mode === "ecommerce" || mode === "tvc") return { icon: ico("template"), cls: "mode-commercial" };
    if (mode === "text2image" || mode === "image_edit") return { icon: ico("image"), cls: "mode-image" };
    return { icon: ico("video"), cls: "mode-video" };
  }

  async function deleteSessionById(sess) {
    if (!requireNonGuest("删除会话")) return;
    if (!confirm(`确认删除会话「${sess.title}」？`)) return;
    await request(`/api/sessions/${sess.id}`, { method: "DELETE" });
    invalidateCache("/api/sessions");
    if (state.activeSessionId === sess.id) {
      state.activeSessionId = null;
      state.lastWaterfallFp = "";
    }
    await loadSessions(true);
    if (!state.activeSessionId) await createNewSession();
  }

  function renderHistoryModalList(queryText = "") {
    const container = document.getElementById("history-modal-list");
    if (!container) return;
    const q = String(queryText || "").trim().toLowerCase();
    const filtered = state.sessions.filter((s) => {
      if (!q) return true;
      const hay = `${s.title || ""} ${s.first_prompt || ""} ${s.mode || ""}`.toLowerCase();
      return hay.includes(q);
    });

    container.innerHTML = "";
    if (!filtered.length) {
      container.innerHTML = `<div class="history-modal-empty">${q ? "未找到匹配的历史对话" : "暂无历史对话，点击「新会话」开始创作"}</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach((s) => {
      const meta = getModeBadgeMeta(s.mode);
      const isActive = s.id === state.activeSessionId;
      const preview = s.first_prompt ? s.first_prompt : `${s.total_turn_count || 0} 轮对话 · 尚未发送提示词`;
      const item = document.createElement("div");
      item.className = `history-modal-item${isActive ? " active" : ""}`;
      item.setAttribute("role", "option");
      item.setAttribute("tabindex", "0");
      item.setAttribute("aria-selected", String(isActive));
      item.innerHTML = `
        <div class="history-modal-item-top">
          <div class="history-modal-item-title-wrap">
            <span class="history-mode-icon ${meta.cls}" aria-hidden="true">${meta.icon}</span>
            <span class="history-modal-item-title">${esc(s.title)}</span>
          </div>
          <div class="history-modal-item-meta">
            <span class="history-modal-item-time mono-num">${esc(formatSessionTime(s.updated_at || s.created_at))}</span>
            <button class="btn-ghost btn-xs history-modal-del" type="button" title="删除会话" aria-label="删除会话">${ico("close", "ui-ico-xs")}</button>
          </div>
        </div>
        <p class="history-modal-item-preview">${esc(preview)}</p>
      `;
      const openSess = () => {
        closeHistoryModal();
        if (window.AIVeo3Main) window.AIVeo3Main.switchView("studio");
        loadSessionDetail(s.id);
      };
      item.onclick = (e) => {
        if (e.target.closest(".history-modal-del")) return;
        openSess();
      };
      item.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openSess();
        }
      };
      item.querySelector(".history-modal-del").onclick = async (e) => {
        e.stopPropagation();
        await deleteSessionById(s);
      };
      frag.appendChild(item);
    });
    container.appendChild(frag);
  }

  function renderSessionList() {
    const list = document.getElementById("session-list");
    if (!list) return;
    list.innerHTML = "";
    const frag = document.createDocumentFragment();
    state.sessions.forEach((s) => {
      const row = document.createElement("div");
      row.className = `session-item${s.id === state.activeSessionId ? " active" : ""}`;
      row.innerHTML = `
        <div style="min-width:0;">
          <div class="session-item-title">${esc(s.title)}</div>
          <div class="session-item-sub">${s.total_turn_count || 0} 轮 · ${esc(MODE_LABELS[s.mode] || s.mode)}</div>
        </div>
        <button class="btn-ghost btn-xs del-sess-btn" type="button" title="删除会话">${ico("close", "ui-ico-xs")}</button>
      `;
      row.onclick = (e) => {
        if (e.target.closest(".del-sess-btn")) return;
        closeDrawer();
        if (window.AIVeo3Main) window.AIVeo3Main.switchView("studio");
        loadSessionDetail(s.id);
      };
      row.querySelector(".del-sess-btn").onclick = async (e) => {
        e.stopPropagation();
        await deleteSessionById(s);
      };
      frag.appendChild(row);
    });
    list.appendChild(frag);

    const searchEl = document.getElementById("history-modal-search");
    renderHistoryModalList(searchEl ? searchEl.value : "");
  }

  function renderWaterfallSkeleton() {
    const feed = document.getElementById("timeline-feed");
    if (!feed) return;
    feed.innerHTML = `
      <div class="skeleton-turn-pair">
        <div class="skeleton-bubble-right"><div class="shimmer-layer"></div></div>
        <div class="skeleton-card-left"><div class="shimmer-layer"></div></div>
      </div>
    `;
  }

  function computeWaterfallFingerprint(sessionId, messages) {
    return `${sessionId}::${(messages || [])
      .map((m) => `${m.id || m.turn_index}:${m.task_status || ""}:${m.task_progress || 0}:${m.media?.id || ""}`)
      .join("|")}`;
  }

  async function loadSessionDetail(sessionId, scrollToBottom = true, force = false) {
    const isSwitchingSession = state.activeSessionId !== sessionId;
    state.activeSessionId = sessionId;
    const path = `/api/sessions/${sessionId}`;
    const cached = !force ? getCached(path, 30000) : null;

    if (cached) {
      applySessionDetail(cached, scrollToBottom);
      request(path)
        .then((fresh) => {
          if (state.activeSessionId === sessionId) {
            applySessionDetail(fresh, false);
          }
        })
        .catch(() => {});
      return;
    }

    if (isSwitchingSession) {
      renderWaterfallSkeleton();
    }

    const res = await request(path);
    if (state.activeSessionId !== sessionId) return;
    applySessionDetail(res, scrollToBottom);
  }

  function applySessionDetail(res, scrollToBottom) {
    state.activeSession = res.session;
    state.messages = res.messages || [];
    renderSessionList();
    const title = res.session.title || "新创作会话";
    document.getElementById("active-session-title").textContent = title;
    document.getElementById("scrolled-title-main").textContent = title;

    const fp = computeWaterfallFingerprint(state.activeSessionId, state.messages);
    if (fp !== state.lastWaterfallFp) {
      state.lastWaterfallFp = fp;
      renderWaterfall();
      syncComposerClearance();
    }
    if (scrollToBottom) {
      scrollToLatest("instant");
    } else {
      updateScrollLatestBtn();
    }
  }

  function formatMsgTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return String(iso).replace("T", " ").replace("Z", "").slice(5, 16);
    }
    const now = new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) return `${hh}:${mm}`;
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const da = String(d.getDate()).padStart(2, "0");
    return `${mo}-${da} ${hh}:${mm}`;
  }

  function parseAspectRatioCss(ratioStr) {
    if (!ratioStr) return "";
    const m = String(ratioStr).match(/(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)/);
    if (!m) return "";
    return `${m[1]} / ${m[2]}`;
  }

  function resolveMessageAspectCss(msg) {
    const sp = msg.structured_payload || {};
    const direct = sp._aspect_ratio || sp.aspect_ratio;
    if (direct) return parseAspectRatioCss(direct);
    if (sp.platform_id && state.presets?.ecommerce?.platforms) {
      const plat = state.presets.ecommerce.platforms.find((p) => p.id === sp.platform_id);
      if (plat && plat.aspect_ratio) return parseAspectRatioCss(plat.aspect_ratio);
    }
    return "16 / 9";
  }

  function resolvePresetLabel(key, value) {
    if (!value || !state.presets) return value;
    if (key === "style_tone") {
      const f = (state.presets.tvc?.styles || []).find((s) => s.id === value);
      return f ? f.label : value;
    }
    if (key === "camera_rhythm") {
      const f = (state.presets.tvc?.camera_rhythms || []).find((r) => r.id === value);
      return f ? f.label : value;
    }
    if (key === "platform_id") {
      const f = (state.presets.ecommerce?.platforms || []).find((p) => p.id === value);
      return f ? f.name : value;
    }
    if (key === "market_id") {
      const f = (state.presets.ecommerce?.markets || []).find((m) => m.id === value);
      return f ? f.name : value;
    }
    if (key === "visual_style") {
      const f = (state.presets.ecommerce?.visual_styles || []).find((v) => v.id === value);
      return f ? f.label : value;
    }
    return value;
  }

  function extractCleanUserTextAndPalette(rawText) {
    const str = String(rawText || "");
    const match = str.match(/\n?\[Color Palette:\s*([^—\]]+)—[^\]]*dominant tones:\s*([^\]]+)\]/);
    if (!match) return { text: str.trim(), paletteTag: null };
    const cleanText = str.replace(match[0], "").trim();
    const palName = match[1].trim();
    const colors = match[2]
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^#[0-9a-fA-F]{3,8}$/.test(s))
      .slice(0, 5);
    return { text: cleanText, paletteTag: { name: palName, colors } };
  }

  function buildUserInputHtml(msg) {
    const parts = [];
    const inputMedia = Array.isArray(msg.input_media) ? msg.input_media : [];
    if (inputMedia.length) {
      const thumbs = inputMedia
        .map((im, idx) => {
          const src = im.thumb_url || im.file_url;
          const tag = im.role_label || (im.media_type === "video" ? "源视频" : "参考图");
          return `
            <button type="button" class="user-attach-thumb" data-in-idx="${idx}" title="点击预览：${esc(im.filename || tag)}">
              ${src ? `<img loading="lazy" decoding="async" src="${mediaUrlWithAuth(src)}" alt="${esc(tag)}" />` : ""}
              <span class="user-attach-tag">${esc(tag)}</span>
            </button>
          `;
        })
        .join("");
      parts.push(`<div class="user-input-attachments">${thumbs}</div>`);
    }

    const sp = msg.structured_payload || {};
    if (msg.mode === "tvc" || msg.mode === "ecommerce") {
      const chips = [];
      Object.entries(STRUCTURED_FIELD_LABELS).forEach(([k, label]) => {
        const rawVal = sp[k];
        if (rawVal === undefined || rawVal === null || String(rawVal).trim() === "") return;
        const parsed = extractCleanUserTextAndPalette(String(rawVal).trim());
        const pretty = resolvePresetLabel(k, parsed.text);
        if (pretty) chips.push(`<span class="user-kv-chip"><strong>${esc(label)}：</strong>${esc(pretty)}</span>`);
        if (parsed.paletteTag) {
          const dots = parsed.paletteTag.colors.map((c) => `<i class="mini-swatch-dot" style="background:${esc(c)}"></i>`).join("");
          chips.push(`<span class="user-kv-chip user-pal-chip">${dots}<span>${esc(parsed.paletteTag.name)}</span></span>`);
        }
      });
      if (chips.length) {
        parts.push(`<div class="user-structured-chips">${chips.join("")}</div>`);
      }
      if (msg.display_prompt) {
        const parsed = extractCleanUserTextAndPalette(msg.display_prompt);
        if (parsed.text) parts.push(`<div class="user-bubble-text" style="margin-top:6px;">${esc(parsed.text)}</div>`);
      }
      if (!parts.length) {
        parts.push(`<div class="user-bubble-text muted-text">（已提交模板参数）</div>`);
      }
    } else {
      const raw = (msg.display_prompt ?? "").trim() || (msg.prompt || "").trim();
      const parsed = extractCleanUserTextAndPalette(raw);
      if (parsed.paletteTag) {
        const dots = parsed.paletteTag.colors.map((c) => `<i class="mini-swatch-dot" style="background:${esc(c)}"></i>`).join("");
        parts.push(`<div class="user-structured-chips" style="margin-bottom:6px;"><span class="user-kv-chip user-pal-chip">${dots}<span>调色盘 · ${esc(parsed.paletteTag.name)}</span></span></div>`);
      }
      if (parsed.text) {
        parts.push(`<div class="user-bubble-text">${esc(parsed.text)}</div>`);
      }
    }
    return parts.join("");
  }

  function renderWaterfall() {
    const feed = document.getElementById("timeline-feed");
    if (!feed) return;
    if (!state.messages.length) {
      feed.innerHTML = `
        <div class="empty-waterfall pane-fade-in">
          <h3 style="margin-bottom:8px;">已开启全新对话瀑布流</h3>
          <p class="muted-text">点击底部输入框即可切换视频或图片创作、套用视觉模板与调色盘。</p>
        </div>
      `;
      updateScrollLatestBtn();
      return;
    }

    const ordered = state.messages.slice().sort((a, b) => {
      const ta = Number(a.turn_index || 0);
      const tb = Number(b.turn_index || 0);
      if (ta !== tb) return ta - tb;
      return String(a.created_at || "").localeCompare(String(b.created_at || ""));
    });

    const frag = document.createDocumentFragment();
    ordered.forEach((msg) => {
      const turn = document.createElement("article");
      turn.className = "turn-pair";
      turn.id = `turn-${msg.turn_index}`;

      const modeLabel = MODE_LABELS[msg.mode] || msg.mode || "创作";
      const sp = msg.structured_payload || {};
      const metaSpecs = [modeLabel];
      if (sp._aspect_ratio || sp.aspect_ratio) metaSpecs.push(sp._aspect_ratio || sp.aspect_ratio);
      if (sp._duration_sec) metaSpecs.push(`${sp._duration_sec}s`);
      const timeStr = formatMsgTime(msg.created_at);
      const modelIdText = msg.task_model_id || "";
      const actualModelPrompt = msg.compiled_prompt || msg.prompt || "";
      const frameRatioCss = resolveMessageAspectCss(msg);

      const st = msg.task_status || "succeeded";
      const statusBadge =
        st === "succeeded"
          ? `<span class="pill-badge pill-success">已完成</span>`
          : st === "failed"
          ? `<span class="pill-badge pill-danger">失败</span>`
          : `<span class="pill-badge pill-warn">生成中 ${msg.task_progress || 10}%</span>`;

      const media = msg.media;
      const durText = msg.task_duration_ms
        ? `<span class="mono-num ai-ext-dur">耗时 ${(msg.task_duration_ms / 1000).toFixed(1)}s</span>`
        : "";

      let aiBodyHtml = "";
      if (st === "failed") {
        aiBodyHtml = `
          <div class="error-recovery-box">
            <strong>生成失败：</strong>${esc(msg.task_error || "上游服务商返回异常")}
          </div>
          <div class="asset-actions">
            <button class="btn-primary btn-xs retry-btn" type="button">${ico("refresh", "ui-ico-xs")}<span>立即重试</span></button>
            <button class="btn-ghost btn-xs copy-btn copy-icon-only-btn" type="button" style="margin-left:auto;" title="复制实际发送给模型的完整提示词" aria-label="复制提示词">${ico("copy", "ui-ico-sm")}</button>
          </div>
        `;
      } else if (media && media.thumb_url) {
        const isVideoMedia = media.media_type === "video";
        const canEditThis = isVideoMedia ? isCapabilitySupported("video_edit") : isCapabilitySupported("image_edit");
        const canI2v = isCapabilitySupported("img2video");
        const primaryActionHtml = isVideoMedia
          ? `<button class="btn-ghost btn-xs view-btn" type="button">${ico("play", "ui-ico-xs")}<span>高清播放</span></button>`
          : (canI2v ? `<button class="btn-ghost btn-xs i2v-btn" type="button">${ico("video", "ui-ico-xs")}<span>视频创作</span></button>` : "");
        const dlHref = `${mediaUrlWithAuth(media.file_url)}${media.file_url.includes("?") ? "&" : "?"}download=1`;

        aiBodyHtml = `
          <div class="ai-media-frame-wrap">
            <div class="ai-media-frame" data-preview="1" style="aspect-ratio:${frameRatioCss};">
              <div class="shimmer-layer"></div>
              <img loading="lazy" decoding="async" src="${mediaUrlWithAuth(media.thumb_url)}" alt="result"
                   onload="this.classList.add('loaded');if(this.naturalWidth&&this.naturalHeight){this.parentElement.style.aspectRatio=this.naturalWidth+' / '+this.naturalHeight;}if(this.previousElementSibling)this.previousElementSibling.style.display='none';" />
              ${isVideoMedia ? `<div class="play-overlay">${ico("play", "ui-ico-lg")}</div>` : ""}
              <a class="media-corner-download-btn" href="${dlHref}" download title="${isVideoMedia ? "下载原视频" : "下载原图"}" aria-label="${isVideoMedia ? "下载原视频" : "下载原图"}" onclick="event.stopPropagation()">${ico("download", "ui-ico-sm")}</a>
              ${canEditThis ? `<button class="media-corner-edit-btn edit-btn" type="button">${ico(isVideoMedia ? "sparkles" : "edit", "ui-ico-xs")}<span>${isVideoMedia ? "编辑视频" : "编辑图片"}</span></button>` : ""}
            </div>
          </div>
          <div class="asset-actions">
            ${primaryActionHtml}
            <button class="btn-ghost btn-xs copy-btn copy-icon-only-btn" type="button" style="margin-left:auto;" title="复制实际发送给模型的完整提示词" aria-label="复制提示词">${ico("copy", "ui-ico-sm")}</button>
          </div>
        `;
      } else if (msg.mode === "text_chat" || msg.assistant_text) {
        if (st === "succeeded" && msg.assistant_text) {
          aiBodyHtml = `
            <div class="ai-text-reply" style="white-space:pre-wrap;line-height:1.72;font-size:14px;color:var(--text-primary);padding:10px 4px 12px;word-break:break-word;">${esc(msg.assistant_text)}</div>
            <div class="asset-actions">
              <button class="btn-ghost btn-xs copy-reply-btn" type="button" style="margin-left:auto;" title="复制回复内容">${ico("copy", "ui-ico-xs")}<span>复制回复</span></button>
            </div>
          `;
        } else {
          aiBodyHtml = `
            <div class="ai-text-reply muted-text" style="padding:12px 4px;font-size:13px;">正在思考回复中 (${msg.task_progress || 20}%)...</div>
          `;
        }
      } else {
        aiBodyHtml = `
          <div class="ai-media-frame-wrap">
            <div class="ai-media-frame is-loading" style="aspect-ratio:${frameRatioCss};">
              <div class="shimmer-layer"></div>
              <div class="play-overlay" style="font-size:13px;">正在渲染生成中 (${msg.task_progress || 15}%)...</div>
            </div>
          </div>
          <div class="asset-actions">
            <button class="btn-ghost btn-xs copy-btn copy-icon-only-btn" type="button" style="margin-left:auto;" title="复制实际发送给模型的完整提示词" aria-label="复制提示词">${ico("copy", "ui-ico-sm")}</button>
          </div>
        `;
      }

      turn.innerHTML = `
        <div class="user-bubble-wrap">
          <div style="max-width:78%;display:flex;flex-direction:column;align-items:flex-end;">
            <div class="user-bubble-header">
              ${timeStr ? `<span class="mono-num" style="font-size:11px;color:var(--text-primary);">${esc(timeStr)}</span>` : ""}
              <span class="pill-badge">${esc(metaSpecs.join(" · "))}</span>
              <span class="muted-text" style="font-size:11px;">我</span>
            </div>
            <div class="user-bubble" style="max-width:100%;">
              <div class="user-msg-collapsible">${buildUserInputHtml(msg)}</div>
            </div>
          </div>
        </div>
        <div class="ai-bubble-wrap">
          <div class="ai-bubble-col">
            <div class="ai-bubble-header">
              <span class="pill-badge">${esc(modeLabel)}</span>
              ${timeStr ? `<span class="mono-num ai-ext-time">${esc(timeStr)}</span>` : ""}
              ${durText}
            </div>
            <div class="ai-media-card">
              <div class="ai-card-header">
                <div class="ai-card-header-left">
                  ${statusBadge}
                  ${modelIdText ? `<span class="model-mono-badge" title="调用模型">${esc(modelIdText)}</span>` : ""}
                </div>
              </div>
              ${aiBodyHtml}
            </div>
          </div>
        </div>
      `;

      const inputMedia = Array.isArray(msg.input_media) ? msg.input_media : [];
      turn.querySelectorAll(".user-attach-thumb").forEach((btn) => {
        const idx = Number(btn.dataset.inIdx);
        if (inputMedia[idx]) {
          btn.onclick = () => openLightbox(inputMedia[idx]);
        }
      });

      if (media) {
        const openFn = () => openLightbox(media);
        const frame = turn.querySelector("[data-preview='1']");
        if (frame) frame.onclick = openFn;
        const vb = turn.querySelector(".view-btn");
        if (vb) vb.onclick = openFn;
        const i2vBtn = turn.querySelector(".i2v-btn");
        if (i2vBtn) {
          i2vBtn.onclick = (e) => {
            e.stopPropagation();
            openImageToVideo(media);
          };
        }
        turn.querySelectorAll(".edit-btn").forEach((eb) => {
          eb.onclick = (e) => {
            e.stopPropagation();
            openMediaInEditor(media);
          };
        });
      }
      const crb = turn.querySelector(".copy-reply-btn");
      if (crb && msg.assistant_text) {
        crb.onclick = () => {
          navigator.clipboard.writeText(msg.assistant_text);
          toast("已复制回复内容");
        };
      }
      const rb = turn.querySelector(".retry-btn");
      if (rb) {
        rb.onclick = () => {
          const retryMode = msg.mode || state.mode;
          let account_id = "";
          let model_id = "";
          if (retryMode !== "text_chat") {
            const selVal = document.getElementById("model-select").value;
            if (!selVal || !selVal.includes("::")) {
              toast("请先在底部选择可用模型后重试", true);
              return;
            }
            [account_id, model_id] = selVal.split("::");
          }
          submitPayload({
            mode: retryMode,
            account_id,
            model_id,
            session_id: state.activeSessionId,
            prompt: msg.display_prompt || msg.prompt,
            structured: msg.structured_payload || {},
          });
        };
      }
      const cb = turn.querySelector(".copy-btn");
      if (cb) {
        cb.onclick = () => {
          navigator.clipboard?.writeText(actualModelPrompt).catch(() => {});
          const orig = cb.innerHTML;
          cb.innerHTML = `${ico("check", "ui-ico-sm")}`;
          toast("已复制实际发给模型的完整提示词");
          setTimeout(() => { cb.innerHTML = orig; }, 1600);
        };
      }
      frag.appendChild(turn);
    });

    feed.replaceChildren(frag);
    // Auto-collapse long user messages (> 128px) with expand/collapse toggle
    requestAnimationFrame(() => {
      feed.querySelectorAll(".user-msg-collapsible").forEach((box) => {
        if (box.scrollHeight > 128) {
          box.classList.add("is-collapsed");
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "user-msg-collapse-btn";
          btn.textContent = "展开全部";
          btn.onclick = () => {
            const collapsed = box.classList.toggle("is-collapsed");
            btn.textContent = collapsed ? "展开全部" : "收起";
          };
          box.parentElement.appendChild(btn);
        }
      });
    });
    updateScrollLatestBtn();
  }

  async function refreshPortfolioCount() {
    try {
      const res = await cachedRequest("/api/studio/portfolio?limit=1", { ttlMs: 30000 });
      const badge = document.getElementById("portfolio-count-badge");
      if (badge) badge.textContent = String(res.total || 0);
    } catch (_e) {}
  }

  function renderPortfolioItems(items) {
    const grid = document.getElementById("portfolio-grid");
    if (!grid) return;
    const badge = document.getElementById("portfolio-count-badge");
    if (badge) badge.textContent = String(items.length);

    if (!items.length) {
      grid.innerHTML = `<div class="empty-waterfall" style="grid-column:1/-1;"><p class="muted-text">暂无匹配的作品</p></div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "glass-card portfolio-card pane-fade-in";
      const m = item.media;
      card.innerHTML = `
        <div class="portfolio-thumb">
          <div class="shimmer-layer"></div>
          <img loading="lazy" decoding="async" src="${mediaUrlWithAuth(m.thumb_url || m.file_url)}" alt="work"
               onload="this.classList.add('loaded');if(this.previousElementSibling)this.previousElementSibling.style.display='none';" />
          ${m.media_type === "video" ? `<div class="play-overlay">${ico("play", "ui-ico-lg")}</div>` : ""}
        </div>
        <div class="asset-tags">
          <span class="pill-badge">${esc(MODE_LABELS[item.mode] || item.mode)}</span>
          ${m.storage_type === "webdav" ? `<span class="pill-badge pill-webdav">WebDAV</span>` : ""}
        </div>
        <div class="portfolio-prompt" title="${esc(item.prompt)}">${esc(item.prompt)}</div>
        <div class="asset-actions">
          <button class="btn-ghost btn-xs pf-jump-btn" type="button">跳转原会话</button>
          <button class="btn-primary btn-xs pf-edit-btn" type="button">编辑</button>
        </div>
      `;
      card.querySelector(".portfolio-thumb").onclick = () => openLightbox(m);
      card.querySelector(".pf-edit-btn").onclick = () => {
        if (window.AIVeo3Main) window.AIVeo3Main.switchView("studio");
        openMediaInEditor(m);
      };
      card.querySelector(".pf-jump-btn").onclick = async () => {
        if (window.AIVeo3Main) window.AIVeo3Main.switchView("studio");
        await loadSessionDetail(item.session_id);
        const target = document.getElementById(`turn-${item.turn_index}`);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
      };
      frag.appendChild(card);
    });
    grid.replaceChildren(frag);
  }

  async function loadPortfolio() {
    const grid = document.getElementById("portfolio-grid");
    const q = new URLSearchParams({ category: state.portfolioCat, limit: "80" });
    if (state.portfolioSearch) q.set("q", state.portfolioSearch);
    const path = `/api/studio/portfolio?${q.toString()}`;
    const cached = getCached(path, 30000);
    if (cached) {
      renderPortfolioItems(cached.items || []);
      request(path).then((fresh) => renderPortfolioItems(fresh.items || [])).catch(() => {});
      return;
    }

    if (grid) {
      grid.innerHTML = Array.from({ length: 6 })
        .map(() => `<div class="glass-card skeleton-pf-card"><div class="shimmer-layer"></div></div>`)
        .join("");
    }
    const res = await request(path);
    renderPortfolioItems(res.items || []);
  }

  function openMediaInEditor(media) {
    if (!requireNonGuest("编辑媒体作品")) return;
    state.editTargetMedia = media;
    state.selectedTemplate = null;
    updateTemplateTriggerUI();
    const targetMode = media.media_type === "video" ? "video_edit" : "image_edit";
    expandComposer(true);
    switchMode(targetMode);
    toast(`已载入${media.media_type === "video" ? "视频" : "图片"}进入编辑工作台`);
  }

  async function openImageToVideo(media) {
    if (!requireNonGuest("发起视频创作")) return;
    state.selectedTemplate = null;
    updateTemplateTriggerUI();
    expandComposer(false);
    await switchMode("img2video");
    state.uploadedAssets.first_frame = media;
    renderMediaStripForMode();
    const ta = document.querySelector('#studio-form textarea[name="prompt"]');
    if (ta) setTimeout(() => ta.focus(), 30);
    toast("已载入为首帧参考图，输入动态描述即可生成视频");
  }

  function openLightbox(media) {
    state.lightboxMedia = media;
    const modal = document.getElementById("media-modal");
    const body = document.getElementById("modal-media-body");
    const url = mediaUrlWithAuth(media.file_url);
    const isVideo = media.media_type === "video";
    document.getElementById("modal-media-title").textContent = isVideo ? "视频预览" : "图片预览";
    document.getElementById("modal-media-meta").textContent = media.size_bytes
      ? `${(media.size_bytes / 1024 / 1024).toFixed(2)} MB`
      : "";
    const dlBtn = document.getElementById("modal-download-btn");
    dlBtn.href = `${url}${url.includes("?") ? "&" : "?"}download=1`;
    dlBtn.textContent = isVideo ? "下载原视频" : "下载原图";
    document.getElementById("modal-edit-btn").textContent = isVideo ? "进入视频编辑" : "进入图片编辑";

    if (window.AIVeo3Player) window.AIVeo3Player.destroyActive();
    body.innerHTML = "";
    if (isVideo) {
      if (window.AIVeo3Player) {
        const hlsBase = media.hls_url || `/api/media/${media.id}/hls/index.m3u8`;
        window.AIVeo3Player.mount(body, {
          hlsUrl: mediaUrlWithAuth(hlsBase),
          fallbackUrl: url,
          posterUrl: media.thumb_url ? mediaUrlWithAuth(media.thumb_url) : "",
          decodeMode: window.AIVeo3Main?.getVideoDecodeMode?.() || "hardware",
        });
      } else {
        body.innerHTML = `<div class="shimmer-layer" id="modal-shimmer"></div>`;
        const video = document.createElement("video");
        video.controls = true;
        video.autoplay = true;
        video.playsInline = true;
        video.src = url;
        video.onloadeddata = () => document.getElementById("modal-shimmer")?.remove();
        body.appendChild(video);
      }
    } else {
      body.innerHTML = `<div class="shimmer-layer" id="modal-shimmer"></div>`;
      const img = document.createElement("img");
      img.src = url;
      img.onload = () => document.getElementById("modal-shimmer")?.remove();
      body.appendChild(img);
    }
    modal.classList.remove("hidden");
  }

  function closeLightbox() {
    if (window.AIVeo3Player) window.AIVeo3Player.destroyActive();
    document.getElementById("media-modal").classList.add("hidden");
    document.getElementById("modal-media-body").innerHTML = "";
    state.lightboxMedia = null;
  }

  /* ================================================================
     Stitch-Style Brush Mask Editor (Image & Video Local Inpainting)
     ================================================================ */
  const maskEditor = {
    tool: "brush",
    brushSize: 34,
    drawing: false,
    lastPt: null,
    undoStack: [],
    naturalW: 1024,
    naturalH: 1024,
    initialized: false,
  };

  function getSelectedModelObject() {
    const sel = document.getElementById("model-select");
    if (!sel || !sel.value || !sel.value.includes("::")) return null;
    const [accId, modId] = sel.value.split("::");
    return (state.models || []).find((m) => m.account_id === accId && m.model_id === modId) || null;
  }

  function updateBrushSupportBanner() {
    const openBtn = document.getElementById("open-brush-editor-btn");
    const clearBtn = document.getElementById("clear-brush-mask-btn");
    const thumb = document.getElementById("brush-mask-thumb");
    if (!openBtn) return;

    const model = getSelectedModelObject();
    const supported = !!(model && (model.supports_canvas_edit || model.supports_mask_edit));

    // Clean visibility: show ONLY the action button when supported; hide completely otherwise
    openBtn.classList.toggle("hidden", !supported);

    const maskAsset = state.uploadedAssets.mask_media_id;
    if (maskAsset && supported) {
      if (clearBtn) clearBtn.classList.remove("hidden");
      if (thumb) {
        thumb.src = mediaUrlWithAuth(maskAsset.thumb_url || maskAsset.file_url);
        thumb.classList.remove("hidden");
      }
    } else {
      if (clearBtn) clearBtn.classList.add("hidden");
      if (thumb) thumb.classList.add("hidden");
    }
  }

  function bindMaskEditorEventsOnce() {
    if (maskEditor.initialized) return;
    maskEditor.initialized = true;

    const modal = document.getElementById("mask-editor-modal");
    const closeBtn = document.getElementById("mask-editor-close-btn");
    const brushBtn = document.getElementById("mask-tool-brush");
    const eraserBtn = document.getElementById("mask-tool-eraser");
    const sizeSlider = document.getElementById("mask-brush-size");
    const sizeVal = document.getElementById("mask-brush-size-val");
    const undoBtn = document.getElementById("mask-undo-btn");
    const clearBtn = document.getElementById("mask-clear-btn");
    const applyBtn = document.getElementById("mask-apply-btn");
    const drawCanvas = document.getElementById("mask-draw-canvas");
    if (!modal || !drawCanvas) return;

    const closeMaskModal = () => modal.classList.add("hidden");
    if (closeBtn) closeBtn.onclick = closeMaskModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeMaskModal();
    };

    const setTool = (t) => {
      maskEditor.tool = t;
      brushBtn?.classList.toggle("active", t === "brush");
      eraserBtn?.classList.toggle("active", t === "eraser");
    };
    if (brushBtn) brushBtn.onclick = () => setTool("brush");
    if (eraserBtn) eraserBtn.onclick = () => setTool("eraser");

    if (sizeSlider) {
      sizeSlider.oninput = () => {
        maskEditor.brushSize = parseInt(sizeSlider.value, 10) || 34;
        if (sizeVal) sizeVal.textContent = `${maskEditor.brushSize}px`;
      };
    }

    const pushUndo = () => {
      const ctx = drawCanvas.getContext("2d");
      if (!ctx) return;
      try {
        maskEditor.undoStack.push(ctx.getImageData(0, 0, drawCanvas.width, drawCanvas.height));
        if (maskEditor.undoStack.length > 25) maskEditor.undoStack.shift();
      } catch (_e) {}
    };

    if (undoBtn) {
      undoBtn.onclick = () => {
        const ctx = drawCanvas.getContext("2d");
        if (!ctx || !maskEditor.undoStack.length) return;
        const prev = maskEditor.undoStack.pop();
        ctx.putImageData(prev, 0, 0);
      };
    }
    if (clearBtn) {
      clearBtn.onclick = () => {
        pushUndo();
        const ctx = drawCanvas.getContext("2d");
        ctx?.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
      };
    }

    const getCanvasPoint = (ev) => {
      const rect = drawCanvas.getBoundingClientRect();
      const scaleX = drawCanvas.width / Math.max(1, rect.width);
      const scaleY = drawCanvas.height / Math.max(1, rect.height);
      return {
        x: (ev.clientX - rect.left) * scaleX,
        y: (ev.clientY - rect.top) * scaleY,
        scale: (scaleX + scaleY) * 0.5,
      };
    };

    const paintSegment = (from, to, scale) => {
      const ctx = drawCanvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(4, maskEditor.brushSize * scale);
      if (maskEditor.tool === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.strokeStyle = "rgba(0,0,0,1)";
      } else {
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = "rgba(96, 165, 250, 0.72)";
      }
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.restore();
    };

    drawCanvas.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      drawCanvas.setPointerCapture(ev.pointerId);
      pushUndo();
      maskEditor.drawing = true;
      const pt = getCanvasPoint(ev);
      maskEditor.lastPt = pt;
      paintSegment(pt, { x: pt.x + 0.1, y: pt.y + 0.1 }, pt.scale);
    });
    drawCanvas.addEventListener("pointermove", (ev) => {
      if (!maskEditor.drawing || !maskEditor.lastPt) return;
      ev.preventDefault();
      const pt = getCanvasPoint(ev);
      paintSegment(maskEditor.lastPt, pt, pt.scale);
      maskEditor.lastPt = pt;
    });
    const endStroke = () => {
      maskEditor.drawing = false;
      maskEditor.lastPt = null;
    };
    drawCanvas.addEventListener("pointerup", endStroke);
    drawCanvas.addEventListener("pointercancel", endStroke);

    if (applyBtn) {
      applyBtn.onclick = async () => {
        const ctx = drawCanvas.getContext("2d");
        if (!ctx) return;
        const srcData = ctx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
        let hasPainted = false;
        for (let i = 3; i < srcData.data.length; i += 4) {
          if (srcData.data[i] > 10) {
            hasPainted = true;
            break;
          }
        }
        if (!hasPainted) {
          toast("请先涂抹需要重绘的区域", true);
          return;
        }
        applyBtn.disabled = true;
        applyBtn.textContent = "上传蒙版中...";
        try {
          const curModel = getSelectedModelObject();
          const isComposite = curModel && curModel.mask_mode === "composite_inpaint";
          const outCanvas = document.createElement("canvas");
          outCanvas.width = maskEditor.naturalW;
          outCanvas.height = maskEditor.naturalH;
          const octx = outCanvas.getContext("2d");

          if (isComposite) {
            const bgCanvas = document.getElementById("mask-bg-canvas");
            if (bgCanvas) {
              octx.drawImage(bgCanvas, 0, 0, outCanvas.width, outCanvas.height);
            }
            octx.drawImage(drawCanvas, 0, 0, outCanvas.width, outCanvas.height);
            const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, "image/png"));
            const compFile = new File([blob], `canvas_inpaint_${Date.now()}.png`, { type: "image/png" });
            const uploaded = await uploadFile(compFile, state.activeSessionId || "");
            state.uploadedAssets.composite_source_media_id = uploaded;
            state.uploadedAssets.mask_media_id = uploaded;
            state.compositeInpaintActive = true;
            updateBrushSupportBanner();
            closeMaskModal();
            toast("画布局部标注已合成并应用");
          } else {
            octx.fillStyle = "#000000";
            octx.fillRect(0, 0, outCanvas.width, outCanvas.height);

            const maskTmp = document.createElement("canvas");
            maskTmp.width = drawCanvas.width;
            maskTmp.height = drawCanvas.height;
            const tctx = maskTmp.getContext("2d");
            const bin = tctx.createImageData(drawCanvas.width, drawCanvas.height);
            for (let i = 0; i < srcData.data.length; i += 4) {
              const on = srcData.data[i + 3] > 10;
              bin.data[i] = on ? 255 : 0;
              bin.data[i + 1] = on ? 255 : 0;
              bin.data[i + 2] = on ? 255 : 0;
              bin.data[i + 3] = on ? 255 : 0;
            }
            tctx.putImageData(bin, 0, 0);
            octx.drawImage(maskTmp, 0, 0, outCanvas.width, outCanvas.height);

            const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, "image/png"));
            const maskFile = new File([blob], `brush_mask_${Date.now()}.png`, { type: "image/png" });
            const uploaded = await uploadFile(maskFile, state.activeSessionId || "");
            state.uploadedAssets.mask_media_id = uploaded;
            state.compositeInpaintActive = false;
            delete state.uploadedAssets.composite_source_media_id;
            updateBrushSupportBanner();
            closeMaskModal();
            toast("画布蒙版已应用");
          }
        } catch (err) {
          toast(err.message || "蒙版上传失败", true);
        } finally {
          applyBtn.disabled = false;
          applyBtn.innerHTML = `${ico("check", "ui-ico-sm")}<span>应用蒙版</span>`;
        }
      };
    }
  }

  function openMaskEditor() {
    if (!requireNonGuest("使用画布编辑")) return;
    const src = state.uploadedAssets.source_media_id;
    if (!src) {
      toast("请先上传待编辑源素材，再打开画布编辑", true);
      return;
    }
    const model = getSelectedModelObject();
    if (!model || !(model.supports_canvas_edit || model.supports_mask_edit)) return;
    bindMaskEditorEventsOnce();
    const modal = document.getElementById("mask-editor-modal");
    const bgCanvas = document.getElementById("mask-bg-canvas");
    const drawCanvas = document.getElementById("mask-draw-canvas");
    if (!modal || !bgCanvas || !drawCanvas) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      maskEditor.naturalW = img.naturalWidth || 1024;
      maskEditor.naturalH = img.naturalHeight || 1024;
      const maxW = Math.min(820, window.innerWidth - 64);
      const maxH = Math.min(540, window.innerHeight - 240);
      const ratio = Math.min(maxW / maskEditor.naturalW, maxH / maskEditor.naturalH, 1);
      const cw = Math.max(240, Math.round(maskEditor.naturalW * ratio));
      const ch = Math.max(180, Math.round(maskEditor.naturalH * ratio));
      bgCanvas.width = cw;
      bgCanvas.height = ch;
      drawCanvas.width = cw;
      drawCanvas.height = ch;
      const bgCtx = bgCanvas.getContext("2d");
      bgCtx.clearRect(0, 0, cw, ch);
      bgCtx.drawImage(img, 0, 0, cw, ch);
      const drawCtx = drawCanvas.getContext("2d");
      drawCtx.clearRect(0, 0, cw, ch);
      maskEditor.undoStack = [];
      modal.classList.remove("hidden");
    };
    img.onerror = () => toast("无法加载源素材用于画布编辑", true);
    // For video assets, use thumb_url frame as canvas backdrop; for images use file_url/thumb_url
    const srcUrl = src.media_type === "video" ? (src.thumb_url || src.file_url) : (src.file_url || src.thumb_url);
    img.src = mediaUrlWithAuth(srcUrl);
  }

  window.AIVeo3Studio = {
    init,
    switchMode,
    refreshModels,
    loadPortfolio,
    openLightbox,
    closeDrawer,
    openHistoryModal,
    closeHistoryModal,
    closeComposerPopovers,
    scrollToLatest,
  };
})();
