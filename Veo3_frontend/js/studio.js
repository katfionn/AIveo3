/* AIVeo3 Creative Studio — 7 Modes, Dynamic Capability Model Filtering, Sessions, Shimmer Thumbnails & Lightbox */

(function () {
  const { request, uploadFile, toast, mediaUrlWithAuth } = window.AIVeo3API;

  const state = {
    capabilities: [],
    presets: null,
    mode: "text2video",
    models: [],
    sessions: [],
    activeSessionId: null,
    activeSession: null,
    messages: [],
    uploadedAssets: {}, // fieldKey -> media object
    editTargetMedia: null,
    pollTimers: {},
    lightboxMedia: null,
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function init() {
    const [capRes, presetRes] = await Promise.all([
      request("/api/studio/capabilities"),
      request("/api/studio/presets"),
    ]);
    state.capabilities = capRes.capabilities || [];
    state.presets = presetRes;

    renderModeBar();
    bindStaticEvents();
    await loadSessions();
    if (!state.activeSessionId) {
      await createNewSession();
    }
    await switchMode(state.mode);
  }

  function bindStaticEvents() {
    document.getElementById("new-session-btn").onclick = createNewSession;
    document.getElementById("refresh-session-btn").onclick = () => {
      if (state.activeSessionId) loadSessionDetail(state.activeSessionId);
    };
    document.getElementById("manual-summarize-btn").onclick = triggerManualSummary;
    document.getElementById("studio-form").onsubmit = handleGenerateSubmit;
    document.getElementById("modal-close-btn").onclick = closeLightbox;
    document.getElementById("modal-edit-btn").onclick = () => {
      if (state.lightboxMedia) {
        const media = state.lightboxMedia;
        closeLightbox();
        openMediaInEditor(media);
      }
    };
  }

  function renderModeBar() {
    const bar = document.getElementById("mode-bar");
    bar.innerHTML = "";
    state.capabilities.forEach((cap) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `mode-tab${cap.id === state.mode ? " active" : ""}`;
      btn.dataset.mode = cap.id;
      btn.textContent = cap.label;
      btn.onclick = () => switchMode(cap.id);
      bar.appendChild(btn);
    });
  }

  async function switchMode(mode) {
    state.mode = mode;
    state.uploadedAssets = {};
    if (mode !== "video_edit" && mode !== "image_edit") {
      state.editTargetMedia = null;
    }

    document.querySelectorAll(".mode-tab").forEach((el) => {
      el.classList.toggle("active", el.dataset.mode === mode);
    });

    const capMeta = state.capabilities.find((c) => c.id === mode) || { label: mode };
    document.getElementById("composer-title").textContent = capMeta.label;
    const subtitles = {
      text2video: "纯文本描述生成高质感视频，自动匹配支持文生视频的模型",
      img2video: "上传参考首帧/尾帧驱动视频生成",
      video_edit: "基于已生成或上传的视频进行续写、首尾帧插值或指令重绘",
      text2image: "文生高清图像，自动匹配支持图像生成的模型",
      image_edit: "基于已生成或上传的图片进行局部修改、风格重构与多图融合",
      tvc: "专业结构化 TVC 广告工作流：锁定必填/选填字段，禁止随意裸提示词",
      ecommerce: "全球电商产品图工作台：自动匹配平台尺寸比例并内置目标国家文化合规提示词",
    };
    document.getElementById("composer-subtitle").textContent = subtitles[mode] || "";

    await loadModelsForCapability(mode);
    renderModeFormFields();
  }

  async function loadModelsForCapability(capability) {
    const res = await request(`/api/models?capability=${encodeURIComponent(capability)}`);
    state.models = res.models || [];
    const sel = document.getElementById("model-select");
    const warn = document.getElementById("no-model-warning");
    const submitBtn = document.getElementById("studio-submit-btn");

    sel.innerHTML = "";
    if (state.models.length === 0) {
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
  }

  function renderUploadField(key, label, required, accept = "image/*", prefilledMedia = null) {
    if (prefilledMedia) {
      state.uploadedAssets[key] = prefilledMedia;
    }
    const existing = state.uploadedAssets[key];
    return `
      <div class="field-group">
        <label>${label}${required ? '<span class="req-star">*</span>' : '<span class="opt-tag">(选填)</span>'}</label>
        <label class="upload-drop" data-upload-key="${key}">
          <input type="file" accept="${accept}" class="hidden upload-input" data-upload-key="${key}" />
          <div class="upload-preview-slot" id="preview-${key}">
            ${
              existing
                ? `<img src="${mediaUrlWithAuth(existing.thumb_url || existing.file_url)}" class="upload-thumb-preview" alt="preview" />`
                : `<span class="pill-badge">点击上传</span>`
            }
          </div>
          <div>
            <div style="font-size:12px;font-weight:500;" id="fname-${key}">${existing ? escapeHtml(existing.filename) : "选择本地文件上传（自动压缩缩略图）"}</div>
            <div class="muted-text" style="font-size:11px;">支持常见图片/视频/音频格式</div>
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
        if (nameEl) nameEl.textContent = "上传并处理缩略图中...";
        try {
          const media = await uploadFile(file, state.activeSessionId || "");
          state.uploadedAssets[key] = media;
          const slot = document.getElementById(`preview-${key}`);
          if (slot) {
            if (media.thumb_url) {
              slot.innerHTML = `<img src="${mediaUrlWithAuth(media.thumb_url)}" class="upload-thumb-preview" alt="preview" />`;
            } else {
              slot.innerHTML = `<span class="pill-badge pill-success">已上传</span>`;
            }
          }
          if (nameEl) {
            nameEl.textContent = `${media.filename} (${media.storage_type === "webdav" ? "WebDAV 云端" : "本地"})`;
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
        <div class="policy-banner">
          <strong>TVC 结构化制片模式：</strong>已锁定专业字段编排，系统将根据以下必填与选填要素自动合成电影级分镜指令。
        </div>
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
              ${styles.map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field-group">
          <label>核心产品特色与卖点<span class="req-star">*</span></label>
          <textarea name="core_selling_points" class="glass-textarea" placeholder="例：航天级微晶陶瓷机身、-52dB 主动降噪、48小时超长续航、液态金属反光质感" required></textarea>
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
            <label>镜头语言与转场节奏<span class="opt-tag">(选填)</span></label>
            <select name="camera_rhythm" class="glass-select">
              ${rhythms.map((r) => `<option value="${r.id}">${escapeHtml(r.label)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          ${renderUploadField("scene_image_id", "场景 / 背景参考图", false, "image/*")}
          <div class="field-group">
            <label>音色 / 配音与音效风格<span class="opt-tag">(选填)</span></label>
            <input name="voice_tone" class="glass-input" placeholder="例：低沉磁性男声旁白 + 极简电子氛围脉冲" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>产品使用场景描述<span class="opt-tag">(选填)</span></label>
            <input name="usage_scenario" class="glass-input" placeholder="例：雨夜高空落地窗书房，商务人士戴上耳机瞬间喧嚣静音" />
          </div>
          <div class="field-group">
            <label>品牌 Slogan / 落版文案<span class="opt-tag">(选填)</span></label>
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
            <label>目标全球电商平台与比例<span class="req-star">*</span></label>
            <select name="platform_id" id="eco-platform-select" class="glass-select">
              ${platforms.map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (${p.aspect_ratio} · ${p.resolution})</option>`).join("")}
            </select>
          </div>
          <div class="field-group">
            <label>目标国家 / 跨文化市场<span class="req-star">*</span></label>
            <select name="market_id" id="eco-market-select" class="glass-select">
              ${markets.map((mk) => `<option value="${mk.id}">${escapeHtml(mk.name)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>视觉拍摄风格<span class="req-star">*</span></label>
            <select name="visual_style" class="glass-select">
              ${styles.map((v) => `<option value="${v.id}">${escapeHtml(v.label)}</option>`).join("")}
            </select>
          </div>
          ${renderUploadField("composition_ref_id", "构图 / 场景参考图", false, "image/*")}
        </div>
        <div class="form-grid-2">
          <div class="field-group">
            <label>产品材质与重点突出说明<span class="opt-tag">(选填)</span></label>
            <input name="copy_highlights" class="glass-input" placeholder="例：保留真丝垂坠光泽，突出金属搭扣细节" />
          </div>
          <div class="field-group">
            <label>自定义禁止出现元素<span class="opt-tag">(选填)</span></label>
            <input name="forbidden_elements" class="glass-input" placeholder="例：不要出现任何水印、文字标签或多余配饰" />
          </div>
        </div>
      `;
      bindUploadInputs();
      const updatePolicyBanner = () => {
        const pId = document.getElementById("eco-platform-select").value;
        const mId = document.getElementById("eco-market-select").value;
        const plat = platforms.find((x) => x.id === pId);
        const mkt = markets.find((x) => x.id === mId);
        document.getElementById("eco-policy-preview").innerHTML = `
          <div><strong>已自动挂载平台规范 (${escapeHtml(plat.name)})：</strong>比例 ${plat.aspect_ratio} / 建议分辨率 ${plat.resolution}</div>
          <div style="margin-top:4px;"><strong>已内置跨文化合规提示 (${escapeHtml(mkt.name)})：</strong>${escapeHtml(mkt.policy_summary)}</div>
        `;
      };
      document.getElementById("eco-platform-select").onchange = updatePolicyBanner;
      document.getElementById("eco-market-select").onchange = updatePolicyBanner;
      updatePolicyBanner();
      return;
    }

    if (m === "video_edit") {
      container.innerHTML = `
        ${renderUploadField("source_media_id", "待编辑源视频（可从右侧历史作品一键带入或重新上传）", true, "video/*", state.editTargetMedia)}
        <div class="field-group">
          <label>视频编辑 / 续写指令<span class="req-star">*</span></label>
          <textarea name="prompt" class="glass-textarea" placeholder="例：延续当前画面向后推镜头 5 秒，天色渐变为赛博霓虹黄昏，保留主角服装一致" required></textarea>
        </div>
        <div class="form-grid-2">
          ${renderUploadField("last_frame_media_id", "目标尾帧参考图 (首尾帧过渡)", false, "image/*")}
          <div class="field-group">
            <label>输出画幅 / 时长</label>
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
          </div>
        </div>
      `;
      bindUploadInputs();
      return;
    }

    if (m === "image_edit") {
      container.innerHTML = `
        ${renderUploadField("source_media_id", "待编辑源图片（可从右侧历史作品一键带入或上传）", true, "image/*", state.editTargetMedia)}
        <div class="field-group">
          <label>图片编辑指令<span class="req-star">*</span></label>
          <textarea name="prompt" class="glass-textarea" placeholder="例：将背景替换为现代极简玻璃幕墙咖啡馆，增加温暖午后逆光，保持人物面部与服饰不变" required></textarea>
        </div>
        <div class="form-grid-2">
          ${renderUploadField("extra_ref_image", "融合参考图 (可选)", false, "image/*")}
          <div class="field-group">
            <label>输出比例</label>
            <select name="aspect_ratio" class="glass-select">
              <option value="1:1">1:1 方形</option>
              <option value="3:4">3:4 竖版</option>
              <option value="4:3">4:3 横版</option>
              <option value="16:9">16:9 宽屏</option>
              <option value="9:16">9:16 竖屏</option>
            </select>
          </div>
        </div>
      `;
      bindUploadInputs();
      return;
    }

    // Default: text2video / img2video / text2image
    const isVideo = m === "text2video" || m === "img2video";
    container.innerHTML = `
      ${m === "img2video" ? renderUploadField("first_frame", "首帧参考图片", true, "image/*") : ""}
      <div class="field-group">
        <label>创作提示词 (Prompt)<span class="req-star">*</span></label>
        <textarea name="prompt" class="glass-textarea" placeholder="描述画面主体、光影、镜头运动、风格与氛围..." required></textarea>
      </div>
      <div class="form-grid-2">
        <div class="field-group">
          <label>画幅比例</label>
          <select name="aspect_ratio" class="glass-select">
            <option value="16:9">16:9 横屏</option>
            <option value="9:16">9:16 竖屏</option>
            <option value="1:1">1:1 方形</option>
            <option value="3:4">3:4 竖图</option>
            <option value="4:3">4:3 横图</option>
          </select>
        </div>
        ${
          isVideo
            ? `<div class="field-group">
                <label>视频时长 (秒)</label>
                <select name="duration_sec" class="glass-select">
                  <option value="4">4 秒</option>
                  <option value="5" selected>5 秒</option>
                  <option value="6">6 秒</option>
                  <option value="8">8 秒</option>
                  <option value="10">10 秒</option>
                </select>
              </div>`
            : `<div class="field-group">
                <label>反向提示词 (可选)</label>
                <input name="negative_prompt" class="glass-input" placeholder="不希望出现的元素，如模糊、畸形、水印" />
              </div>`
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
    const form = e.target;
    const fd = new FormData(form);
    const payload = {
      mode: state.mode,
      account_id,
      model_id,
      session_id: state.activeSessionId,
      use_session_context: document.getElementById("use-context-toggle").checked,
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

    const btn = document.getElementById("studio-submit-btn");
    btn.disabled = true;
    btn.textContent = "提交中...";
    try {
      const res = await request("/api/generate", { method: "POST", body: JSON.stringify(payload) });
      toast("任务已提交，正在实时追踪进度");
      await loadSessions();
      await loadSessionDetail(res.session_id);
      startTaskPolling(res.task.id, res.session_id);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = state.models.length === 0;
      btn.textContent = "开始生成";
    }
  }

  function startTaskPolling(taskId, sessionId) {
    if (state.pollTimers[taskId]) clearInterval(state.pollTimers[taskId]);
    state.pollTimers[taskId] = setInterval(async () => {
      try {
        const res = await request(`/api/tasks/${taskId}`);
        const st = res.task.status;
        if (state.activeSessionId === sessionId) {
          await loadSessionDetail(sessionId);
        }
        if (st === "succeeded" || st === "failed") {
          clearInterval(state.pollTimers[taskId]);
          delete state.pollTimers[taskId];
          toast(st === "succeeded" ? "作品生成完成！" : `任务失败: ${res.task.error_message || "未知错误"}`, st === "failed");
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
    const res = await request("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ title: "新创作会话", mode: state.mode }),
    });
    await loadSessions();
    await loadSessionDetail(res.session.id);
  }

  function renderSessionList() {
    const list = document.getElementById("session-list");
    list.innerHTML = "";
    state.sessions.forEach((s) => {
      const row = document.createElement("div");
      row.className = `session-item${s.id === state.activeSessionId ? " active" : ""}`;
      row.innerHTML = `
        <div style="min-width:0;">
          <div class="session-item-title">${escapeHtml(s.title)}</div>
          <div class="session-item-sub">${s.total_turn_count || 0} 轮 · ${escapeHtml(s.mode)}</div>
        </div>
        <button class="btn-ghost btn-xs del-sess-btn" title="删除会话">✕</button>
      `;
      row.onclick = (e) => {
        if (e.target.classList.contains("del-sess-btn")) return;
        loadSessionDetail(s.id);
      };
      row.querySelector(".del-sess-btn").onclick = async (e) => {
        e.stopPropagation();
        if (!confirm(`确认删除会话「${s.title}」？`)) return;
        await request(`/api/sessions/${s.id}`, { method: "DELETE" });
        if (state.activeSessionId === s.id) state.activeSessionId = null;
        await loadSessions();
        if (!state.activeSessionId) await createNewSession();
      };
      list.appendChild(row);
    });
  }

  async function loadSessionDetail(sessionId) {
    state.activeSessionId = sessionId;
    const res = await request(`/api/sessions/${sessionId}`);
    state.activeSession = res.session;
    state.messages = res.messages || [];

    renderSessionList();
    document.getElementById("active-session-title").textContent = res.session.title || "当前会话作品流";
    document.getElementById("session-turn-badge").textContent = `${res.session.total_turn_count || 0} 轮`;
    document.getElementById("session-summary-preview").textContent =
      res.session.context_summary || "当前会话暂无压缩摘要，未总结轮次达到后台阈值（≤10轮）将自动总结。";

    renderTimeline();
  }

  async function triggerManualSummary() {
    if (!state.activeSessionId) return;
    try {
      const res = await request(`/api/sessions/${state.activeSessionId}/summarize`, { method: "POST" });
      if (res.summarized) {
        toast(`已压缩总结 ${res.summarized_turns} 轮上下文`);
        await loadSessionDetail(state.activeSessionId);
      } else {
        toast(`暂无需总结 (${res.reason || "无新增轮次"})`);
      }
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderTimeline() {
    const feed = document.getElementById("timeline-feed");
    feed.innerHTML = "";
    if (!state.messages.length) {
      feed.innerHTML = `<div class="muted-text" style="padding:28px;text-align:center;">当前会话还没有作品，在左侧选择模式与模型即可开始创作。</div>`;
      return;
    }

    [...state.messages].reverse().forEach((msg) => {
      const card = document.createElement("div");
      card.className = "asset-card";

      const st = msg.task_status || "succeeded";
      const statusBadge =
        st === "succeeded"
          ? `<span class="pill-badge pill-success">已完成</span>`
          : st === "failed"
          ? `<span class="pill-badge pill-danger">失败</span>`
          : `<span class="pill-badge pill-warn">生成中 ${msg.task_progress || 10}%</span>`;

      const media = msg.media;
      let thumbHtml = `<div class="thumb-box"><div class="shimmer-layer"></div></div>`;
      if (media && media.thumb_url) {
        thumbHtml = `
          <div class="thumb-box" data-preview="1">
            <div class="shimmer-layer"></div>
            <img loading="lazy" src="${mediaUrlWithAuth(media.thumb_url)}" alt="thumb" onload="this.classList.add('loaded');this.previousElementSibling.style.display='none';" />
            ${media.media_type === "video" ? `<div class="play-overlay">▶</div>` : ""}
          </div>
        `;
      } else if (st === "failed") {
        thumbHtml = `<div class="thumb-box" style="display:grid;place-items:center;color:#fca5a5;font-size:12px;">生成失败</div>`;
      }

      const storageTag = media
        ? media.storage_type === "webdav"
          ? `<span class="pill-badge pill-webdav">WebDAV 云端</span>`
          : `<span class="pill-badge">本地缓存</span>`
        : "";
      const durText = msg.task_duration_ms ? `${(msg.task_duration_ms / 1000).toFixed(1)}s` : "";

      card.innerHTML = `
        ${thumbHtml}
        <div class="asset-info">
          <div class="asset-tags">
            ${statusBadge}
            <span class="pill-badge">${escapeHtml(msg.mode)}</span>
            ${msg.task_model_id ? `<span class="pill-badge">${escapeHtml(msg.task_model_id)}</span>` : ""}
            ${storageTag}
            ${durText ? `<span class="muted-text">${durText}</span>` : ""}
          </div>
          <div class="asset-prompt" title="${escapeHtml(msg.prompt)}">${escapeHtml(msg.prompt)}</div>
          ${msg.task_error ? `<div style="color:#fca5a5;font-size:11px;">${escapeHtml(msg.task_error)}</div>` : ""}
          <div class="asset-actions">
            ${
              media
                ? `<button class="btn-ghost btn-xs view-btn">${media.media_type === "video" ? "播放原视频" : "查看高清原图"}</button>
                   <button class="btn-primary btn-xs edit-btn">${media.media_type === "video" ? "编辑视频" : "编辑图片"}</button>`
                : ""
            }
            <button class="btn-ghost btn-xs copy-btn">复制提示词</button>
          </div>
        </div>
      `;

      if (media) {
        const openFn = () => openLightbox(media, msg);
        const tb = card.querySelector("[data-preview='1']");
        if (tb) tb.onclick = openFn;
        card.querySelector(".view-btn").onclick = openFn;
        card.querySelector(".edit-btn").onclick = () => openMediaInEditor(media);
      }
      card.querySelector(".copy-btn").onclick = () => {
        navigator.clipboard?.writeText(msg.prompt || "");
        toast("提示词已复制");
      };
      feed.appendChild(card);
    });
  }

  function openMediaInEditor(media) {
    state.editTargetMedia = media;
    const targetMode = media.media_type === "video" ? "video_edit" : "image_edit";
    switchMode(targetMode);
    toast(`已载入${media.media_type === "video" ? "视频" : "图片"}进入编辑工作台`);
  }

  function openLightbox(media, msg) {
    state.lightboxMedia = media;
    const modal = document.getElementById("media-modal");
    const body = document.getElementById("modal-media-body");
    const url = mediaUrlWithAuth(media.file_url);
    document.getElementById("modal-media-title").textContent =
      media.media_type === "video" ? "高清视频播放" : "高清原图预览";
    document.getElementById("modal-media-meta").textContent =
      `${media.storage_type === "webdav" ? "WebDAV 按需回源拉取 · " : "本地存储 · "}${(media.size_bytes / 1024 / 1024).toFixed(2)} MB`;
    document.getElementById("modal-download-btn").href = `${url}${url.includes("?") ? "&" : "?"}download=1`;
    document.getElementById("modal-edit-btn").textContent =
      media.media_type === "video" ? "进入视频编辑" : "进入图片编辑";

    body.innerHTML = `<div class="shimmer-layer" id="modal-shimmer"></div>`;
    if (media.media_type === "video") {
      const video = document.createElement("video");
      video.controls = true;
      video.autoplay = true;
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

  window.AIVeo3Studio = { init, switchMode };
})();
