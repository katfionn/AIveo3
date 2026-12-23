/* AIVeo3 Creative Studio v2.4.0 — Progressive Disclosure Composer, Obsidian Color Palette, SWR Zero-Flash Waterfall & Mask Studio */

(function () {
  const { request, cachedRequest, getCached, invalidateCache, uploadFile, toast, mediaUrlWithAuth } = window.AIVeo3API;

  const CAP_GROUPS = {
    video: ["text2video", "img2video", "video_edit"],
    image: ["text2image", "image_edit"],
    commercial: ["tvc", "ecommerce"],
  };

  const MODE_HINTS = {
    text2video: "纯文本描述生成视频",
    img2video: "首帧参考图驱动视频生成",
    video_edit: "源视频续写、首尾帧过渡或重绘",
    text2image: "文生高清图像与调色控制",
    image_edit: "原图修改、风格重构与画笔局部重绘",
    tvc: "TVC 广告结构化分镜制片",
    ecommerce: "全球电商多平台与跨文化合规主图",
  };

  const MODE_LABELS = {
    text2video: "文生视频",
    img2video: "图生视频",
    video_edit: "视频编辑",
    text2image: "文生图",
    image_edit: "图片编辑",
    tvc: "TVC 广告制片",
    ecommerce: "全球电商产品图",
  };

  const STRUCTURED_FIELD_LABELS = {
    product_name: "产品名称",
    core_selling_points: "核心卖点",
    style_tone: "广告风格",
    aspect_ratio: "画幅比例",
    camera_rhythm: "镜头节奏",
    voice_tone: "音色/旁白",
    usage_scenario: "使用场景",
    brand_slogan: "品牌 Slogan",
    platform_id: "目标平台",
    market_id: "目标市场",
    visual_style: "视觉风格",
    copy_highlights: "重点说明",
    forbidden_elements: "禁用元素",
  };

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
    negativePrompt: "",
    // Color palette state
    selectedPalette: null,
    paletteTab: "all",
    customPalettes: [],
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function groupForMode(mode) {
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
    }

    bindStaticEvents();
    initComposerInteractions();
    initComposerClearanceObserver();
    renderCapabilityGroups();
    updatePaletteTriggerUI();

    try {
      await loadSessions();
      if (!state.activeSessionId) {
        await createNewSession();
      }
    } catch (e) {
      toast(e?.message || "加载会话失败", true);
    }

    await switchMode(state.mode);
    syncComposerClearance();
    scrollToLatest("instant");
    refreshPortfolioCount();

    // Idle pre-warm all capability model lists so switching modes is 0ms instant
    prewarmModelsCache();
  }

  function prewarmModelsCache() {
    const allModes = ["text2video", "img2video", "video_edit", "text2image", "image_edit", "tvc", "ecommerce"];
    const run = () => {
      allModes.forEach((cap, idx) => {
        if (cap === state.mode) return;
        const path = `/api/models?capability=${encodeURIComponent(cap)}`;
        if (getCached(path, 60000)) return;
        setTimeout(() => {
          request(path).catch(() => {});
        }, 120 * idx);
      });
    };
    if (window.requestIdleCallback) {
      window.requestIdleCallback(run, { timeout: 1500 });
    } else {
      setTimeout(run, 400);
    }
  }

  function closeComposerPopovers(exceptId = "") {
    const ids = ["composer-submode-popover", "composer-settings-popover", "palette-popover"];
    ids.forEach((id) => {
      if (id === exceptId) return;
      document.getElementById(id)?.classList.add("hidden");
    });
    if (exceptId !== "composer-settings-popover") {
      document.getElementById("composer-settings-backdrop")?.classList.add("hidden");
      document.getElementById("composer-settings-btn")?.setAttribute("aria-expanded", "false");
    }
    if (exceptId !== "palette-popover") {
      document.getElementById("palette-backdrop")?.classList.add("hidden");
    }
    if (exceptId !== "composer-submode-popover") {
      document.getElementById("composer-submode-btn")?.setAttribute("aria-expanded", "false");
    }
  }

  function positionFloatingPopover(anchorEl, popoverEl, alignRight = false) {
    if (!anchorEl || !popoverEl) return;
    if (isMobileViewport()) {
      // Mobile uses docked bottom sheet CSS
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
      }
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

    // Left Domain Rail clicks
    document.querySelectorAll("#cap-group-tabs .domain-rail-btn").forEach((btn) => {
      btn.onclick = () => {
        const grp = btn.dataset.group;
        state.group = grp;
        const firstMode = (CAP_GROUPS[grp] || ["text2video"])[0];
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
        if (e.target === palClear) return;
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
        e.target.closest("#composer-submode-popover, #composer-settings-popover, #palette-popover, #composer-submode-btn, #composer-settings-btn, #composer-palette-btn")
      ) {
        return;
      }
      closeComposerPopovers();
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
    const allowed = CAP_GROUPS[state.group] || ["text2video"];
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
            ${active ? '<span class="submode-pop-check" aria-hidden="true">✓</span>' : ""}
          </button>
        `;
      })
      .join("");

    list.querySelectorAll("[data-submode-id]").forEach((btn) => {
      btn.onclick = () => {
        const mid = btn.dataset.submodeId;
        closeComposerPopovers();
        switchMode(mid);
      };
    });
  }

  function updateSettingsSummaryPill() {
    const el = document.getElementById("composer-settings-summary");
    if (!el) return;
    const m = state.mode;
    const isVideo = m === "text2video" || m === "img2video" || m === "video_edit";
    if (m === "ecommerce") {
      el.textContent = "电商规格";
    } else if (m === "tvc") {
      el.textContent = `${state.aspectRatio} · TVC`;
    } else if (isVideo) {
      el.textContent = `${state.aspectRatio} · ${state.durationSec}s`;
    } else {
      el.textContent = state.negativePrompt ? `${state.aspectRatio} · 含反向词` : `${state.aspectRatio} · 图像`;
    }
  }

  function renderSettingsPopover() {
    const body = document.getElementById("composer-settings-body");
    const sub = document.getElementById("settings-popover-sub");
    if (!body) return;

    const m = state.mode;
    const isVideo = m === "text2video" || m === "img2video" || m === "video_edit";
    const ratios = m === "tvc" || m === "video_edit"
      ? ASPECT_RATIOS_ALL.filter((r) => r.id === "16:9" || r.id === "9:16")
      : ASPECT_RATIOS_ALL;

    if (!ratios.some((r) => r.id === state.aspectRatio)) {
      state.aspectRatio = ratios[0].id;
    }

    if (sub) {
      sub.textContent = `${MODE_LABELS[m] || m} · 参数与模型配置`;
    }

    const sel = document.getElementById("model-select");
    const currentModelVal = sel ? sel.value : "";

    // Model cards section (always helpful on mobile, compact quick-switch on desktop too)
    const modelSectionHtml = `
      <div class="settings-section mobile-only-block">
        <div class="settings-section-label">创作模型</div>
        <div class="settings-model-cards">
          ${
            state.models.length
              ? state.models
                  .map((mod) => {
                    const val = `${mod.account_id}::${mod.model_id}`;
                    const active = val === currentModelVal;
                    return `
                      <button type="button" class="settings-model-card${active ? " active" : ""}" data-set-model="${esc(val)}">
                        <div class="smc-name">${esc(mod.model_name)}</div>
                        <div class="smc-sub">${esc(mod.account_name)}${mod.supports_mask_edit ? " · 支持画笔" : ""}</div>
                      </button>
                    `;
                  })
                  .join("")
              : `<div class="muted-text" style="padding:8px 0;">暂无支持当前模式的已配置模型</div>`
          }
        </div>
      </div>
    `;

    const ratioSectionHtml =
      m === "ecommerce"
        ? `<div class="settings-section"><div class="muted-text">电商模式的画幅比例由表单内「目标电商平台」自动锁定，以符合平台审核规范。</div></div>`
        : `
          <div class="settings-section">
            <div class="settings-section-label">画幅比例</div>
            <div class="ratio-grid">
              ${ratios
                .map(
                  (r) => `
                  <button type="button" class="ratio-chip${state.aspectRatio === r.id ? " active" : ""}" data-ratio="${r.id}">
                    <span class="ratio-frame-ico" style="width:${r.w}px;height:${r.h}px;"></span>
                    <span class="ratio-chip-txt">${r.label}</span>
                  </button>
                `
                )
                .join("")}
            </div>
          </div>
        `;

    const durationSectionHtml = isVideo
      ? `
        <div class="settings-section">
          <div class="settings-section-head">
            <span class="settings-section-label">生成时长</span>
            <span class="mono-num settings-val-badge">${state.durationSec}s</span>
          </div>
          <div class="duration-pills">
            ${VIDEO_DURATIONS.map(
              (d) => `<button type="button" class="duration-pill${state.durationSec === d ? " active" : ""}" data-dur="${d}">${d}s</button>`
            ).join("")}
          </div>
        </div>
      `
      : "";

    const negSectionHtml =
      m === "text2image"
        ? `
          <div class="settings-section">
            <div class="settings-section-label">反向提示词（可选）</div>
            <input type="text" id="settings-neg-input" class="glass-input" value="${esc(state.negativePrompt)}" placeholder="例：模糊、低清晰度、水印、畸形手指" />
          </div>
        `
        : "";

    body.innerHTML = `${modelSectionHtml}${ratioSectionHtml}${durationSectionHtml}${negSectionHtml}`;

    body.querySelectorAll("[data-set-model]").forEach((btn) => {
      btn.onclick = () => {
        if (sel) {
          sel.value = btn.dataset.setModel;
          if (window.AIVeo3UI) window.AIVeo3UI.syncSelect(sel);
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        body.querySelectorAll("[data-set-model]").forEach((b) => b.classList.toggle("active", b === btn));
        updateBrushSupportBanner();
      };
    });

    body.querySelectorAll("[data-ratio]").forEach((btn) => {
      btn.onclick = () => {
        state.aspectRatio = btn.dataset.ratio;
        body.querySelectorAll("[data-ratio]").forEach((b) => b.classList.toggle("active", b === btn));
        // Sync hidden form select if present (e.g. TVC)
        const formRatio = document.querySelector('#studio-form select[name="aspect_ratio"], #studio-form input[name="aspect_ratio"]');
        if (formRatio) formRatio.value = state.aspectRatio;
        updateSettingsSummaryPill();
      };
    });

    body.querySelectorAll("[data-dur]").forEach((btn) => {
      btn.onclick = () => {
        state.durationSec = parseInt(btn.dataset.dur, 10) || 5;
        body.querySelectorAll("[data-dur]").forEach((b) => b.classList.toggle("active", b === btn));
        const valBadge = body.querySelector(".settings-val-badge");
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
          ${isActive ? '<span class="palette-selected-badge">✓ 已选</span>' : ""}
          ${pal.isCustom ? `<button type="button" class="palette-del-btn" data-del-pal="${esc(pal.id)}" title="删除自定义配色">✕</button>` : ""}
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
        <span class="palette-add-plus">+</span>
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
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        document.getElementById("studio-form")?.requestSubmit();
      }
    });
  }

  function initComposerInteractions() {
    const dock = document.getElementById("morph-composer");
    const quickInp = document.getElementById("composer-quick-input");
    const pillBadge = document.getElementById("pill-mode-badge");
    const pillAttach = document.getElementById("pill-expand-attach-btn");
    const pillSubmit = document.getElementById("pill-quick-submit-btn");
    const collapseBtn = document.getElementById("composer-collapse-btn");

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
    if (collapseBtn) collapseBtn.onclick = () => collapseComposer();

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
      btn.classList.toggle("active", btn.dataset.group === state.group);
    });
    const meta = getModeBadgeMeta(state.mode);
    const subIco = document.getElementById("composer-submode-icon");
    const subLbl = document.getElementById("composer-submode-label");
    if (subIco) subIco.textContent = meta.icon;
    if (subLbl) subLbl.textContent = MODE_LABELS[state.mode] || state.mode;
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
    if (window.AIVeo3UI) window.AIVeo3UI.syncSelect(sel);
    sel.onchange = () => updateBrushSupportBanner();
    updateBrushSupportBanner();
  }

  async function switchMode(mode) {
    state.mode = mode;
    state.group = groupForMode(mode);
    state.uploadedAssets = {};
    if (mode !== "video_edit" && mode !== "image_edit") {
      state.editTargetMedia = null;
    }

    // Frame-1 synchronous UI update (zero network blocking, zero flash!)
    renderCapabilityGroups();
    const pillLbl = document.getElementById("pill-mode-label");
    const pillIco = document.getElementById("pill-mode-icon");
    if (pillLbl) pillLbl.textContent = MODE_LABELS[mode] || mode;
    if (pillIco) pillIco.textContent = getModeBadgeMeta(mode).icon;
    const hintEl = document.getElementById("composer-mode-hint");
    if (hintEl) hintEl.textContent = MODE_HINTS[mode] || "";

    renderModeFormFields();
    updateSettingsSummaryPill();
    if (window.AIVeo3UI) {
      window.AIVeo3UI.upgradeSelects(document.getElementById("morph-composer"));
    }
    bindExpandedTextareaKeydown();
    syncComposerClearance();

    // Instant SWR model load
    await loadModelsForCapability(mode);
  }

  async function loadModelsForCapability(capability) {
    const seq = ++state.modelsReqSeq;
    const path = `/api/models?capability=${encodeURIComponent(capability)}`;
    const cached = getCached(path, 120000);
    if (cached) {
      applyModelsToSelect(cached.models || []);
      // Silent background refresh
      request(path)
        .then((fresh) => {
          if (seq !== state.modelsReqSeq || state.mode !== capability) return;
          if (JSON.stringify(fresh.models || []) !== JSON.stringify(state.models)) {
            applyModelsToSelect(fresh.models || []);
          }
        })
        .catch(() => {});
      return;
    }

    // Cold load: non-blocking inline loading text inside model pill
    const sel = document.getElementById("model-select");
    if (sel) {
      sel.innerHTML = `<option value="">加载模型中...</option>`;
      if (window.AIVeo3UI) window.AIVeo3UI.syncSelect(sel);
    }
    try {
      const res = await request(path);
      if (seq !== state.modelsReqSeq || state.mode !== capability) return;
      applyModelsToSelect(res.models || []);
    } catch (err) {
      if (seq !== state.modelsReqSeq) return;
      applyModelsToSelect([]);
      toast(err.message || "加载模型列表失败", true);
    }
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
                : `<span class="media-slot-plus">+</span>`
            }
          </span>
          <span class="media-slot-label" id="fname-${key}">
            ${existing ? esc(existing.filename) : `${esc(label)}${required ? "*" : ""}`}
          </span>
        </label>
        ${
          existing
            ? `<button type="button" class="media-slot-clear" data-clear-key="${key}" title="移除素材" aria-label="移除素材">✕</button>`
            : ""
        }
      </div>
    `;
  }

  function bindUploadInputs() {
    document.querySelectorAll(".upload-input").forEach((inp) => {
      inp.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const key = inp.dataset.uploadKey;
        const nameEl = document.getElementById(`fname-${key}`);
        if (nameEl) nameEl.textContent = "上传中...";
        try {
          const media = await uploadFile(file, state.activeSessionId || "");
          state.uploadedAssets[key] = media;
          if (key === "source_media_id" && state.mode === "image_edit") {
            delete state.uploadedAssets.mask_media_id;
          }
          renderMediaStripForMode();
          updateBrushSupportBanner();
          toast("素材上传成功");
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

  function renderMediaStripForMode() {
    const strip = document.getElementById("composer-media-strip");
    if (!strip) return;
    const m = state.mode;

    if (m === "img2video") {
      strip.innerHTML = renderMediaSlotChip("first_frame", "首帧图", true, "image/*");
    } else if (m === "video_edit") {
      strip.innerHTML =
        renderMediaSlotChip("source_media_id", "源视频", true, "video/*", state.editTargetMedia) +
        renderMediaSlotChip("last_frame_media_id", "尾帧参考", false, "image/*");
    } else if (m === "image_edit") {
      strip.innerHTML = `
        ${renderMediaSlotChip("source_media_id", "源图片", true, "image/*", state.editTargetMedia)}
        ${renderMediaSlotChip("extra_ref_image", "融合参考", false, "image/*")}
        <button type="button" id="open-brush-editor-btn" class="composer-ctl-pill brush-open-btn" title="涂抹局部重绘蒙版">
          <span>🖌</span>
          <span>画笔编辑</span>
        </button>
        <img id="brush-mask-thumb" class="brush-mask-thumb hidden" alt="画笔蒙版预览" />
        <button type="button" id="clear-brush-mask-btn" class="btn-ghost btn-xs hidden">清除蒙版</button>
        <span id="brush-support-pill" class="brush-support-pill"></span>
      `;
      document.getElementById("open-brush-editor-btn")?.addEventListener("click", openMaskEditor);
      document.getElementById("clear-brush-mask-btn")?.addEventListener("click", () => {
        delete state.uploadedAssets.mask_media_id;
        updateBrushSupportBanner();
        toast("已清除画笔蒙版");
      });
    } else if (m === "tvc") {
      strip.innerHTML =
        renderMediaSlotChip("product_image_id", "产品主图", true, "image/*") +
        renderMediaSlotChip("spokesperson_image_id", "代言人/模特", false, "image/*") +
        renderMediaSlotChip("scene_image_id", "场景参考", false, "image/*");
    } else if (m === "ecommerce") {
      strip.innerHTML =
        renderMediaSlotChip("product_image_id", "产品主图", true, "image/*") +
        renderMediaSlotChip("model_image_id", "模特参考", false, "image/*") +
        renderMediaSlotChip("composition_ref_id", "构图参考", false, "image/*");
    } else {
      strip.innerHTML = `<span class="composer-strip-tip muted-text">Enter 发送 · Shift+Enter 换行</span>`;
    }

    bindUploadInputs();
    if (m === "image_edit") updateBrushSupportBanner();
  }

  function renderModeFormFields() {
    const container = document.getElementById("mode-form-fields");
    const m = state.mode;

    if (m === "tvc") {
      const styles = state.presets.tvc.styles;
      const rhythms = state.presets.tvc.camera_rhythms;
      container.innerHTML = `
        <div class="policy-banner"><strong>TVC 结构化制片模板：</strong>锁定必填/选填字段，系统自动编排电影级分镜指令，底部栏上传产品与参考图。</div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>产品名称<span class="req-star">*</span></label>
            <input name="product_name" class="glass-input" placeholder="例如：极光陶瓷降噪耳机 Pro" required />
          </div>
          <div class="field-group">
            <label>广告美学风格<span class="req-star">*</span></label>
            <select name="style_tone" class="glass-select">
              ${styles.map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field-group">
          <label>核心产品特色与卖点<span class="req-star">*</span></label>
          <textarea name="core_selling_points" class="glass-textarea compact-ta" placeholder="例：航天级微晶陶瓷机身、-52dB 主动降噪、48小时超长续航" required></textarea>
        </div>
        <div class="form-grid-3">
          <div class="field-group">
            <label>镜头节奏<span class="opt-tag">(选填)</span></label>
            <select name="camera_rhythm" class="glass-select">
              ${rhythms.map((r) => `<option value="${r.id}">${esc(r.label)}</option>`).join("")}
            </select>
          </div>
          <div class="field-group">
            <label>音色 / 旁白<span class="opt-tag">(选填)</span></label>
            <input name="voice_tone" class="glass-input" placeholder="例：低沉磁性男声" />
          </div>
          <div class="field-group">
            <label>品牌 Slogan<span class="opt-tag">(选填)</span></label>
            <input name="brand_slogan" class="glass-input" placeholder="例：静界之外，听见未来" />
          </div>
        </div>
        <div class="field-group">
          <label>产品使用场景<span class="opt-tag">(选填)</span></label>
          <input name="usage_scenario" class="glass-input" placeholder="例：雨夜高空落地窗书房，戴上耳机瞬间喧嚣静音" />
        </div>
        <input type="hidden" name="aspect_ratio" value="${esc(state.aspectRatio)}" />
      `;
      renderMediaStripForMode();
      return;
    }

    if (m === "ecommerce") {
      const platforms = state.presets.ecommerce.platforms;
      const markets = state.presets.ecommerce.markets;
      const styles = state.presets.ecommerce.visual_styles;
      container.innerHTML = `
        <div id="eco-policy-preview" class="policy-banner"></div>
        <div class="form-grid-3">
          <div class="field-group">
            <label>目标电商平台与比例<span class="req-star">*</span></label>
            <select name="platform_id" id="eco-platform-select" class="glass-select">
              ${platforms.map((p) => `<option value="${p.id}">${esc(p.name)} (${p.aspect_ratio})</option>`).join("")}
            </select>
          </div>
          <div class="field-group">
            <label>目标国家 / 市场<span class="req-star">*</span></label>
            <select name="market_id" id="eco-market-select" class="glass-select">
              ${markets.map((mk) => `<option value="${mk.id}">${esc(mk.name)}</option>`).join("")}
            </select>
          </div>
          <div class="field-group">
            <label>视觉拍摄风格<span class="req-star">*</span></label>
            <select name="visual_style" class="glass-select">
              ${styles.map((v) => `<option value="${v.id}">${esc(v.label)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>材质与重点突出说明<span class="opt-tag">(选填)</span></label>
            <input name="copy_highlights" class="glass-input" placeholder="例：保留真丝垂坠光泽，突出金属搭扣细节" />
          </div>
          <div class="field-group">
            <label>自定义禁止元素<span class="opt-tag">(选填)</span></label>
            <input name="forbidden_elements" class="glass-input" placeholder="例：不要出现水印、文字标签或多余配饰" />
          </div>
        </div>
      `;
      const updatePolicyBanner = () => {
        const plat = platforms.find((x) => x.id === document.getElementById("eco-platform-select").value);
        const mkt = markets.find((x) => x.id === document.getElementById("eco-market-select").value);
        document.getElementById("eco-policy-preview").innerHTML = `
          <div><strong>平台规范 (${esc(plat.name)})：</strong>${plat.aspect_ratio} · ${plat.resolution}</div>
          <div style="margin-top:3px;"><strong>内置跨文化合规 (${esc(mkt.name)})：</strong>${esc(mkt.policy_summary)}</div>
        `;
      };
      document.getElementById("eco-platform-select").onchange = updatePolicyBanner;
      document.getElementById("eco-market-select").onchange = updatePolicyBanner;
      updatePolicyBanner();
      renderMediaStripForMode();
      return;
    }

    // Clean uncluttered prompt area for text2video / img2video / video_edit / text2image / image_edit
    const placeholders = {
      text2video: "描述画面主体、光影氛围、镜头运动与叙事节奏...",
      img2video: "上传首帧图后，描述镜头推进、主体动作与光影变化...",
      video_edit: "输入视频编辑或续写指令，例如：向后推镜头 5 秒，天色渐变为赛博霓虹黄昏...",
      text2image: "描述你想生成的画面构图、光影质感与细节，可在上方选择调色盘控制色调...",
      image_edit: "输入图片编辑指令，如需局部重绘请先在下方上传源图并点击「画笔编辑」...",
    };

    container.innerHTML = `
      <div class="composer-prompt-wrap">
        <textarea name="prompt" class="composer-main-textarea" placeholder="${esc(placeholders[m] || placeholders.text2video)}" required></textarea>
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
    const selVal = document.getElementById("model-select").value;
    if (!selVal || !selVal.includes("::")) {
      toast("请先选择可用模型", true);
      return;
    }
    const [account_id, model_id] = selVal.split("::");
    const fd = new FormData(e.target);
    const paletteDirective = buildPaletteDirective();
    const rawPrompt = (fd.get("prompt") || "").toString();

    const payload = {
      mode: state.mode,
      account_id,
      model_id,
      session_id: state.activeSessionId,
      aspect_ratio: state.aspectRatio || fd.get("aspect_ratio") || "16:9",
      duration_sec: state.durationSec || parseInt(fd.get("duration_sec") || "5", 10),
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
        style_tone: fd.get("style_tone") || "luxury",
        aspect_ratio: state.aspectRatio || "16:9",
        camera_rhythm: fd.get("camera_rhythm") || "hero_reveal",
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
        platform_id: fd.get("platform_id") || "",
        market_id: fd.get("market_id") || "",
        visual_style: fd.get("visual_style") || "",
        copy_highlights: paletteDirective ? `${baseHighlights}${paletteDirective}`.trim() : baseHighlights,
        forbidden_elements: fd.get("forbidden_elements") || "",
      };
    } else if (state.mode === "video_edit") {
      payload.source_media_id = state.uploadedAssets.source_media_id?.id || "";
      payload.last_frame_media_id = state.uploadedAssets.last_frame_media_id?.id || null;
    } else if (state.mode === "image_edit") {
      payload.source_media_id = state.uploadedAssets.source_media_id?.id || "";
      if (state.uploadedAssets.mask_media_id?.id) {
        payload.mask_media_id = state.uploadedAssets.mask_media_id.id;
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
    }

    await submitPayload(payload);
  }

  async function submitPayload(payload) {
    const btn = document.getElementById("studio-submit-btn");
    btn.disabled = true;
    btn.innerHTML = `<span>⏳</span><span>提交中...</span>`;
    try {
      const res = await request("/api/generate", { method: "POST", body: JSON.stringify(payload) });
      toast("任务已提交，正在实时追踪进度");
      const ta = document.querySelector('#studio-form textarea[name="prompt"]');
      if (ta) ta.value = "";
      const qi = document.getElementById("composer-quick-input");
      if (qi) qi.value = "";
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
      btn.innerHTML = `<span>✦</span><span>开始生成</span>`;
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
          toast(st === "succeeded" ? "作品生成完成！" : `任务失败: ${res.task.error_message || "未知错误"}`, st === "failed");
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
    if (mode === "ecommerce") return { icon: "🛍", cls: "mode-commercial" };
    if (mode === "tvc") return { icon: "📽", cls: "mode-commercial" };
    if (mode === "text2image" || mode === "image_edit") return { icon: "🖼", cls: "mode-image" };
    return { icon: "🎬", cls: "mode-video" };
  }

  async function deleteSessionById(sess) {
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
      container.innerHTML = `<div class="history-modal-empty">${q ? "未找到匹配的历史对话" : "暂无历史对话，点击「+ 新会话」开始创作"}</div>`;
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
            <button class="btn-ghost btn-xs history-modal-del" type="button" title="删除会话" aria-label="删除会话">✕</button>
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
        <button class="btn-ghost btn-xs del-sess-btn" type="button" title="删除会话">✕</button>
      `;
      row.onclick = (e) => {
        if (e.target.classList.contains("del-sess-btn")) return;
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
      // Silent background refresh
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
        parts.push(`<div class="user-bubble-text muted-text">（已提交结构化参数）</div>`);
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
          <p class="muted-text">点击底部输入框展开「视频 / 图片 / 场景模板」、调色盘与参数设置，即可开始创作。</p>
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

      const st = msg.task_status || "succeeded";
      const statusBadge =
        st === "succeeded"
          ? `<span class="pill-badge pill-success">已完成</span>`
          : st === "failed"
          ? `<span class="pill-badge pill-danger">失败</span>`
          : `<span class="pill-badge pill-warn">生成中 ${msg.task_progress || 10}%</span>`;

      const media = msg.media;
      const storageTag = media
        ? media.storage_type === "webdav"
          ? `<span class="pill-badge pill-webdav">WebDAV</span>`
          : `<span class="pill-badge">本地缓存</span>`
        : "";
      const durText = msg.task_duration_ms
        ? `<span class="mono-num">耗时 ${(msg.task_duration_ms / 1000).toFixed(1)}s</span>`
        : "";

      let aiBodyHtml = "";
      if (st === "failed") {
        aiBodyHtml = `
          <div class="error-recovery-box">
            <strong>生成失败：</strong>${esc(msg.task_error || "上游服务商返回异常")}
          </div>
          <div class="asset-actions">
            <button class="btn-primary btn-xs retry-btn" type="button">↻ 立即重试</button>
            <button class="btn-ghost btn-xs copy-btn" type="button">复制提示词</button>
          </div>
        `;
      } else if (media && media.thumb_url) {
        aiBodyHtml = `
          <div class="ai-media-frame" data-preview="1">
            <div class="shimmer-layer"></div>
            <img loading="lazy" decoding="async" src="${mediaUrlWithAuth(media.thumb_url)}" alt="result"
                 onload="this.classList.add('loaded');if(this.previousElementSibling)this.previousElementSibling.style.display='none';" />
            ${media.media_type === "video" ? `<div class="play-overlay">▶</div>` : ""}
            <button class="media-corner-edit-btn edit-btn" type="button">${media.media_type === "video" ? "✦ 编辑视频" : "✎ 编辑图片"}</button>
          </div>
          <div class="asset-actions">
            <button class="btn-ghost btn-xs view-btn" type="button">${media.media_type === "video" ? "高清播放" : "高清预览"}</button>
            <a class="btn-ghost btn-xs" href="${mediaUrlWithAuth(media.file_url)}&download=1" download>下载原件</a>
            <button class="btn-ghost btn-xs copy-btn" type="button" style="margin-left:auto;" title="复制实际发送给模型的完整提示词">复制提示词</button>
          </div>
        `;
      } else {
        aiBodyHtml = `
          <div class="ai-media-frame">
            <div class="shimmer-layer"></div>
            <div class="play-overlay" style="font-size:13px;">正在渲染生成中 (${msg.task_progress || 15}%)...</div>
          </div>
          <div class="asset-actions">
            <button class="btn-ghost btn-xs copy-btn" type="button" style="margin-left:auto;" title="复制实际发送给模型的完整提示词">复制提示词</button>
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
              ${buildUserInputHtml(msg)}
            </div>
          </div>
        </div>
        <div class="ai-bubble-wrap">
          <div class="ai-media-card">
            <div class="ai-card-header">
              <div class="ai-card-header-left">
                ${statusBadge}
                <span class="pill-badge">${esc(modeLabel)}</span>
                ${modelIdText ? `<span class="model-mono-badge" title="调用模型">${esc(modelIdText)}</span>` : ""}
                ${storageTag}
              </div>
              <div class="ai-card-header-right">
                ${durText}
                ${timeStr ? `<span class="mono-num" style="font-size:11px;">${esc(timeStr)}</span>` : ""}
              </div>
            </div>
            ${aiBodyHtml}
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
        turn.querySelectorAll(".edit-btn").forEach((eb) => {
          eb.onclick = (e) => {
            e.stopPropagation();
            openMediaInEditor(media);
          };
        });
      }
      const rb = turn.querySelector(".retry-btn");
      if (rb) {
        rb.onclick = () => {
          const selVal = document.getElementById("model-select").value;
          if (!selVal || !selVal.includes("::")) {
            toast("请先在底部选择可用模型后重试", true);
            return;
          }
          const [account_id, model_id] = selVal.split("::");
          submitPayload({
            mode: msg.mode || state.mode,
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
          const orig = cb.textContent;
          cb.textContent = "✓ 已复制";
          toast("已复制实际发给模型的完整提示词");
          setTimeout(() => { cb.textContent = orig; }, 1600);
        };
      }
      frag.appendChild(turn);
    });

    feed.replaceChildren(frag);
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
          ${m.media_type === "video" ? `<div class="play-overlay" style="font-size:22px;">▶</div>` : ""}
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
    state.editTargetMedia = media;
    const targetMode = media.media_type === "video" ? "video_edit" : "image_edit";
    expandComposer(true);
    switchMode(targetMode);
    toast(`已载入${media.media_type === "video" ? "视频" : "图片"}进入编辑工作台`);
  }

  function openLightbox(media) {
    state.lightboxMedia = media;
    const modal = document.getElementById("media-modal");
    const body = document.getElementById("modal-media-body");
    const url = mediaUrlWithAuth(media.file_url);
    document.getElementById("modal-media-title").textContent =
      media.media_type === "video" ? "高清视频播放" : "高清原图预览";
    document.getElementById("modal-media-meta").textContent =
      `${media.storage_type === "webdav" ? "WebDAV 按需回源 · " : "本地存储 · "}${(media.size_bytes / 1024 / 1024).toFixed(2)} MB`;
    document.getElementById("modal-download-btn").href = `${url}${url.includes("?") ? "&" : "?"}download=1`;
    document.getElementById("modal-edit-btn").textContent =
      media.media_type === "video" ? "进入视频编辑" : "进入图片编辑";

    body.innerHTML = `<div class="shimmer-layer" id="modal-shimmer"></div>`;
    if (media.media_type === "video") {
      const video = document.createElement("video");
      video.controls = true;
      video.autoplay = true;
      video.playsInline = true;
      video.src = url;
      video.onloadeddata = () => document.getElementById("modal-shimmer")?.remove();
      body.appendChild(video);
    } else {
      const img = document.createElement("img");
      img.src = url;
      img.onload = () => document.getElementById("modal-shimmer")?.remove();
      body.appendChild(img);
    }
    modal.classList.remove("hidden");
  }

  function closeLightbox() {
    document.getElementById("media-modal").classList.add("hidden");
    document.getElementById("modal-media-body").innerHTML = "";
    state.lightboxMedia = null;
  }

  /* ================================================================
     Stitch-Style Brush Mask Editor (Image Edit Local Inpainting)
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
    const pill = document.getElementById("brush-support-pill");
    const openBtn = document.getElementById("open-brush-editor-btn");
    const clearBtn = document.getElementById("clear-brush-mask-btn");
    const thumb = document.getElementById("brush-mask-thumb");
    if (!openBtn) return;

    const model = getSelectedModelObject();
    const supported = !model || !!model.supports_mask_edit;
    if (pill) {
      if (!model) {
        pill.textContent = "";
        pill.className = "brush-support-pill hidden";
      } else if (supported) {
        pill.textContent = state.uploadedAssets.mask_media_id ? "✓ 已应用蒙版" : "✓ 支持画笔";
        pill.className = "brush-support-pill supported";
      } else {
        pill.textContent = "未开启画笔";
        pill.className = "brush-support-pill unsupported";
      }
    }
    openBtn.disabled = !supported;
    openBtn.title = supported ? "使用画笔涂抹需要局部重绘的区域" : "当前模型未启用画笔编辑，可在管理后台开启";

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
          toast("请先用画笔涂抹需要重绘的区域", true);
          return;
        }
        applyBtn.disabled = true;
        applyBtn.textContent = "上传蒙版中...";
        try {
          const outCanvas = document.createElement("canvas");
          outCanvas.width = maskEditor.naturalW;
          outCanvas.height = maskEditor.naturalH;
          const octx = outCanvas.getContext("2d");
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
          updateBrushSupportBanner();
          closeMaskModal();
          toast("✓ 画笔蒙版已应用");
        } catch (err) {
          toast(err.message || "蒙版上传失败", true);
        } finally {
          applyBtn.disabled = false;
          applyBtn.textContent = "✓ 应用画笔蒙版";
        }
      };
    }
  }

  function openMaskEditor() {
    const src = state.uploadedAssets.source_media_id;
    if (!src) {
      toast("请先上传待编辑源图片，再打开画笔编辑", true);
      return;
    }
    const model = getSelectedModelObject();
    if (model && !model.supports_mask_edit) {
      toast("当前所选模型未开启画笔编辑，请切换模型或在管理后台开启", true);
      return;
    }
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
    img.onerror = () => toast("无法加载源图片用于画笔编辑", true);
    img.src = mediaUrlWithAuth(src.file_url || src.thumb_url);
  }

  window.AIVeo3Studio = {
    init,
    switchMode,
    loadPortfolio,
    openLightbox,
    closeDrawer,
    openHistoryModal,
    closeHistoryModal,
    closeComposerPopovers,
    scrollToLatest,
  };
})();
