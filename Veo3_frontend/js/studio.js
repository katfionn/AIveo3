/* AIVeo3 Creative Studio v2.1 — Categorized Capabilities, Conversational Waterfall, Portfolio & Mobile Drawer */

(function () {
  const { request, uploadFile, toast, mediaUrlWithAuth } = window.AIVeo3API;

  const CAP_GROUPS = {
    video: ["text2video", "img2video", "video_edit"],
    image: ["text2image", "image_edit"],
    commercial: ["tvc", "ecommerce"],
  };

  const MODE_HINTS = {
    text2video: "纯文本描述生成视频，自动筛选支持文生视频的模型",
    img2video: "上传首帧参考图驱动视频生成",
    video_edit: "基于历史或上传视频进行续写、首尾帧过渡或重绘",
    text2image: "文生高清图像，自动匹配支持图像生成的模型",
    image_edit: "基于已有图片进行局部修改、风格重构与多图融合",
    tvc: "TVC 广告结构化制片：锁定必填/选填字段，禁止随意裸提示词",
    ecommerce: "全球电商产品图：自动匹配平台比例并内置目标市场跨文化合规提示词",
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

  const state = {
    capabilities: [],
    presets: null,
    group: "video",
    mode: "text2video",
    models: [],
    sessions: [],
    activeSessionId: null,
    activeSession: null,
    messages: [],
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

  async function init() {
    const [capRes, presetRes] = await Promise.all([
      request("/api/studio/capabilities"),
      request("/api/studio/presets"),
    ]);
    state.capabilities = capRes.capabilities || [];
    state.presets = presetRes;

    // Support PWA shortcut ?mode=...
    const urlMode = new URLSearchParams(window.location.search).get("mode");
    if (urlMode && state.capabilities.some((c) => c.id === urlMode)) {
      state.mode = urlMode;
      state.group = groupForMode(urlMode);
    }

    bindStaticEvents();
    initComposerInteractions();
    initComposerClearanceObserver();
    renderCapabilityGroups();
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
  }

  function bindStaticEvents() {
    ["top-new-session-btn", "header-new-session-btn", "mobile-new-session-btn", "drawer-new-session-btn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = async () => {
        closeDrawer();
        closeHistoryModal();
        if (window.AIVeo3Main) window.AIVeo3Main.switchView("studio");
        await createNewSession();
      };
    });

    // Web (Desktop) -> Stitch Centered History Modal (No Close Button, Click Outside / Esc to Close)
    ["top-history-btn", "header-history-btn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = openHistoryModal;
    });

    // Mobile -> Left Slide-Over Session Drawer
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
      if (e.key === "Escape") closeHistoryModal();
    });

    document.getElementById("drawer-close-btn").onclick = closeDrawer;
    document.getElementById("session-drawer-backdrop").onclick = (e) => {
      if (e.target.id === "session-drawer-backdrop") closeDrawer();
    };

    document.getElementById("refresh-session-btn").onclick = () => {
      if (state.activeSessionId) loadSessionDetail(state.activeSessionId);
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

    document.querySelectorAll("#cap-group-tabs .group-pill").forEach((btn) => {
      btn.onclick = () => {
        state.group = btn.dataset.group;
        const firstMode = (CAP_GROUPS[state.group] || ["text2video"])[0];
        switchMode(firstMode);
      };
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

  function isMobileViewport() {
    return window.matchMedia && window.matchMedia("(max-width: 860px)").matches;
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
    const clearance = h + 62;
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
        // Only auto-collapse if user isn't mid-way through structured/uploaded form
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
    // Mobile also supports Stitch floating pill-to-expand
    if (state.composerIdleTimer) clearTimeout(state.composerIdleTimer);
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
      // Don't collapse when clicking inside modals/drawers
      if (e.target.closest && e.target.closest(".modal-backdrop, .history-center-backdrop, .drawer-backdrop")) return;
      const hasUploads = Object.keys(state.uploadedAssets || {}).length > 0;
      if (!hasUploads && state.mode !== "tvc" && state.mode !== "ecommerce") {
        collapseComposer();
      }
    });
  }

  function renderCapabilityGroups() {
    document.querySelectorAll("#cap-group-tabs .group-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.group === state.group);
    });
    const subWrap = document.getElementById("submode-pills");
    const allowed = CAP_GROUPS[state.group] || [];
    subWrap.innerHTML = "";
    allowed.forEach((modeId) => {
      const meta = state.capabilities.find((c) => c.id === modeId) || { id: modeId, label: modeId };
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `submode-btn${modeId === state.mode ? " active" : ""}`;
      btn.textContent = meta.label;
      btn.onclick = () => switchMode(modeId);
      subWrap.appendChild(btn);
    });
  }

  async function switchMode(mode) {
    state.mode = mode;
    state.group = groupForMode(mode);
    state.uploadedAssets = {};
    if (mode !== "video_edit" && mode !== "image_edit") {
      state.editTargetMedia = null;
    }
    renderCapabilityGroups();
    const pillLbl = document.getElementById("pill-mode-label");
    const pillIco = document.getElementById("pill-mode-icon");
    if (pillLbl) pillLbl.textContent = MODE_LABELS[mode] || mode;
    if (pillIco) pillIco.textContent = getModeBadgeMeta(mode).icon;
    document.getElementById("composer-mode-hint").textContent = MODE_HINTS[mode] || "";
    await loadModelsForCapability(mode);
    renderModeFormFields();
    if (window.AIVeo3UI) {
      window.AIVeo3UI.upgradeSelects(document.getElementById("morph-composer"));
    }
    bindExpandedTextareaKeydown();
    syncComposerClearance();
  }

  async function loadModelsForCapability(capability) {
    const res = await request(`/api/models?capability=${encodeURIComponent(capability)}`);
    state.models = res.models || [];
    const sel = document.getElementById("model-select");
    const warn = document.getElementById("no-model-warning");
    const submitBtn = document.getElementById("studio-submit-btn");

    sel.innerHTML = "";
    if (!state.models.length) {
      warn.classList.remove("hidden");
      submitBtn.disabled = true;
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "暂无支持该模式的已配置模型";
      sel.appendChild(opt);
    } else {
      warn.classList.add("hidden");
      submitBtn.disabled = false;
      state.models.forEach((m, idx) => {
        const opt = document.createElement("option");
        opt.value = `${m.account_id}::${m.model_id}`;
        opt.textContent = `${m.model_name} · ${m.account_name}`;
        if (idx === 0) opt.selected = true;
        sel.appendChild(opt);
      });
    }
    if (window.AIVeo3UI) window.AIVeo3UI.syncSelect(sel);
    sel.onchange = () => updateBrushSupportBanner();
    updateBrushSupportBanner();
  }

  function renderUploadField(key, label, required, accept = "image/*", prefilledMedia = null) {
    if (prefilledMedia) state.uploadedAssets[key] = prefilledMedia;
    const existing = state.uploadedAssets[key];
    return `
      <div class="field-group">
        <label>${label}${required ? '<span class="req-star">*</span>' : '<span class="opt-tag">(选填)</span>'}</label>
        <label class="upload-drop" data-upload-key="${key}">
          <input type="file" accept="${accept}" class="hidden upload-input" data-upload-key="${key}" />
          <div id="preview-${key}">
            ${
              existing
                ? `<img src="${mediaUrlWithAuth(existing.thumb_url || existing.file_url)}" class="upload-thumb-preview" alt="preview" />`
                : `<span class="pill-badge">上传</span>`
            }
          </div>
          <div style="min-width:0;">
            <div style="font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="fname-${key}">
              ${existing ? esc(existing.filename) : "选择本地素材（自动生成压缩缩略图）"}
            </div>
          </div>
        </label>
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
        if (nameEl) nameEl.textContent = "上传并压缩缩略图中...";
        try {
          const media = await uploadFile(file, state.activeSessionId || "");
          state.uploadedAssets[key] = media;
          const slot = document.getElementById(`preview-${key}`);
          if (slot) {
            slot.innerHTML = media.thumb_url
              ? `<img src="${mediaUrlWithAuth(media.thumb_url)}" class="upload-thumb-preview" alt="preview" />`
              : `<span class="pill-badge pill-success">已上传</span>`;
          }
          if (nameEl) {
            nameEl.textContent = `${media.filename} (${media.storage_type === "webdav" ? "WebDAV" : "本地"})`;
          }
          if (key === "source_media_id" && state.mode === "image_edit") {
            delete state.uploadedAssets.mask_media_id;
            updateBrushSupportBanner();
          }
          toast("素材上传成功");
        } catch (err) {
          toast(err.message, true);
          if (nameEl) nameEl.textContent = "上传失败，请重试";
        }
      };
    });
  }

  function renderModeFormFields() {
    const container = document.getElementById("mode-form-fields");
    const m = state.mode;

    if (m === "tvc") {
      const styles = state.presets.tvc.styles;
      const rhythms = state.presets.tvc.camera_rhythms;
      container.innerHTML = `
        <div class="policy-banner"><strong>TVC 专业结构化制片：</strong>锁定必填/选填制片字段，系统自动编排电影级分镜指令。</div>
        <div class="form-grid-2">
          ${renderUploadField("product_image_id", "产品主体图片", true, "image/*")}
          ${renderUploadField("spokesperson_image_id", "代言人 / 模特参考图", false, "image/*")}
        </div>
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
          <textarea name="core_selling_points" class="glass-textarea" placeholder="例：航天级微晶陶瓷机身、-52dB 主动降噪、48小时超长续航" required></textarea>
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>成片画幅比例<span class="req-star">*</span></label>
            <select name="aspect_ratio" class="glass-select">
              <option value="16:9">16:9 横屏大片 (TVC / YouTube)</option>
              <option value="9:16">9:16 竖屏信息流 (抖音 / Reels / Shorts)</option>
            </select>
          </div>
          <div class="field-group">
            <label>镜头节奏<span class="opt-tag">(选填)</span></label>
            <select name="camera_rhythm" class="glass-select">
              ${rhythms.map((r) => `<option value="${r.id}">${esc(r.label)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          ${renderUploadField("scene_image_id", "场景 / 背景参考图", false, "image/*")}
          <div class="field-group">
            <label>音色 / 旁白风格<span class="opt-tag">(选填)</span></label>
            <input name="voice_tone" class="glass-input" placeholder="例：低沉磁性男声旁白 + 极简电子氛围脉冲" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>产品使用场景<span class="opt-tag">(选填)</span></label>
            <input name="usage_scenario" class="glass-input" placeholder="例：雨夜高空落地窗书房，戴上耳机瞬间喧嚣静音" />
          </div>
          <div class="field-group">
            <label>品牌 Slogan<span class="opt-tag">(选填)</span></label>
            <input name="brand_slogan" class="glass-input" placeholder="例：静界之外，听见未来" />
          </div>
        </div>
      `;
      bindUploadInputs();
      return;
    }

    if (m === "ecommerce") {
      const platforms = state.presets.ecommerce.platforms;
      const markets = state.presets.ecommerce.markets;
      const styles = state.presets.ecommerce.visual_styles;
      container.innerHTML = `
        <div id="eco-policy-preview" class="policy-banner"></div>
        <div class="form-grid-2">
          ${renderUploadField("product_image_id", "产品主体图（必填）", true, "image/*")}
          ${renderUploadField("model_image_id", "真人 / 活人模特替换参考图", false, "image/*")}
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>目标电商平台与比例<span class="req-star">*</span></label>
            <select name="platform_id" id="eco-platform-select" class="glass-select">
              ${platforms.map((p) => `<option value="${p.id}">${esc(p.name)} (${p.aspect_ratio} · ${p.resolution})</option>`).join("")}
            </select>
          </div>
          <div class="field-group">
            <label>目标国家 / 跨文化市场<span class="req-star">*</span></label>
            <select name="market_id" id="eco-market-select" class="glass-select">
              ${markets.map((mk) => `<option value="${mk.id}">${esc(mk.name)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>视觉拍摄风格<span class="req-star">*</span></label>
            <select name="visual_style" class="glass-select">
              ${styles.map((v) => `<option value="${v.id}">${esc(v.label)}</option>`).join("")}
            </select>
          </div>
          ${renderUploadField("composition_ref_id", "构图 / 场景参考图", false, "image/*")}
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
      bindUploadInputs();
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
      return;
    }

    if (m === "video_edit") {
      container.innerHTML = `
        <div class="form-grid-2">
          ${renderUploadField("source_media_id", "待编辑源视频（可从对话流一键带入）", true, "video/*", state.editTargetMedia)}
          ${renderUploadField("last_frame_media_id", "目标尾帧参考图 (首尾帧过渡)", false, "image/*")}
        </div>
        <div class="field-group">
          <textarea name="prompt" class="glass-textarea" placeholder="输入视频编辑或续写指令，例如：向后推镜头 5 秒，天色渐变为赛博霓虹黄昏..." required></textarea>
        </div>
        <div class="form-grid-2">
          <select name="aspect_ratio" class="glass-select">
            <option value="16:9">16:9 横屏</option>
            <option value="9:16">9:16 竖屏</option>
          </select>
          <select name="duration_sec" class="glass-select">
            <option value="5">5 秒</option>
            <option value="6">6 秒</option>
            <option value="8">8 秒</option>
          </select>
        </div>
      `;
      bindUploadInputs();
      return;
    }

    if (m === "image_edit") {
      container.innerHTML = `
        <div class="form-grid-2">
          ${renderUploadField("source_media_id", "待编辑源图片（可从对话流一键带入）", true, "image/*", state.editTargetMedia)}
          ${renderUploadField("extra_ref_image", "融合参考图 (可选)", false, "image/*")}
        </div>
        <div id="brush-edit-bar" class="brush-edit-bar">
          <div class="brush-edit-info">
            <span id="brush-support-pill" class="brush-support-pill">检测模型画笔能力中...</span>
            <span id="brush-mask-status" class="muted-text" style="font-size:11.5px;">未绘制局部蒙版（默认整图编辑）</span>
          </div>
          <div class="brush-edit-actions">
            <img id="brush-mask-thumb" class="brush-mask-thumb hidden" alt="画笔蒙版预览" />
            <button type="button" id="open-brush-editor-btn" class="btn-ghost btn-sm brush-open-btn">🖌 画笔编辑</button>
            <button type="button" id="clear-brush-mask-btn" class="btn-ghost btn-xs hidden">清除蒙版</button>
          </div>
        </div>
        <div class="field-group">
          <textarea name="prompt" class="glass-textarea" placeholder="输入图片编辑指令，例如：将涂抹区域替换为极简玻璃幕墙咖啡馆背景，保留人物与服饰一致..." required></textarea>
        </div>
        <select name="aspect_ratio" class="glass-select">
          <option value="1:1">1:1 方形</option>
          <option value="3:4">3:4 竖版</option>
          <option value="4:3">4:3 横版</option>
          <option value="16:9">16:9 宽屏</option>
          <option value="9:16">9:16 竖屏</option>
        </select>
      `;
      bindUploadInputs();
      const openBrushBtn = document.getElementById("open-brush-editor-btn");
      if (openBrushBtn) openBrushBtn.onclick = openMaskEditor;
      const clearBrushBtn = document.getElementById("clear-brush-mask-btn");
      if (clearBrushBtn) {
        clearBrushBtn.onclick = () => {
          delete state.uploadedAssets.mask_media_id;
          updateBrushSupportBanner();
          toast("已清除画笔蒙版");
        };
      }
      updateBrushSupportBanner();
      return;
    }

    // Standard: text2video / img2video / text2image
    const isVideo = m === "text2video" || m === "img2video";
    container.innerHTML = `
      ${m === "img2video" ? renderUploadField("first_frame", "首帧参考图片", true, "image/*") : ""}
      <div class="field-group">
        <textarea name="prompt" class="glass-textarea" placeholder="描述画面主体、光影、镜头运动与风格氛围..." required></textarea>
      </div>
      <div class="form-grid-2">
        <select name="aspect_ratio" class="glass-select">
          <option value="16:9">16:9 横屏</option>
          <option value="9:16">9:16 竖屏</option>
          <option value="1:1">1:1 方形</option>
          <option value="3:4">3:4 竖图</option>
          <option value="4:3">4:3 横图</option>
        </select>
        ${
          isVideo
            ? `<select name="duration_sec" class="glass-select">
                 <option value="4">4 秒</option>
                 <option value="5" selected>5 秒</option>
                 <option value="6">6 秒</option>
                 <option value="8">8 秒</option>
                 <option value="10">10 秒</option>
               </select>`
            : `<input name="negative_prompt" class="glass-input" placeholder="反向提示词（可选），如模糊、水印" />`
        }
      </div>
    `;
    bindUploadInputs();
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
    const payload = {
      mode: state.mode,
      account_id,
      model_id,
      session_id: state.activeSessionId,
      aspect_ratio: fd.get("aspect_ratio") || "16:9",
      duration_sec: parseInt(fd.get("duration_sec") || "5", 10),
      negative_prompt: fd.get("negative_prompt") || "",
      prompt: fd.get("prompt") || "",
      reference_media_ids: [],
      structured: {},
    };

    if (state.mode === "tvc") {
      payload.structured = {
        product_image_id: state.uploadedAssets.product_image_id?.id || "",
        spokesperson_image_id: state.uploadedAssets.spokesperson_image_id?.id || "",
        scene_image_id: state.uploadedAssets.scene_image_id?.id || "",
        product_name: fd.get("product_name") || "",
        core_selling_points: fd.get("core_selling_points") || "",
        style_tone: fd.get("style_tone") || "luxury",
        aspect_ratio: fd.get("aspect_ratio") || "16:9",
        camera_rhythm: fd.get("camera_rhythm") || "hero_reveal",
        voice_tone: fd.get("voice_tone") || "",
        usage_scenario: fd.get("usage_scenario") || "",
        brand_slogan: fd.get("brand_slogan") || "",
      };
    } else if (state.mode === "ecommerce") {
      payload.structured = {
        product_image_id: state.uploadedAssets.product_image_id?.id || "",
        model_image_id: state.uploadedAssets.model_image_id?.id || "",
        composition_ref_id: state.uploadedAssets.composition_ref_id?.id || "",
        platform_id: fd.get("platform_id") || "",
        market_id: fd.get("market_id") || "",
        visual_style: fd.get("visual_style") || "",
        copy_highlights: fd.get("copy_highlights") || "",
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
    btn.textContent = "提交中...";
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
      await loadSessions();
      await loadSessionDetail(res.session_id, true);
      startTaskPolling(res.task.id, res.session_id);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = state.models.length === 0;
      btn.textContent = "↑ 开始生成";
    }
  }

  function startTaskPolling(taskId, sessionId) {
    if (state.pollTimers[taskId]) clearInterval(state.pollTimers[taskId]);
    state.pollTimers[taskId] = setInterval(async () => {
      try {
        const res = await request(`/api/tasks/${taskId}`);
        const st = res.task.status;
        if (state.activeSessionId === sessionId) {
          await loadSessionDetail(sessionId, isNearBottom(220));
        }
        if (st === "succeeded" || st === "failed") {
          clearInterval(state.pollTimers[taskId]);
          delete state.pollTimers[taskId];
          toast(st === "succeeded" ? "作品生成完成！" : `任务失败: ${res.task.error_message || "未知错误"}`, st === "failed");
          if (st === "succeeded") refreshPortfolioCount();
        }
      } catch (_err) {
        clearInterval(state.pollTimers[taskId]);
      }
    }, 3000);
  }

  async function loadSessions() {
    const res = await request("/api/sessions");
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
      await loadSessions();
      await loadSessionDetail(newId, true);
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
    if (mode === "text2image" || mode === "image_edit") return { icon: "✨", cls: "mode-image" };
    return { icon: "🎬", cls: "mode-video" };
  }

  async function deleteSessionById(sess) {
    if (!confirm(`确认删除会话「${sess.title}」？`)) return;
    await request(`/api/sessions/${sess.id}`, { method: "DELETE" });
    if (state.activeSessionId === sess.id) state.activeSessionId = null;
    await loadSessions();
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
      container.appendChild(item);
    });
  }

  function renderSessionList() {
    const list = document.getElementById("session-list");
    list.innerHTML = "";
    state.sessions.forEach((s) => {
      const row = document.createElement("div");
      row.className = `session-item${s.id === state.activeSessionId ? " active" : ""}`;
      row.innerHTML = `
        <div style="min-width:0;">
          <div class="session-item-title">${esc(s.title)}</div>
          <div class="session-item-sub">${s.total_turn_count || 0} 轮 · ${esc(s.mode)}</div>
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
      list.appendChild(row);
    });

    const searchEl = document.getElementById("history-modal-search");
    renderHistoryModalList(searchEl ? searchEl.value : "");
  }

  async function loadSessionDetail(sessionId, scrollToBottom = true) {
    state.activeSessionId = sessionId;
    const res = await request(`/api/sessions/${sessionId}`);
    state.activeSession = res.session;
    state.messages = res.messages || [];

    renderSessionList();
    const title = res.session.title || "新创作会话";
    document.getElementById("active-session-title").textContent = title;
    document.getElementById("scrolled-title-main").textContent = title;
    renderWaterfall();
    syncComposerClearance();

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
        const pretty = resolvePresetLabel(k, String(rawVal).trim());
        chips.push(`<span class="user-kv-chip"><strong>${esc(label)}：</strong>${esc(pretty)}</span>`);
      });
      if (chips.length) {
        parts.push(`<div class="user-structured-chips">${chips.join("")}</div>`);
      }
      if (msg.display_prompt) {
        parts.push(`<div class="user-bubble-text" style="margin-top:6px;">${esc(msg.display_prompt)}</div>`);
      }
      if (!parts.length) {
        parts.push(`<div class="user-bubble-text muted-text">（已提交结构化参数）</div>`);
      }
    } else {
      const userText = (msg.display_prompt ?? "").trim() || (msg.prompt || "").trim();
      if (userText) {
        parts.push(`<div class="user-bubble-text">${esc(userText)}</div>`);
      }
    }
    return parts.join("");
  }

  function renderWaterfall() {
    const feed = document.getElementById("timeline-feed");
    feed.innerHTML = "";
    if (!state.messages.length) {
      feed.innerHTML = `
        <div class="empty-waterfall">
          <h3 style="margin-bottom:6px;">已开启全新对话瀑布流</h3>
          <p class="muted-text">点击底部输入框展开「视频创作 / 图像创作 / 商业工作流」与可用模型，即可开始创作。</p>
        </div>
      `;
      updateScrollLatestBtn();
      return;
    }

    // Strict chronological order: oldest at top -> newest at bottom
    const ordered = state.messages.slice().sort((a, b) => {
      const ta = Number(a.turn_index || 0);
      const tb = Number(b.turn_index || 0);
      if (ta !== tb) return ta - tb;
      return String(a.created_at || "").localeCompare(String(b.created_at || ""));
    });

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

      // Bind user attachment thumbnail lightbox previews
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
      feed.appendChild(turn);
    });
    updateScrollLatestBtn();
  }

  async function refreshPortfolioCount() {
    try {
      const res = await request("/api/studio/portfolio?limit=1");
      const badge = document.getElementById("portfolio-count-badge");
      if (badge) badge.textContent = String(res.total || 0);
    } catch (_e) {}
  }

  async function loadPortfolio() {
    const grid = document.getElementById("portfolio-grid");
    grid.innerHTML = `<div class="muted-text" style="padding:24px;">加载作品集中...</div>`;
    const q = new URLSearchParams({ category: state.portfolioCat, limit: "80" });
    if (state.portfolioSearch) q.set("q", state.portfolioSearch);
    const res = await request(`/api/studio/portfolio?${q.toString()}`);
    const items = res.items || [];
    const badge = document.getElementById("portfolio-count-badge");
    if (badge) badge.textContent = String(items.length);

    if (!items.length) {
      grid.innerHTML = `<div class="empty-waterfall" style="grid-column:1/-1;"><p class="muted-text">暂无匹配的作品</p></div>`;
      return;
    }

    grid.innerHTML = "";
    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "glass-card portfolio-card";
      const m = item.media;
      card.innerHTML = `
        <div class="portfolio-thumb">
          <div class="shimmer-layer"></div>
          <img loading="lazy" decoding="async" src="${mediaUrlWithAuth(m.thumb_url || m.file_url)}" alt="work"
               onload="this.classList.add('loaded');if(this.previousElementSibling)this.previousElementSibling.style.display='none';" />
          ${m.media_type === "video" ? `<div class="play-overlay" style="font-size:22px;">▶</div>` : ""}
        </div>
        <div class="asset-tags">
          <span class="pill-badge">${esc(item.mode)}</span>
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
      grid.appendChild(card);
    });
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
    const statusEl = document.getElementById("brush-mask-status");
    const openBtn = document.getElementById("open-brush-editor-btn");
    const clearBtn = document.getElementById("clear-brush-mask-btn");
    const thumb = document.getElementById("brush-mask-thumb");
    if (!pill || !openBtn) return;

    const model = getSelectedModelObject();
    const supported = !model || !!model.supports_mask_edit;
    if (!model) {
      pill.textContent = "未选择模型";
      pill.className = "brush-support-pill";
    } else if (supported) {
      pill.textContent = "✓ 支持画笔局部编辑";
      pill.className = "brush-support-pill supported";
    } else {
      pill.textContent = "⚠ 当前模型未开启画笔编辑";
      pill.className = "brush-support-pill unsupported";
    }
    openBtn.disabled = !supported;
    openBtn.title = supported ? "使用画笔涂抹需要局部重绘的区域" : "当前模型未启用画笔编辑，可在管理后台开启";

    const maskAsset = state.uploadedAssets.mask_media_id;
    if (maskAsset && supported) {
      if (statusEl) statusEl.textContent = "已应用画笔蒙版（仅重绘涂抹区域）";
      if (clearBtn) clearBtn.classList.remove("hidden");
      if (thumb) {
        thumb.src = mediaUrlWithAuth(maskAsset.thumb_url || maskAsset.file_url);
        thumb.classList.remove("hidden");
      }
    } else {
      if (statusEl) {
        statusEl.textContent = supported
          ? (state.uploadedAssets.source_media_id ? "点击右侧「画笔编辑」涂抹局部重绘区域" : "请先上传待编辑源图片，再使用画笔涂抹")
          : "可在后台 → 服务商与模型配置中开启该模型的画笔编辑";
      }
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
          // Export standard inpainting mask PNG at natural resolution:
          // Painted region -> pure white (255,255,255,255), unmasked -> pure black (0,0,0,255)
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

  window.AIVeo3Studio = { init, switchMode, loadPortfolio, openLightbox, closeDrawer, openHistoryModal, closeHistoryModal, scrollToLatest };
})();
