/* AIVeo3 Admin Console v2.3 — Observability Logs (Legacy v1 Compat), Provider Editor (FastGPT-grade depth), Live API Model Sync, Global Media Library, WebDAV & Users */

(function () {
  const { request, cachedRequest, getCached, invalidateCache, toast, mediaUrlWithAuth } = window.AIVeo3API;

  const state = {
    tab: "overview",
    catalog: null,
    accounts: [],
    currentLog: null,
    showRawJson: false,
    fetchedModels: [],
    selectedModelIds: new Set(),
    editDraft: null,
    editTab: "basic",
    editModelSearch: "",
    tabSeq: 0,
  };

  const CAP_LABELS = {
    text2video: "文生视频",
    image2video: "图生视频",
    video_edit: "视频编辑",
    text2image: "文生图",
    image_edit: "图片编辑",
    tvc: "TVC",
    ecommerce: "电商图",
  };
  const ALL_CAPS = Object.keys(CAP_LABELS);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtTime(iso) {
    if (!iso) return "-";
    return String(iso).replace("T", " ").replace("Z", "").slice(5, 19);
  }

  function upgradeSelects(root) {
    if (window.AIVeo3UI && typeof window.AIVeo3UI.upgradeSelects === "function") {
      window.AIVeo3UI.upgradeSelects(root);
    }
  }

  const TAB_TITLES = {
    overview: "总览与调用日志",
    providers: "服务商与模型配置",
    media: "全站媒体资源库",
    webdav: "WebDAV 挂载存储",
    users: "用户账号管理",
  };

  function isMobileViewport() {
    return window.matchMedia && window.matchMedia("(max-width: 860px)").matches;
  }

  function setMobileAdminMode(mode) {
    const view = document.getElementById("admin-view");
    if (!view) return;
    view.classList.toggle("aosp-hub-mode", mode === "hub");
    view.classList.toggle("aosp-subpage-mode", mode === "subpage");
  }

  function syncAospEcoRow() {
    const eco = document.body.classList.contains("eco-mode");
    const sub = document.getElementById("aosp-sub-eco");
    const pill = document.getElementById("aosp-eco-pill");
    if (sub) sub.textContent = eco ? "省电模式（已降低光追采样与模糊开销）" : "标准模式（点击切换省电模式）";
    if (pill) pill.textContent = eco ? "省电" : "标准";
  }

  async function refreshAospHubSummaries() {
    syncAospEcoRow();
    try {
      const [metrics, accRes, settings, usersRes] = await Promise.all([
        request("/api/admin/metrics").catch(() => null),
        request("/api/admin/accounts").catch(() => null),
        request("/api/admin/settings").catch(() => null),
        request("/api/admin/users").catch(() => null),
      ]);
      if (metrics) {
        const el = document.getElementById("aosp-sub-overview");
        if (el) el.textContent = `累计 ${metrics.total_calls} 次调用 · 成功率 ${metrics.success_rate}% · 均延迟 ${metrics.avg_latency_ms}ms`;
      }
      if (accRes && accRes.accounts) {
        const active = accRes.accounts.filter((a) => a.is_enabled).length;
        const el = document.getElementById("aosp-sub-providers");
        if (el) el.textContent = `已启用 ${active} / 共 ${accRes.accounts.length} 个服务商账号`;
      }
      if (settings && settings.webdav) {
        const w = settings.webdav;
        const el = document.getElementById("aosp-sub-webdav");
        if (el) el.textContent = w.enabled ? `已启用 · 阈值 ${w.threshold_mb ?? 10} MB 自动卸载` : "未启用 · 当前使用本地存储";
      }
      if (usersRes && usersRes.users) {
        const el = document.getElementById("aosp-sub-users");
        if (el) el.textContent = `共 ${usersRes.users.length} 名系统成员`;
      }
    } catch (_e) {}
  }

  async function open() {
    if (isMobileViewport()) {
      setMobileAdminMode("hub");
      await refreshAospHubSummaries();
    } else {
      setMobileAdminMode("subpage");
      await switchTab(state.tab || "overview");
    }
  }

  function closeProviderEditModal() {
    const modal = document.getElementById("provider-edit-modal");
    if (modal) modal.classList.add("hidden");
    state.editDraft = null;
  }

  function init() {
    document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });
    document.querySelectorAll("[data-aosp-tab]").forEach((row) => {
      row.onclick = async () => {
        setMobileAdminMode("subpage");
        await switchTab(row.dataset.aospTab);
        window.scrollTo({ top: 0, behavior: "instant" });
      };
    });
    const subBack = document.getElementById("aosp-subbar-back-btn");
    if (subBack) {
      subBack.onclick = async () => {
        setMobileAdminMode("hub");
        await refreshAospHubSummaries();
        window.scrollTo({ top: 0, behavior: "instant" });
      };
    }
    const exitBtn = document.getElementById("aosp-exit-admin-btn");
    if (exitBtn) {
      exitBtn.onclick = () => {
        if (window.AIVeo3Main) window.AIVeo3Main.switchView("studio");
      };
    }
    const ecoRow = document.getElementById("aosp-eco-toggle-row");
    if (ecoRow) {
      ecoRow.onclick = () => {
        const ecoBtn = document.getElementById("eco-mode-btn");
        if (ecoBtn) ecoBtn.click();
        setTimeout(syncAospEcoRow, 20);
      };
    }
    const pwaRow = document.getElementById("aosp-pwa-install-row");
    if (pwaRow) {
      pwaRow.onclick = () => {
        if (window.AIVeo3Main && window.AIVeo3Main.triggerPwaInstall) {
          window.AIVeo3Main.triggerPwaInstall();
        }
      };
    }
    document.getElementById("log-modal-close").onclick = () => {
      document.getElementById("log-modal").classList.add("hidden");
    };
    document.getElementById("log-modal").onclick = (e) => {
      if (e.target.id === "log-modal") document.getElementById("log-modal").classList.add("hidden");
    };
    document.getElementById("log-raw-toggle-btn").onclick = () => {
      state.showRawJson = !state.showRawJson;
      document.getElementById("log-modal-structured").classList.toggle("hidden", state.showRawJson);
      document.getElementById("log-modal-body").classList.toggle("hidden", !state.showRawJson);
      document.getElementById("log-raw-toggle-btn").textContent = state.showRawJson ? "结构化视图" : "原始 JSON";
    };

    // Provider Edit Modal bindings
    const peModal = document.getElementById("provider-edit-modal");
    const peClose = document.getElementById("pe-close-btn");
    const peCancel = document.getElementById("pe-cancel-btn");
    const peSave = document.getElementById("pe-save-btn");
    const peTest = document.getElementById("pe-test-btn");
    if (peClose) peClose.onclick = closeProviderEditModal;
    if (peCancel) peCancel.onclick = closeProviderEditModal;
    if (peModal) {
      peModal.onclick = (e) => {
        if (e.target === peModal) closeProviderEditModal();
      };
    }
    document.querySelectorAll("[data-pe-tab]").forEach((btn) => {
      btn.onclick = () => {
        syncEditDraftFromDom();
        state.editTab = btn.dataset.peTab;
        renderProviderEditModalBody();
      };
    });
    if (peTest) peTest.onclick = testProviderEditDraft;
    if (peSave) peSave.onclick = saveProviderEditDraft;

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && peModal && !peModal.classList.contains("hidden")) {
        closeProviderEditModal();
      }
    });
  }

  function openLogInspector(lg) {
    state.currentLog = lg;
    state.showRawJson = false;
    const legacyTag = lg.is_legacy ? " · 旧版 v1 导入" : "";
    document.getElementById("log-modal-title").textContent = `调用日志详情 · ${(lg.id || "").slice(0, 8)}${legacyTag}`;
    document.getElementById("log-raw-toggle-btn").textContent = "原始 JSON";
    document.getElementById("log-modal-structured").classList.remove("hidden");
    document.getElementById("log-modal-body").classList.add("hidden");

    document.getElementById("log-modal-structured").innerHTML = `
      <div class="log-strip">
        <div class="log-kv"><div class="log-kv-label">调用时间</div><div class="log-kv-val mono-num">${esc(fmtTime(lg.created_at))}</div></div>
        <div class="log-kv"><div class="log-kv-label">客户端 IP</div><div class="log-kv-val mono-num">${esc(lg.client_ip)}</div></div>
        <div class="log-kv"><div class="log-kv-label">用户 / 模式</div><div class="log-kv-val">${esc(lg.username || "-")} · ${esc(lg.mode || "-")}${lg.is_legacy ? ' <span class="pill-badge pill-warn">旧版 v1</span>' : ""}</div></div>
        <div class="log-kv"><div class="log-kv-label">服务商 / 模型</div><div class="log-kv-val">${esc(lg.provider)} / ${esc(lg.model_id)}</div></div>
        <div class="log-kv"><div class="log-kv-label">延迟 / TTFT</div><div class="log-kv-val mono-num">${lg.latency_ms || 0} ms / ${lg.ttft_ms || 0} ms</div></div>
        <div class="log-kv"><div class="log-kv-label">Tokens / 费用</div><div class="log-kv-val mono-num">${lg.total_tokens || 0} · $${lg.estimated_cost_usd || 0}</div></div>
      </div>
      <div class="glass-subcard">
        <div class="muted-label" style="margin-bottom:4px;">接口地址</div>
        <div class="mono-num" style="font-size:12px;word-break:break-all;">${esc(lg.endpoint_url || "-")}</div>
      </div>
      <div class="glass-subcard">
        <div class="muted-label" style="margin-bottom:4px;">请求摘要</div>
        <div style="font-size:13px;white-space:pre-wrap;">${esc(lg.request_summary || "-")}</div>
      </div>
      <div class="glass-subcard">
        <div class="muted-label" style="margin-bottom:4px;">返回与错误摘要</div>
        <div style="font-size:13px;white-space:pre-wrap;color:${lg.error_detail ? "#fecaca" : "#e1e2ec"};">${esc(lg.error_detail || lg.response_summary || "-")}</div>
      </div>
    `;
    document.getElementById("log-modal-body").textContent = JSON.stringify(lg, null, 2);
    document.getElementById("log-modal").classList.remove("hidden");
  }

  function renderAdminSkeleton(kind = "table") {
    const root = document.getElementById("admin-content");
    if (!root) return;
    if (kind === "overview") {
      root.innerHTML = `
        <div class="kpi-grid">
          ${Array.from({ length: 4 }).map(() => `<div class="glass-card skeleton-kpi-card"><div class="shimmer-layer"></div></div>`).join("")}
        </div>
        <div class="glass-card skeleton-panel-card"><div class="shimmer-layer"></div></div>
      `;
    } else {
      root.innerHTML = `
        <div class="glass-card skeleton-panel-card" style="min-height:220px;"><div class="shimmer-layer"></div></div>
        <div class="glass-card skeleton-panel-card" style="min-height:260px;"><div class="shimmer-layer"></div></div>
      `;
    }
  }

  async function switchTab(tab) {
    state.tab = tab;
    const seq = ++state.tabSeq;
    const subTitle = document.getElementById("aosp-subbar-title");
    if (subTitle) subTitle.textContent = TAB_TITLES[tab] || "后台管理";
    document.querySelectorAll(".admin-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    if (tab === "overview") await renderOverviewTab(seq);
    else if (tab === "providers") await renderProvidersTab(seq);
    else if (tab === "media") await renderMediaLibraryTab(seq);
    else if (tab === "webdav") await renderWebdavTab(seq);
    else if (tab === "users") await renderUsersTab(seq);
  }

  /* ================================================================
     1. Overview & Human-Readable LLM Observability Logs (v1 + v2.3)
     ================================================================ */
  async function renderOverviewTab(seq = state.tabSeq) {
    const root = document.getElementById("admin-content");
    if (!getCached("/api/admin/metrics", 25000) || !getCached("/api/admin/logs?limit=40", 25000)) {
      renderAdminSkeleton("overview");
    }
    const [metrics, logsRes] = await Promise.all([
      cachedRequest("/api/admin/metrics", { ttlMs: 25000 }),
      cachedRequest("/api/admin/logs?limit=40", { ttlMs: 25000 }),
    ]);
    if (seq !== state.tabSeq) return;

    root.innerHTML = `
      <div class="kpi-grid">
        <div class="glass-card kpi-card">
          <div class="muted-label">总调用次数</div>
          <div class="kpi-value mono-num">${metrics.total_calls}</div>
          <div class="kpi-sub">独立访问 IP: ${metrics.unique_ips}</div>
        </div>
        <div class="glass-card kpi-card">
          <div class="muted-label">成功率</div>
          <div class="kpi-value mono-num" style="color:#86efac;">${metrics.success_rate}%</div>
          <div class="kpi-sub">成功 ${metrics.success_count} / 失败 ${metrics.error_count}</div>
        </div>
        <div class="glass-card kpi-card">
          <div class="muted-label">平均延迟 / P95</div>
          <div class="kpi-value mono-num">${metrics.avg_latency_ms} ms</div>
          <div class="kpi-sub mono-num">P95: ${metrics.p95_latency_ms} ms · TTFT: ${metrics.avg_ttft_ms} ms</div>
        </div>
        <div class="glass-card kpi-card">
          <div class="muted-label">Token 消耗 / 预估费用</div>
          <div class="kpi-value mono-num">${metrics.total_tokens.toLocaleString()}</div>
          <div class="kpi-sub mono-num">预估总成本: $${metrics.estimated_cost_usd}</div>
        </div>
      </div>

      <div class="glass-card" style="padding:20px;">
        <div class="panel-header" style="margin-bottom:14px;">
          <div>
            <h2>模型调用明细日志</h2>
            <p class="muted-text">完整记录客户端 IP、调用时间、用户、模型、延迟、Token 与结构化返回摘要（自动兼容旧版 v1 历史日志）</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input id="log-filter-ip" class="glass-input" style="width:140px;" placeholder="按 IP 筛选" />
            <input id="log-filter-search" class="glass-input" style="width:180px;" placeholder="搜索提示词/模型/用户" />
            <select id="log-filter-status" class="glass-select" style="width:120px;">
              <option value="">全部状态</option>
              <option value="success">成功</option>
              <option value="error">失败</option>
            </select>
            <button id="log-filter-btn" class="btn-primary btn-sm" type="button">查询</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>客户端 IP</th>
                <th>用户 / 模式</th>
                <th>服务商 / 模型</th>
                <th>状态</th>
                <th>延迟</th>
                <th>Tokens</th>
                <th>请求与返回摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="logs-tbody"></tbody>
          </table>
        </div>
      </div>
    `;
    upgradeSelects(root);

    const fillRows = (items) => {
      const tbody = document.getElementById("logs-tbody");
      if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="muted-text" style="text-align:center;padding:24px;">暂无调用日志记录</td></tr>`;
        return;
      }
      tbody.innerHTML = "";
      items.forEach((lg) => {
        const tr = document.createElement("tr");
        const legacyBadge = lg.is_legacy ? ` <span class="pill-badge pill-warn">旧版 v1</span>` : "";
        tr.innerHTML = `
          <td class="mono-num" style="white-space:nowrap;">${esc(fmtTime(lg.created_at))}</td>
          <td class="mono-num">${esc(lg.client_ip)}</td>
          <td>${esc(lg.username || "-")} <span class="pill-badge">${esc(lg.mode || "-")}</span>${legacyBadge}</td>
          <td>${esc(lg.provider)} / <strong>${esc(lg.model_id)}</strong></td>
          <td>${lg.status === "success" ? `<span class="pill-badge pill-success">HTTP ${lg.http_status}</span>` : `<span class="pill-badge pill-danger">ERR ${lg.http_status}</span>`}</td>
          <td class="mono-num">${lg.latency_ms} ms</td>
          <td class="mono-num">${lg.total_tokens || 0}</td>
          <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(lg.request_summary || lg.error_detail || lg.response_summary)}</td>
          <td><button class="btn-ghost btn-xs detail-btn" type="button">详情</button></td>
        `;
        tr.querySelector(".detail-btn").onclick = () => openLogInspector(lg);
        tbody.appendChild(tr);
      });
    };

    fillRows(logsRes.items || []);

    document.getElementById("log-filter-btn").onclick = async () => {
      const q = new URLSearchParams({ limit: "60" });
      const ip = document.getElementById("log-filter-ip").value.trim();
      const s = document.getElementById("log-filter-search").value.trim();
      const st = document.getElementById("log-filter-status").value;
      if (ip) q.set("client_ip", ip);
      if (s) q.set("search", s);
      if (st) q.set("status", st);
      const res = await request(`/api/admin/logs?${q.toString()}`);
      fillRows(res.items || []);
    };
  }

  /* ================================================================
     2. Dynamic Provider & Live API Model Discovery Config + Editor
     ================================================================ */
  function getAllVariants() {
    const out = [];
    ((state.catalog && state.catalog.providers) || []).forEach((p) => {
      (p.variants || []).forEach((v) => out.push({ ...v, provider_name: p.name }));
    });
    return out;
  }

  async function renderProvidersTab(seq = state.tabSeq) {
    const root = document.getElementById("admin-content");
    if (!getCached("/api/admin/providers/catalog", 60000) || !getCached("/api/admin/accounts", 25000)) {
      renderAdminSkeleton("table");
    }
    const [catalog, accRes] = await Promise.all([
      cachedRequest("/api/admin/providers/catalog", { ttlMs: 60000 }),
      cachedRequest("/api/admin/accounts", { ttlMs: 25000 }),
    ]);
    if (seq !== state.tabSeq) return;
    state.catalog = catalog;
    state.accounts = accRes.accounts || [];
    state.fetchedModels = [];
    state.selectedModelIds = new Set();

    const allVariants = getAllVariants();

    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <h2>添加服务商账号（实时拉取接口模型）</h2>
        <p class="muted-text" style="margin-bottom:14px;">
          接口地址与变体统一维护于 <code>providers.json</code>；模型列表不再写死，填写凭证后点击「从接口实时获取模型」即可从服务商 API 拉取并勾选启用。已添加的服务商可随时点击「编辑」进行高级参数与单模型能力微调。
        </p>
        <form id="add-account-form" class="form-stack">
          <div class="form-grid-2">
            <div class="field-group">
              <label>服务商与接口变体<span class="req-star">*</span></label>
              <select id="variant-select" class="glass-select">
                ${allVariants.map((v) => `<option value="${v.id}">${esc(v.provider_name)} — ${esc(v.name)}</option>`).join("")}
              </select>
            </div>
            <div class="field-group">
              <label>账号备注名称<span class="req-star">*</span></label>
              <input id="account-name-input" class="glass-input" placeholder="例如：主用 Google AI Studio Key" required />
            </div>
          </div>
          <div id="variant-meta-banner" class="policy-banner"></div>
          <div id="dynamic-credential-fields" class="form-grid-2"></div>

          <div class="field-group">
            <label>从服务商 API 实时获取可用模型<span class="req-star">*</span></label>
            <div class="live-models-toolbar">
              <button type="button" id="fetch-live-models-btn" class="btn-primary btn-sm">↻ 从接口实时获取模型</button>
              <input id="live-models-search" class="glass-input" style="max-width:220px;" placeholder="筛选已拉取模型 ID..." />
              <button type="button" id="select-rec-models-btn" class="btn-ghost btn-xs">仅选音视频/图像</button>
              <button type="button" id="select-all-models-btn" class="btn-ghost btn-xs">全选</button>
              <button type="button" id="clear-all-models-btn" class="btn-ghost btn-xs">清空</button>
            </div>
            <div id="live-models-status" class="muted-text" style="font-size:12px;margin:6px 0;">
              请先填写上方接口凭证，然后点击「从接口实时获取模型」。
            </div>
            <div id="dynamic-model-checkboxes" class="live-models-grid"></div>
            <div class="live-models-toolbar" style="margin-top:8px;">
              <input id="custom-model-id-input" class="glass-input" style="max-width:280px;" placeholder="可选：手动补充未列出的模型 ID" />
              <button type="button" id="add-custom-model-btn" class="btn-ghost btn-sm">+ 添加模型 ID</button>
            </div>
          </div>

          <div><button type="submit" class="btn-primary">保存并启用服务商账号</button></div>
        </form>
      </div>

      <div class="glass-card" style="padding:20px;">
        <h2 style="margin-bottom:12px;">已配置的服务商账号 (${state.accounts.length})</h2>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr><th>名称</th><th>服务商 / 变体</th><th>已启用模型数</th><th>优先级 / 状态</th><th>操作</th></tr>
            </thead>
            <tbody id="accounts-tbody"></tbody>
          </table>
        </div>
      </div>
    `;

    const collectCredentials = () => {
      const credentials = {};
      document.querySelectorAll("#add-account-form [data-cred-key]").forEach((el) => {
        credentials[el.dataset.credKey] = el.value.trim();
      });
      return credentials;
    };

    const renderLiveModelsGrid = () => {
      const box = document.getElementById("dynamic-model-checkboxes");
      const kw = (document.getElementById("live-models-search")?.value || "").trim().toLowerCase();
      const filtered = state.fetchedModels.filter((m) => {
        if (!kw) return true;
        return (
          (m.id || "").toLowerCase().includes(kw) ||
          (m.name || "").toLowerCase().includes(kw) ||
          (m.capabilities || []).some((c) => c.toLowerCase().includes(kw))
        );
      });

      if (!state.fetchedModels.length) {
        box.innerHTML = `<div class="muted-text" style="font-size:12px;padding:12px;">尚未拉取模型。点击「从接口实时获取模型」即可从服务商接口动态获取，或在下方手动添加模型 ID。</div>`;
        return;
      }
      if (!filtered.length) {
        box.innerHTML = `<div class="muted-text" style="font-size:12px;padding:12px;">没有匹配「${esc(kw)}」的模型</div>`;
        return;
      }
      // Safely sort selected models to the top for display only; always bind by m.id (never array index)
      const sortedFiltered = [...filtered].sort((a, b) => {
        const aSel = state.selectedModelIds.has(a.id) ? 0 : 1;
        const bSel = state.selectedModelIds.has(b.id) ? 0 : 1;
        return aSel - bSel;
      });
      box.innerHTML = "";
      sortedFiltered.forEach((m) => {
        const modelRef = state.fetchedModels.find((item) => item.id === m.id) || m;
        const checked = state.selectedModelIds.has(modelRef.id);
        const caps = (modelRef.capabilities || [])
          .slice(0, 4)
          .map((c) => `<span class="pill-badge" style="font-size:10px;padding:1px 6px;">${esc(CAP_LABELS[c] || c)}</span>`)
          .join("");
        const maskBadge = (modelRef.capabilities || []).includes("image_edit")
          ? `<button type="button" class="pe-mask-mini-btn ${modelRef.supports_mask_edit ? "active" : ""}" data-model-id="${esc(modelRef.id)}" title="${modelRef.detected_mask_edit ? "自动检测支持画笔编辑（点击可手动切换）" : "自动检测暂不支持画笔编辑（点击可手动开启）"}">${modelRef.supports_mask_edit ? "画布开" : "画布关"}</button>`
          : "";
        const lbl = document.createElement("label");
        lbl.className = `live-model-chip ${checked ? "selected" : ""}`;
        lbl.dataset.modelId = modelRef.id;
        lbl.innerHTML = `
          <input type="checkbox" class="model-check" value="${esc(modelRef.id)}" ${checked ? "checked" : ""} />
          <div style="min-width:0;flex:1;">
            <div class="live-model-id">${esc(modelRef.id)}</div>
            ${modelRef.name && modelRef.name !== modelRef.id ? `<div class="muted-text" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(modelRef.name)}</div>` : ""}
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:4px;">${caps}${maskBadge}</div>
          </div>
        `;
        const cb = lbl.querySelector(".model-check");
        cb.onchange = () => {
          if (cb.checked) state.selectedModelIds.add(modelRef.id);
          else state.selectedModelIds.delete(modelRef.id);
          renderLiveModelsGrid();
        };
        const maskBtn = lbl.querySelector(".pe-mask-mini-btn");
        if (maskBtn) {
          maskBtn.onclick = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            modelRef.supports_mask_edit = !modelRef.supports_mask_edit;
            maskBtn.classList.toggle("active", !!modelRef.supports_mask_edit);
            maskBtn.textContent = modelRef.supports_mask_edit ? "画布开" : "画布关";
          };
        }
        box.appendChild(lbl);
      });
    };

    const renderVariantFields = () => {
      const vid = document.getElementById("variant-select").value;
      const v = allVariants.find((x) => x.id === vid);
      if (!v) return;
      state.fetchedModels = [];
      state.selectedModelIds = new Set();
      document.getElementById("variant-meta-banner").innerHTML = `
        <div><strong>默认接口地址模板：</strong><code>${esc(v.base_url)}</code></div>
        <div style="margin-top:4px;">${esc(v.description)}</div>
      `;
      const fieldsHost = document.getElementById("dynamic-credential-fields");
      fieldsHost.innerHTML = (v.config_fields || [])
        .map((f) => {
          if (f.type === "select") {
            return `
              <div class="field-group">
                <label>${esc(f.label)}${f.required ? '<span class="req-star">*</span>' : ""}</label>
                <select data-cred-key="${esc(f.key)}" class="glass-select">
                  ${(f.options || []).map((o) => `<option value="${esc(o)}" ${o === f.default ? "selected" : ""}>${esc(o)}</option>`).join("")}
                </select>
                <span class="muted-text" style="font-size:11px;">${esc(f.help || "")}</span>
              </div>
            `;
          }
          return `
            <div class="field-group">
              <label>${esc(f.label)}${f.required ? '<span class="req-star">*</span>' : ""}</label>
              <input type="${f.type === "password" ? "password" : "text"}" data-cred-key="${esc(f.key)}" class="glass-input"
                     placeholder="${esc(f.placeholder || "")}" value="${esc(f.default || "")}" ${f.required ? "required" : ""} />
              <span class="muted-text" style="font-size:11px;">${esc(f.help || "")}</span>
            </div>
          `;
        })
        .join("");

      upgradeSelects(fieldsHost);
      const statusEl = document.getElementById("live-models-status");
      if (statusEl) statusEl.textContent = "请先填写上方接口凭证，然后点击「从接口实时获取模型」。";
      renderLiveModelsGrid();
    };

    document.getElementById("variant-select").onchange = renderVariantFields;
    renderVariantFields();
    upgradeSelects(root);

    document.getElementById("fetch-live-models-btn").onclick = async () => {
      const btn = document.getElementById("fetch-live-models-btn");
      const statusEl = document.getElementById("live-models-status");
      const variant_id = document.getElementById("variant-select").value;
      const credentials = collectCredentials();
      btn.disabled = true;
      btn.textContent = "拉取中...";
      statusEl.textContent = "正在请求服务商 API 实时获取模型列表...";
      try {
        const res = await request("/api/admin/providers/fetch-models", {
          method: "POST",
          body: JSON.stringify({ variant_id, credentials }),
        });
        if (!res.ok) {
          statusEl.innerHTML = `<span style="color:#fca5a5;">${esc(res.message || "实时拉取失败")}</span>`;
          toast(res.message || "拉取模型失败", true);
        } else {
          state.fetchedModels = res.models || [];
          const rec = state.fetchedModels.filter((m) => m.recommended_media);
          const defaults = rec.length ? rec : state.fetchedModels;
          state.selectedModelIds = new Set(defaults.map((m) => m.id));
          statusEl.innerHTML = `<span style="color:#86efac;">${esc(res.message || `已拉取 ${state.fetchedModels.length} 个模型`)}（${res.latency_ms || 0} ms，已默认勾选 ${state.selectedModelIds.size} 个）</span>`;
          renderLiveModelsGrid();
          toast(`成功获取 ${state.fetchedModels.length} 个实时模型`);
        }
      } catch (err) {
        statusEl.innerHTML = `<span style="color:#fca5a5;">${esc(err.message)}</span>`;
        toast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = "↻ 从接口实时获取模型";
      }
    };

    document.getElementById("live-models-search").oninput = renderLiveModelsGrid;

    document.getElementById("select-rec-models-btn").onclick = () => {
      const rec = state.fetchedModels.filter((m) => m.recommended_media);
      state.selectedModelIds = new Set((rec.length ? rec : state.fetchedModels).map((m) => m.id));
      renderLiveModelsGrid();
    };
    document.getElementById("select-all-models-btn").onclick = () => {
      state.selectedModelIds = new Set(state.fetchedModels.map((m) => m.id));
      renderLiveModelsGrid();
    };
    document.getElementById("clear-all-models-btn").onclick = () => {
      state.selectedModelIds = new Set();
      renderLiveModelsGrid();
    };

    document.getElementById("add-custom-model-btn").onclick = () => {
      const input = document.getElementById("custom-model-id-input");
      const mid = (input.value || "").trim();
      if (!mid) return;
      if (!state.fetchedModels.some((m) => m.id === mid)) {
        state.fetchedModels.unshift({
          id: mid,
          name: mid,
          capabilities: ["text2video", "img2video", "text2image", "image_edit", "tvc", "ecommerce"],
          recommended_media: true,
        });
      }
      state.selectedModelIds.add(mid);
      input.value = "";
      renderLiveModelsGrid();
    };

    document.getElementById("add-account-form").onsubmit = async (e) => {
      e.preventDefault();
      const variant_id = document.getElementById("variant-select").value;
      const name = document.getElementById("account-name-input").value.trim();
      const credentials = collectCredentials();
      const enabled_models = Array.from(state.selectedModelIds);
      if (!enabled_models.length) {
        toast("请先点击「从接口实时获取模型」并至少勾选 1 个模型，或手动添加模型 ID", true);
        return;
      }
      const models_catalog = state.fetchedModels.filter((m) => state.selectedModelIds.has(m.id));
      try {
        await request("/api/admin/accounts", {
          method: "POST",
          body: JSON.stringify({ name, variant_id, credentials, enabled_models, models_catalog, is_enabled: true }),
        });
        toast("服务商账号及实时模型列表已保存");
        invalidateCache("/api/admin/accounts"); invalidateCache("/api/models"); await renderProvidersTab();
      } catch (err) {
        toast(err.message, true);
      }
    };

    const tbody = document.getElementById("accounts-tbody");
    if (!state.accounts.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted-text" style="text-align:center;padding:20px;">尚未配置任何服务商账号</td></tr>`;
    } else {
      tbody.innerHTML = "";
      state.accounts.forEach((acc) => {
        const isDef = acc.extra_config && acc.extra_config.is_default;
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>
            <strong>${esc(acc.name)}</strong>
            ${isDef ? `<span class="pill-badge" style="margin-left:6px;">默认</span>` : ""}
          </td>
          <td>${esc(acc.provider)} · <code>${esc(acc.variant_id)}</code></td>
          <td class="mono-num">${(acc.enabled_models || []).length} 个模型</td>
          <td>
            <span class="pill-badge mono-num" title="路由优先级">P${acc.priority ?? 100}</span>
            ${acc.is_enabled ? `<span class="pill-badge pill-success">已启用</span>` : `<span class="pill-badge pill-warn">已停用</span>`}
          </td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn-primary btn-xs edit-btn" type="button">编辑</button>
            <button class="btn-ghost btn-xs sync-btn" type="button">↻ 同步模型</button>
            <button class="btn-ghost btn-xs test-btn" type="button">测通</button>
            <button class="btn-ghost btn-xs toggle-btn" type="button">${acc.is_enabled ? "停用" : "启用"}</button>
            <button class="btn-ghost btn-xs btn-danger del-btn" type="button">删除</button>
          </td>
        `;
        tr.querySelector(".edit-btn").onclick = () => openProviderEditModal(acc.id);
        tr.querySelector(".sync-btn").onclick = async (ev) => {
          const b = ev.currentTarget;
          b.disabled = true;
          b.textContent = "同步中...";
          try {
            const res = await request(`/api/admin/accounts/${acc.id}/sync-models`, { method: "POST" });
            if (res.ok) {
              toast(`已同步 ${(res.models || []).length} 个模型（启用 ${(res.enabled_models || []).length} 个）`);
              invalidateCache("/api/admin/accounts"); invalidateCache("/api/models"); await renderProvidersTab();
            } else {
              toast(`${res.message || "同步模型失败"}`, true);
            }
          } catch (err) {
            toast(err.message, true);
          } finally {
            b.disabled = false;
            b.textContent = "↻ 同步模型";
          }
        };
        tr.querySelector(".test-btn").onclick = async () => {
          toast("正在测试接口连通性...");
          const res = await request(`/api/admin/accounts/${acc.id}/test`, { method: "POST" });
          toast(res.ok ? `${res.message} (${res.latency_ms}ms)` : `${res.message}`, !res.ok);
        };
        tr.querySelector(".toggle-btn").onclick = async () => {
          await request(`/api/admin/accounts/${acc.id}`, {
            method: "PUT",
            body: JSON.stringify({ is_enabled: !acc.is_enabled }),
          });
          invalidateCache("/api/admin/accounts"); invalidateCache("/api/models"); await renderProvidersTab();
        };
        tr.querySelector(".del-btn").onclick = async () => {
          if (!confirm(`确认删除服务商账号「${acc.name}」？`)) return;
          await request(`/api/admin/accounts/${acc.id}`, { method: "DELETE" });
          invalidateCache("/api/admin/accounts"); invalidateCache("/api/models"); await renderProvidersTab();
        };
        tbody.appendChild(tr);
      });
    }
  }

  /* ================================================================
     2b. Provider Account Editor Modal (FastGPT-grade capability depth)
     ================================================================ */
  async function openProviderEditModal(accountId) {
    try {
      const res = await request(`/api/admin/accounts/${accountId}`);
      const acc = res.account;
      if (!acc) return toast("未找到该服务商账号", true);

      const enabledSet = new Set(acc.enabled_models || []);
      const catalogMap = new Map();
      (acc.models_catalog || []).forEach((m) => {
        if (m && m.id) {
          catalogMap.set(m.id, {
            id: m.id,
            name: m.name || m.id,
            media_type: m.media_type || "",
            protocol: m.protocol || "",
            aspect_ratios: Array.isArray(m.aspect_ratios) ? [...m.aspect_ratios] : undefined,
            durations: Array.isArray(m.durations) ? [...m.durations] : undefined,
            recommended_media: m.recommended_media,
            detected_mask_edit: !!m.detected_mask_edit,
            supports_mask_edit: typeof m.supports_mask_edit === "boolean" ? m.supports_mask_edit : !!m.detected_mask_edit,
            capabilities: Array.isArray(m.capabilities) ? [...m.capabilities] : ["text2video", "img2video", "text2image", "image_edit"],
            estimated_cost_usd: m.estimated_cost_usd ?? 0,
            enabled: enabledSet.has(m.id),
          });
        }
      });
      (acc.enabled_models || []).forEach((mid) => {
        if (!catalogMap.has(mid)) {
          catalogMap.set(mid, {
            id: mid,
            name: mid,
            media_type: "",
            protocol: "",
            detected_mask_edit: false,
            supports_mask_edit: false,
            capabilities: ["text2video", "img2video", "text2image", "image_edit", "tvc", "ecommerce"],
            estimated_cost_usd: 0,
            enabled: true,
          });
        }
      });

      const extra = acc.extra_config || {};
      let headersText = "";
      if (extra.custom_headers && typeof extra.custom_headers === "object" && Object.keys(extra.custom_headers).length) {
        headersText = JSON.stringify(extra.custom_headers, null, 2);
      }

      state.editDraft = {
        id: acc.id,
        name: acc.name || "",
        variant_id: acc.variant_id || "",
        priority: acc.priority ?? 100,
        is_enabled: !!acc.is_enabled,
        masked_credentials: acc.credentials || {},
        credentials_edits: {},
        extra_config: {
          base_url_override: extra.base_url_override || (acc.credentials && acc.credentials.custom_base_url) || "",
          timeout_sec: extra.timeout_sec ?? 120,
          max_concurrency: extra.max_concurrency ?? 5,
          proxy_url: extra.proxy_url || "",
          custom_headers_text: headersText,
          notes: extra.notes || "",
          is_default: !!extra.is_default,
        },
        models: Array.from(catalogMap.values()),
      };
      state.editTab = "basic";
      state.editModelSearch = "";

      document.getElementById("pe-modal-title").textContent = `编辑服务商 · ${acc.name}`;
      document.getElementById("pe-modal-sub").textContent = `${acc.provider} / ${acc.variant_id} · 修改凭证、高级连接参数及单模型能力映射`;
      const statusEl = document.getElementById("pe-test-status");
      if (statusEl) statusEl.textContent = "";

      renderProviderEditModalBody();
      document.getElementById("provider-edit-modal").classList.remove("hidden");
    } catch (err) {
      toast(err.message || "加载服务商详情失败", true);
    }
  }

  function syncEditDraftFromDom() {
    const d = state.editDraft;
    if (!d) return;
    if (state.editTab === "basic") {
      const nameEl = document.getElementById("pe-name");
      const varEl = document.getElementById("pe-variant");
      const prioEl = document.getElementById("pe-priority");
      const enEl = document.getElementById("pe-enabled");
      const defEl = document.getElementById("pe-is-default");
      if (nameEl) d.name = nameEl.value.trim();
      if (varEl) d.variant_id = varEl.value;
      if (prioEl) d.priority = parseInt(prioEl.value || "100", 10) || 100;
      if (enEl) d.is_enabled = enEl.checked;
      if (defEl) d.extra_config.is_default = defEl.checked;
      document.querySelectorAll("#pe-modal-body [data-pe-cred]").forEach((el) => {
        const key = el.dataset.peCred;
        const val = el.value.trim();
        if (el.type === "password") {
          if (val) d.credentials_edits[key] = val;
        } else {
          d.credentials_edits[key] = val;
        }
      });
    } else if (state.editTab === "advanced") {
      const baseEl = document.getElementById("pe-base-url");
      const toEl = document.getElementById("pe-timeout-sec");
      const concEl = document.getElementById("pe-max-concurrency");
      const proxyEl = document.getElementById("pe-proxy-url");
      const hdrEl = document.getElementById("pe-custom-headers");
      const notesEl = document.getElementById("pe-notes");
      if (baseEl) d.extra_config.base_url_override = baseEl.value.trim();
      if (toEl) d.extra_config.timeout_sec = Math.max(5, parseInt(toEl.value || "120", 10) || 120);
      if (concEl) d.extra_config.max_concurrency = Math.max(1, parseInt(concEl.value || "5", 10) || 5);
      if (proxyEl) d.extra_config.proxy_url = proxyEl.value.trim();
      if (hdrEl) d.extra_config.custom_headers_text = hdrEl.value;
      if (notesEl) d.extra_config.notes = notesEl.value.trim();
    }
  }

  function renderProviderEditModalBody() {
    const d = state.editDraft;
    const body = document.getElementById("pe-modal-body");
    if (!d || !body) return;

    document.querySelectorAll("[data-pe-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.peTab === state.editTab);
    });

    const allVariants = getAllVariants();
    const currentVariant = allVariants.find((v) => v.id === d.variant_id) || allVariants[0];

    if (state.editTab === "basic") {
      const credFieldsHtml = ((currentVariant && currentVariant.config_fields) || [])
        .map((f) => {
          const maskedVal = d.masked_credentials[f.key] || "";
          const editedVal = d.credentials_edits[f.key];
          if (f.type === "select") {
            const cur = editedVal !== undefined ? editedVal : (maskedVal || f.default || "");
            return `
              <div class="field-group">
                <label>${esc(f.label)}${f.required ? '<span class="req-star">*</span>' : ""}</label>
                <select data-pe-cred="${esc(f.key)}" class="glass-select">
                  ${(f.options || []).map((o) => `<option value="${esc(o)}" ${o === cur ? "selected" : ""}>${esc(o)}</option>`).join("")}
                </select>
                <span class="muted-text" style="font-size:11px;">${esc(f.help || "")}</span>
              </div>
            `;
          }
          if (f.type === "password") {
            const ph = maskedVal ? `已加密保存 (${maskedVal})，留空则保持不变` : (f.placeholder || "");
            return `
              <div class="field-group">
                <label>${esc(f.label)}${f.required ? '<span class="req-star">*</span>' : ""}</label>
                <input type="password" data-pe-cred="${esc(f.key)}" class="glass-input"
                       placeholder="${esc(ph)}" value="${esc(editedVal || "")}" autocomplete="new-password" />
                <span class="muted-text" style="font-size:11px;">${esc(f.help || "留空将自动保留原密钥")}</span>
              </div>
            `;
          }
          const curVal = editedVal !== undefined ? editedVal : (maskedVal || f.default || "");
          return `
            <div class="field-group">
              <label>${esc(f.label)}${f.required ? '<span class="req-star">*</span>' : ""}</label>
              <input type="text" data-pe-cred="${esc(f.key)}" class="glass-input"
                     placeholder="${esc(f.placeholder || "")}" value="${esc(curVal)}" />
              <span class="muted-text" style="font-size:11px;">${esc(f.help || "")}</span>
            </div>
          `;
        })
        .join("");

      body.innerHTML = `
        <div class="form-stack">
          <div class="form-grid-2">
            <div class="field-group">
              <label>账号备注名称<span class="req-star">*</span></label>
              <input id="pe-name" class="glass-input" value="${esc(d.name)}" required />
            </div>
            <div class="field-group">
              <label>服务商与接口变体<span class="req-star">*</span></label>
              <select id="pe-variant" class="glass-select">
                ${allVariants.map((v) => `<option value="${esc(v.id)}" ${v.id === d.variant_id ? "selected" : ""}>${esc(v.provider_name)} — ${esc(v.name)}</option>`).join("")}
              </select>
            </div>
          </div>

          <div class="form-grid-2">
            <div class="field-group">
              <label>路由优先级（数值越小越优先）</label>
              <input id="pe-priority" type="number" min="1" max="9999" class="glass-input mono-num" value="${d.priority}" />
            </div>
            <div class="field-group" style="justify-content:center;gap:10px;padding-top:16px;">
              <label class="checkbox-inline">
                <input type="checkbox" id="pe-enabled" ${d.is_enabled ? "checked" : ""} />
                <span>启用此服务商通道</span>
              </label>
              <label class="checkbox-inline">
                <input type="checkbox" id="pe-is-default" ${d.extra_config.is_default ? "checked" : ""} />
                <span>标记为默认首选通道</span>
              </label>
            </div>
          </div>

          ${currentVariant ? `
            <div class="policy-banner">
              <div><strong>默认接口地址模板：</strong><code>${esc(currentVariant.base_url)}</code></div>
              <div style="margin-top:4px;">${esc(currentVariant.description || "")}</div>
            </div>
          ` : ""}

          <div class="form-grid-2">${credFieldsHtml}</div>
        </div>
      `;

      const varSelect = document.getElementById("pe-variant");
      if (varSelect) {
        varSelect.onchange = () => {
          syncEditDraftFromDom();
          d.variant_id = varSelect.value;
          renderProviderEditModalBody();
        };
      }
      upgradeSelects(body);
    } else if (state.editTab === "advanced") {
      body.innerHTML = `
        <div class="form-stack">
          <div class="field-group">
            <label>自定义 Base URL / 中转网关覆盖（可选）</label>
            <input id="pe-base-url" class="glass-input mono-num" value="${esc(d.extra_config.base_url_override || "")}"
                   placeholder="留空使用默认接口地址；填写例如 https://api.my-gateway.com/v1" />
            <span class="muted-text" style="font-size:11px;">支持私有中转、企业网关或兼容 OpenAI / Gemini 协议的反向代理地址。</span>
          </div>

          <div class="form-grid-2">
            <div class="field-group">
              <label>单次请求超时时间（秒）</label>
              <input id="pe-timeout-sec" type="number" min="5" max="1800" class="glass-input mono-num" value="${d.extra_config.timeout_sec}" />
            </div>
            <div class="field-group">
              <label>最大并发请求数</label>
              <input id="pe-max-concurrency" type="number" min="1" max="100" class="glass-input mono-num" value="${d.extra_config.max_concurrency}" />
            </div>
          </div>

          <div class="field-group">
            <label>HTTP / SOCKS 代理地址（可选）</label>
            <input id="pe-proxy-url" class="glass-input mono-num" value="${esc(d.extra_config.proxy_url || "")}"
                   placeholder="例如：http://127.0.0.1:7890 或 socks5://proxy.internal:1080" />
          </div>

          <div class="field-group">
            <label>自定义 HTTP 请求头 JSON（可选）</label>
            <textarea id="pe-custom-headers" class="glass-textarea mono-num" rows="4"
                      placeholder='例如：{"X-Workspace-Id": "prod-01", "CF-Access-Client-Id": "..."}'>${esc(d.extra_config.custom_headers_text || "")}</textarea>
            <span class="muted-text" style="font-size:11px;">必须为合法 JSON 对象，将在调用该服务商接口时自动附加到请求头中。</span>
          </div>

          <div class="field-group">
            <label>运维备注</label>
            <textarea id="pe-notes" class="glass-textarea" rows="2" placeholder="记录计费周期、额度限制或账号归属人等内部备注...">${esc(d.extra_config.notes || "")}</textarea>
          </div>
        </div>
      `;
    } else if (state.editTab === "models") {
      const enabledCount = d.models.filter((m) => m.enabled).length;
      body.innerHTML = `
        <div class="form-stack">
          <div class="live-models-toolbar">
            <button type="button" id="pe-sync-models-btn" class="btn-primary btn-sm">↻ 从接口实时同步模型</button>
            <input id="pe-models-search" class="glass-input" style="max-width:220px;" value="${esc(state.editModelSearch)}" placeholder="搜索模型 ID 或别名..." />
            <button type="button" id="pe-select-all-btn" class="btn-ghost btn-xs">全选</button>
            <button type="button" id="pe-clear-all-btn" class="btn-ghost btn-xs">全部停用</button>
            <span id="pe-enabled-counter" class="muted-text mono-num" style="font-size:12px;margin-left:auto;">已启用 ${enabledCount} / ${d.models.length}</span>
          </div>

          <div class="live-models-toolbar">
            <input id="pe-add-model-input" class="glass-input" style="max-width:280px;" placeholder="手动新增模型 ID（如 veo-3.1-fast）" />
            <button type="button" id="pe-add-model-btn" class="btn-ghost btn-sm">+ 添加自定义模型</button>
          </div>

          <div id="pe-models-list" class="pe-models-list"></div>
        </div>
      `;

      const updateEnabledCounter = () => {
        const cntEl = document.getElementById("pe-enabled-counter");
        if (cntEl) {
          const cnt = d.models.filter((item) => item.enabled).length;
          cntEl.textContent = `已启用 ${cnt} / ${d.models.length}`;
        }
      };

      const renderModelCards = () => {
        const listEl = document.getElementById("pe-models-list");
        if (!listEl) return;
        const kw = (state.editModelSearch || "").trim().toLowerCase();
        const visible = d.models.filter((m) => {
          if (!kw) return true;
          return (
            m.id.toLowerCase().includes(kw) ||
            (m.name || "").toLowerCase().includes(kw) ||
            (m.capabilities || []).some((c) => c.toLowerCase().includes(kw))
          );
        });

        if (!visible.length) {
          listEl.innerHTML = `<div class="muted-text" style="padding:18px;text-align:center;">暂无匹配的模型。可点击「从接口实时同步模型」或手动添加模型 ID。</div>`;
          return;
        }

        // Pin enabled models to top strictly for display while preserving original order inside each group;
        // every mutation resolves by model.id so reordering never breaks any binding or upstream call.
        const sortedVisible = [...visible].sort((a, b) => {
          if (a.enabled === b.enabled) return 0;
          return a.enabled ? -1 : 1;
        });

        listEl.innerHTML = "";
        sortedVisible.forEach((viewModel) => {
          const modelId = viewModel.id;
          const m = d.models.find((item) => item.id === modelId);
          if (!m) return;
          const hasImgEdit = (m.capabilities || []).includes("image_edit");
          const detectedText = m.detected_mask_edit ? "检测：支持画笔" : "检测：不支持画笔";
          const card = document.createElement("div");
          card.className = `pe-model-card ${m.enabled ? "enabled" : ""}`;
          card.dataset.modelId = modelId;
          card.innerHTML = `
            <div class="pe-model-top">
              <label class="checkbox-inline" style="flex:1;min-width:0;">
                <input type="checkbox" class="pe-m-enable" ${m.enabled ? "checked" : ""} />
                <strong class="mono-num" style="font-size:13px;overflow:hidden;text-overflow:ellipsis;">${esc(modelId)}</strong>
                ${m.enabled ? `<span class="pe-pinned-tag">已启用置顶</span>` : ""}
              </label>
              <button type="button" class="btn-ghost btn-xs btn-danger pe-m-remove">移除</button>
            </div>
            <div class="pe-model-inputs">
              <div class="field-group">
                <label style="font-size:11px;">显示别名</label>
                <input type="text" class="glass-input pe-m-alias" value="${esc(m.name || modelId)}" placeholder="前端展示名称" />
              </div>
              <div class="field-group">
                <label style="font-size:11px;">预估单次成本 (USD)</label>
                <input type="number" step="0.001" min="0" class="glass-input mono-num pe-m-cost" value="${m.estimated_cost_usd ?? 0}" />
              </div>
            </div>
            <div class="pe-cap-chips">
              ${ALL_CAPS.map((cap) => {
                const active = (m.capabilities || []).includes(cap);
                return `<button type="button" class="pe-cap-chip ${active ? "active" : ""}" data-cap="${cap}">${esc(CAP_LABELS[cap])}</button>`;
              }).join("")}
            </div>
            <div class="pe-mask-row ${hasImgEdit ? "" : "muted-mask-row"}">
              <label class="checkbox-inline pe-mask-toggle-label">
                <input type="checkbox" class="pe-m-mask-toggle" ${m.supports_mask_edit ? "checked" : ""} ${hasImgEdit ? "" : "disabled"} />
                <span>允许画布编辑（局部蒙版重绘）</span>
              </label>
              <span class="pe-mask-detect-badge ${m.detected_mask_edit ? "supported" : "unsupported"}">${detectedText}</span>
            </div>
          `;

          const enCb = card.querySelector(".pe-m-enable");
          enCb.onchange = () => {
            const target = d.models.find((item) => item.id === modelId);
            if (!target) return;
            target.enabled = enCb.checked;
            updateEnabledCounter();
            renderModelCards();
          };
          card.querySelector(".pe-m-alias").oninput = (ev) => {
            const target = d.models.find((item) => item.id === modelId);
            if (target) target.name = ev.target.value;
          };
          card.querySelector(".pe-m-cost").oninput = (ev) => {
            const target = d.models.find((item) => item.id === modelId);
            if (target) target.estimated_cost_usd = parseFloat(ev.target.value || "0") || 0;
          };
          const maskCb = card.querySelector(".pe-m-mask-toggle");
          maskCb.onchange = () => {
            const target = d.models.find((item) => item.id === modelId);
            if (target) target.supports_mask_edit = maskCb.checked;
          };
          card.querySelectorAll(".pe-cap-chip").forEach((chip) => {
            chip.onclick = () => {
              const target = d.models.find((item) => item.id === modelId);
              if (!target) return;
              const cap = chip.dataset.cap;
              const idx = target.capabilities.indexOf(cap);
              if (idx >= 0) target.capabilities.splice(idx, 1);
              else target.capabilities.push(cap);
              chip.classList.toggle("active", idx < 0);
              if (cap === "image_edit") {
                const nowHas = target.capabilities.includes("image_edit");
                maskCb.disabled = !nowHas;
                if (!nowHas) {
                  target.supports_mask_edit = false;
                  maskCb.checked = false;
                }
                card.querySelector(".pe-mask-row").classList.toggle("muted-mask-row", !nowHas);
              }
            };
          });
          card.querySelector(".pe-m-remove").onclick = () => {
            d.models = d.models.filter((item) => item.id !== modelId);
            renderProviderEditModalBody();
          };
          listEl.appendChild(card);
        });
      };

      renderModelCards();

      document.getElementById("pe-models-search").oninput = (e) => {
        state.editModelSearch = e.target.value;
        renderModelCards();
      };
      document.getElementById("pe-select-all-btn").onclick = () => {
        d.models.forEach((m) => (m.enabled = true));
        renderProviderEditModalBody();
      };
      document.getElementById("pe-clear-all-btn").onclick = () => {
        d.models.forEach((m) => (m.enabled = false));
        renderProviderEditModalBody();
      };
      document.getElementById("pe-add-model-btn").onclick = () => {
        const inp = document.getElementById("pe-add-model-input");
        const mid = (inp.value || "").trim();
        if (!mid) return;
        const existing = d.models.find((m) => m.id === mid);
        if (existing) {
          existing.enabled = true;
        } else {
          d.models.unshift({
            id: mid,
            name: mid,
            capabilities: ["text2video", "img2video", "text2image", "image_edit", "tvc", "ecommerce"],
            estimated_cost_usd: 0,
            enabled: true,
          });
        }
        inp.value = "";
        renderProviderEditModalBody();
      };
      document.getElementById("pe-sync-models-btn").onclick = async () => {
        const btn = document.getElementById("pe-sync-models-btn");
        btn.disabled = true;
        btn.textContent = "同步中...";
        try {
          const res = await request(`/api/admin/accounts/${d.id}/sync-models`, { method: "POST" });
          if (!res.ok) {
            toast(res.message || "实时同步失败", true);
          } else {
            const byId = new Map(d.models.map((m) => [m.id, m]));
            (res.models || []).forEach((rm) => {
              if (!rm || !rm.id) return;
              if (!byId.has(rm.id)) {
                d.models.push({
                  id: rm.id,
                  name: rm.name || rm.id,
                  media_type: rm.media_type || "",
                  protocol: rm.protocol || "",
                  aspect_ratios: rm.aspect_ratios,
                  durations: rm.durations,
                  recommended_media: rm.recommended_media,
                  detected_mask_edit: !!rm.detected_mask_edit,
                  supports_mask_edit: typeof rm.supports_mask_edit === "boolean" ? rm.supports_mask_edit : !!rm.detected_mask_edit,
                  capabilities: Array.isArray(rm.capabilities) ? rm.capabilities : ["text2image"],
                  estimated_cost_usd: rm.estimated_cost_usd ?? 0,
                  enabled: !!rm.recommended_media,
                });
              } else {
                const ex = byId.get(rm.id);
                if (!ex.media_type && rm.media_type) ex.media_type = rm.media_type;
                if (!ex.protocol && rm.protocol) ex.protocol = rm.protocol;
                if (typeof rm.detected_mask_edit === "boolean") ex.detected_mask_edit = rm.detected_mask_edit;
              }
            });
            toast(`已合并 ${(res.models || []).length} 个实时接口模型`);
            renderProviderEditModalBody();
          }
        } catch (err) {
          toast(err.message || "同步模型失败", true);
        } finally {
          btn.disabled = false;
          btn.textContent = "↻ 从接口实时同步模型";
        }
      };
    }
  }

  function buildEditPayload() {
    syncEditDraftFromDom();
    const d = state.editDraft;
    if (!d) return null;

    let parsedHeaders = {};
    const rawHdr = (d.extra_config.custom_headers_text || "").trim();
    if (rawHdr) {
      try {
        parsedHeaders = JSON.parse(rawHdr);
        if (typeof parsedHeaders !== "object" || Array.isArray(parsedHeaders) || !parsedHeaders) {
          throw new Error("自定义请求头必须是 JSON 对象");
        }
      } catch (err) {
        toast(`自定义请求头 JSON 格式无效：${err.message}`, true);
        return null;
      }
    }

    const extra_config = {
      base_url_override: d.extra_config.base_url_override || "",
      timeout_sec: d.extra_config.timeout_sec || 120,
      max_concurrency: d.extra_config.max_concurrency || 5,
      proxy_url: d.extra_config.proxy_url || "",
      custom_headers: parsedHeaders,
      notes: d.extra_config.notes || "",
      is_default: !!d.extra_config.is_default,
    };

    const enabled_models = d.models.filter((m) => m.enabled).map((m) => m.id);
    const models_catalog = d.models.map((m) => ({
      id: m.id,
      name: (m.name || m.id).trim() || m.id,
      media_type: m.media_type || undefined,
      protocol: m.protocol || undefined,
      aspect_ratios: m.aspect_ratios,
      durations: m.durations,
      recommended_media: m.recommended_media,
      supports_mask_edit: !!m.supports_mask_edit,
      detected_mask_edit: !!m.detected_mask_edit,
      capabilities: m.capabilities || [],
      estimated_cost_usd: Number(m.estimated_cost_usd || 0),
    }));

    return {
      name: d.name,
      variant_id: d.variant_id,
      priority: d.priority,
      is_enabled: d.is_enabled,
      credentials: { ...d.credentials_edits },
      extra_config,
      enabled_models,
      models_catalog,
    };
  }

  async function testProviderEditDraft() {
    const payload = buildEditPayload();
    if (!payload) return;
    const btn = document.getElementById("pe-test-btn");
    const statusEl = document.getElementById("pe-test-status");
    btn.disabled = true;
    btn.textContent = "测试中...";
    if (statusEl) statusEl.textContent = "正在使用当前配置测试接口连通性...";
    try {
      const res = await request(`/api/admin/accounts/${state.editDraft.id}/test`, {
        method: "POST",
        body: JSON.stringify({
          variant_id: payload.variant_id,
          credentials: payload.credentials,
          extra_config: payload.extra_config,
        }),
      });
      if (statusEl) {
        statusEl.innerHTML = res.ok
          ? `<span style="color:#86efac;">${esc(res.message)} (${res.latency_ms} ms)</span>`
          : `<span style="color:#fca5a5;">${esc(res.message || "连通性测试失败")}</span>`;
      }
      toast(res.ok ? `${res.message} (${res.latency_ms}ms)` : `${res.message}`, !res.ok);
    } catch (err) {
      if (statusEl) statusEl.innerHTML = `<span style="color:#fca5a5;">${esc(err.message)}</span>`;
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${window.AIVeo3Icons ? window.AIVeo3Icons.svg("bolt", "ui-ico-sm") : ""}<span>测试连通性</span>`;
    }
  }

  async function saveProviderEditDraft() {
    const payload = buildEditPayload();
    if (!payload) return;
    if (!payload.name) {
      toast("请填写账号备注名称", true);
      return;
    }
    const btn = document.getElementById("pe-save-btn");
    btn.disabled = true;
    btn.textContent = "保存中...";
    try {
      await request(`/api/admin/accounts/${state.editDraft.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      toast("服务商配置已更新");
      closeProviderEditModal();
      invalidateCache("/api/admin/accounts"); invalidateCache("/api/models"); await renderProvidersTab();
    } catch (err) {
      toast(err.message || "保存失败", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "保存修改";
    }
  }

  /* ================================================================
     3. Global Media Library (Storage & Creator Attribution)
     ================================================================ */
  async function renderMediaLibraryTab(seq = state.tabSeq) {
    const root = document.getElementById("admin-content");
    if (!getCached("/api/admin/media?limit=80", 25000)) {
      renderAdminSkeleton("table");
    }
    const [mediaRes, usersRes] = await Promise.all([
      cachedRequest("/api/admin/media?limit=80", { ttlMs: 25000 }),
      cachedRequest("/api/admin/users", { ttlMs: 45000 }),
    ]);
    if (seq !== state.tabSeq) return;
    const users = usersRes.users || [];

    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <div class="panel-header" style="margin-bottom:14px;">
          <div>
            <h2>全站媒体资源库</h2>
            <p class="muted-text">查看全站产出与上传媒体的存储位置（本地 / WebDAV）、文件体积与所属用户</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select id="ml-user" class="glass-select" style="width:130px;">
              <option value="">全部用户</option>
              ${users.map((u) => `<option value="${u.id}">${esc(u.username)}</option>`).join("")}
            </select>
            <select id="ml-storage" class="glass-select" style="width:120px;">
              <option value="">全部存储</option>
              <option value="local">本地缓存</option>
              <option value="webdav">WebDAV 云端</option>
            </select>
            <select id="ml-type" class="glass-select" style="width:110px;">
              <option value="">全部类型</option>
              <option value="video">视频</option>
              <option value="image">图片</option>
            </select>
            <input id="ml-search" class="glass-input" style="width:150px;" placeholder="搜索文件名/用户" />
            <button id="ml-filter-btn" class="btn-primary btn-sm" type="button">筛选</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr><th>缩略图</th><th>文件名</th><th>类型</th><th>存储位置</th><th>体积</th><th>所属用户</th><th>创建时间</th><th>操作</th></tr>
            </thead>
            <tbody id="ml-tbody"></tbody>
          </table>
        </div>
      </div>
    `;
    upgradeSelects(root);

    const fillMedia = (items) => {
      const tbody = document.getElementById("ml-tbody");
      if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="muted-text" style="text-align:center;padding:24px;">暂无匹配的媒体记录</td></tr>`;
        return;
      }
      tbody.innerHTML = "";
      items.forEach((m) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>${m.thumb_url ? `<img src="${mediaUrlWithAuth(m.thumb_url)}" style="width:48px;height:36px;object-fit:cover;border-radius:6px;" loading="lazy" />` : "-"}</td>
          <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.filename)}</td>
          <td><span class="pill-badge">${esc(m.media_type)}</span></td>
          <td>${m.storage_type === "webdav" ? `<span class="pill-badge pill-webdav">WebDAV</span>` : `<span class="pill-badge">本地</span>`}</td>
          <td class="mono-num">${(m.size_bytes / 1024 / 1024).toFixed(2)} MB</td>
          <td>${esc(m.username)}</td>
          <td class="mono-num" style="white-space:nowrap;">${esc(fmtTime(m.created_at))}</td>
          <td style="display:flex;gap:6px;">
            <button class="btn-ghost btn-xs preview-m-btn" type="button">预览</button>
            <button class="btn-ghost btn-xs btn-danger del-m-btn" type="button">删除</button>
          </td>
        `;
        tr.querySelector(".preview-m-btn").onclick = () => window.AIVeo3Studio.openLightbox(m);
        tr.querySelector(".del-m-btn").onclick = async () => {
          if (!confirm(`确认删除媒体「${m.filename}」？`)) return;
          await request(`/api/admin/media/${m.id}`, { method: "DELETE" });
          toast("媒体记录已删除");
          invalidateCache("/api/admin/media"); await renderMediaLibraryTab();
        };
        tbody.appendChild(tr);
      });
    };

    fillMedia(mediaRes.items || []);

    document.getElementById("ml-filter-btn").onclick = async () => {
      const q = new URLSearchParams({ limit: "80" });
      const u = document.getElementById("ml-user").value;
      const st = document.getElementById("ml-storage").value;
      const tp = document.getElementById("ml-type").value;
      const kw = document.getElementById("ml-search").value.trim();
      if (u) q.set("user_id", u);
      if (st) q.set("storage_type", st);
      if (tp) q.set("media_type", tp);
      if (kw) q.set("q", kw);
      const res = await request(`/api/admin/media?${q.toString()}`);
      fillMedia(res.items || []);
    };
  }

  /* ================================================================
     4. WebDAV Storage Offload Config
     ================================================================ */
  async function renderWebdavTab(seq = state.tabSeq) {
    const root = document.getElementById("admin-content");
    if (!getCached("/api/admin/settings", 30000)) {
      renderAdminSkeleton("table");
    }
    const settings = await cachedRequest("/api/admin/settings", { ttlMs: 30000 });
    if (seq !== state.tabSeq) return;
    const w = settings.webdav || {};
    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <h2>WebDAV 挂载存储与大文件自动卸载</h2>
        <p class="muted-text" style="margin-bottom:14px;">
          当生成或上传的文件体积达到设定阈值时，系统保留轻量本地 WebP 缩略图，自动将大原件上传至 WebDAV；用户播放或下载时再透明按需拉回并缓存。
        </p>
        <form id="webdav-form" class="form-stack">
          <label class="checkbox-inline">
            <input type="checkbox" id="wd-enabled" ${w.enabled ? "checked" : ""} />
            <span>启用 WebDAV 大文件自动卸载</span>
          </label>
          <div class="form-grid-2">
            <div class="field-group">
              <label>WebDAV 服务地址</label>
              <input id="wd-url" class="glass-input" value="${esc(w.url || "")}" placeholder="https://dav.example.com/dav" />
            </div>
            <div class="field-group">
              <label>远端存储目录</label>
              <input id="wd-dir" class="glass-input" value="${esc(w.remote_dir || "/aiveo3_media")}" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field-group">
              <label>用户名</label>
              <input id="wd-user" class="glass-input" value="${esc(w.username || "")}" />
            </div>
            <div class="field-group">
              <label>密码 / 应用专用密码</label>
              <input id="wd-pass" type="password" class="glass-input" value="${esc(w.password || "")}" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field-group">
              <label>自动卸载体积阈值 (MB)</label>
              <input id="wd-threshold" type="number" step="0.5" min="0.1" class="glass-input" value="${w.threshold_mb ?? 10}" />
            </div>
            <div class="field-group" style="justify-content:center;">
              <label class="checkbox-inline" style="margin-top:18px;">
                <input type="checkbox" id="wd-del-local" ${w.delete_local_after_upload !== false ? "checked" : ""} />
                <span>上传成功后清理本地大原件（仅保留缩略图）</span>
              </label>
            </div>
          </div>
          <div style="display:flex;gap:10px;">
            <button type="submit" class="btn-primary">保存 WebDAV 配置</button>
            <button type="button" id="wd-test-btn" class="btn-ghost">测试连接</button>
          </div>
        </form>
      </div>
    `;
    document.getElementById("webdav-form").onsubmit = async (e) => {
      e.preventDefault();
      await request("/api/admin/settings/webdav", {
        method: "PUT",
        body: JSON.stringify({
          enabled: document.getElementById("wd-enabled").checked,
          url: document.getElementById("wd-url").value.trim(),
          remote_dir: document.getElementById("wd-dir").value.trim(),
          username: document.getElementById("wd-user").value.trim(),
          password: document.getElementById("wd-pass").value,
          threshold_mb: parseFloat(document.getElementById("wd-threshold").value || "10"),
          delete_local_after_upload: document.getElementById("wd-del-local").checked,
        }),
      });
      toast("WebDAV 配置已保存");
    };
    document.getElementById("wd-test-btn").onclick = async () => {
      const res = await request("/api/admin/settings/webdav/test", { method: "POST" });
      toast(res.ok ? `${res.message}` : `${res.message}`, !res.ok);
    };
  }

  /* ================================================================
     5. User Account Management
     ================================================================ */
  async function renderUsersTab(seq = state.tabSeq) {
    const root = document.getElementById("admin-content");
    if (!getCached("/api/admin/users", 30000)) {
      renderAdminSkeleton("table");
    }
    const res = await cachedRequest("/api/admin/users", { ttlMs: 30000 });
    if (seq !== state.tabSeq) return;
    const users = res.users || [];
    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <h2>创建新用户账号</h2>
        <p class="muted-text" style="margin-bottom:14px;">管理员账号在部署时通过环境变量 <code>ADMIN_USERNAME</code> / <code>ADMIN_PASSWORD</code> 初始化，其他成员在此统一分配。</p>
        <form id="create-user-form" class="form-grid-2">
          <div class="field-group">
            <label>用户名<span class="req-star">*</span></label>
            <input id="nu-username" class="glass-input" required />
          </div>
          <div class="field-group">
            <label>显示名称</label>
            <input id="nu-display" class="glass-input" placeholder="例如：设计师小王" />
          </div>
          <div class="field-group">
            <label>初始密码 (至少 6 位)<span class="req-star">*</span></label>
            <input id="nu-password" type="password" class="glass-input" minlength="6" required />
          </div>
          <div class="field-group">
            <label>角色权限</label>
            <select id="nu-role" class="glass-select">
              <option value="user">普通创作者 (User)</option>
              <option value="admin">管理员 (Admin)</option>
            </select>
          </div>
          <div><button type="submit" class="btn-primary">创建账号</button></div>
        </form>
      </div>

      <div class="glass-card" style="padding:20px;">
        <h2 style="margin-bottom:12px;">系统账号列表 (${users.length})</h2>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr><th>用户名</th><th>显示名</th><th>角色</th><th>状态</th><th>最近登录</th><th>操作</th></tr>
            </thead>
            <tbody id="users-tbody"></tbody>
          </table>
        </div>
      </div>
    `;
    upgradeSelects(root);

    document.getElementById("create-user-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await request("/api/admin/users", {
          method: "POST",
          body: JSON.stringify({
            username: document.getElementById("nu-username").value.trim(),
            display_name: document.getElementById("nu-display").value.trim(),
            password: document.getElementById("nu-password").value,
            role: document.getElementById("nu-role").value,
          }),
        });
        toast("用户创建成功");
        invalidateCache("/api/admin/users"); await renderUsersTab();
      } catch (err) {
        toast(err.message, true);
      }
    };

    const tbody = document.getElementById("users-tbody");
    users.forEach((u) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${esc(u.username)}</strong></td>
        <td>${esc(u.display_name)}</td>
        <td><span class="pill-badge">${u.role === "admin" ? "管理员" : "普通用户"}</span></td>
        <td>${u.is_active ? `<span class="pill-badge pill-success">正常</span>` : `<span class="pill-badge pill-danger">禁用</span>`}</td>
        <td class="mono-num">${esc(fmtTime(u.last_login_at))}</td>
        <td style="display:flex;gap:6px;">
          <button class="btn-ghost btn-xs reset-pwd-btn" type="button">重置密码</button>
          <button class="btn-ghost btn-xs toggle-user-btn" type="button">${u.is_active ? "禁用" : "启用"}</button>
          <button class="btn-ghost btn-xs btn-danger del-user-btn" type="button">删除</button>
        </td>
      `;
      tr.querySelector(".reset-pwd-btn").onclick = async () => {
        const pwd = prompt(`为用户「${u.username}」设置新密码（至少 6 位）：`);
        if (!pwd) return;
        try {
          await request(`/api/admin/users/${u.id}`, { method: "PUT", body: JSON.stringify({ password: pwd }) });
          toast("密码已重置");
        } catch (err) {
          toast(err.message, true);
        }
      };
      tr.querySelector(".toggle-user-btn").onclick = async () => {
        await request(`/api/admin/users/${u.id}`, { method: "PUT", body: JSON.stringify({ is_active: !u.is_active }) });
        invalidateCache("/api/admin/users"); await renderUsersTab();
      };
      tr.querySelector(".del-user-btn").onclick = async () => {
        if (!confirm(`确认删除账号「${u.username}」？`)) return;
        try {
          await request(`/api/admin/users/${u.id}`, { method: "DELETE" });
          invalidateCache("/api/admin/users"); await renderUsersTab();
        } catch (err) {
          toast(err.message, true);
        }
      };
      tbody.appendChild(tr);
    });
  }

  window.AIVeo3Admin = { init, open, switchTab, openProviderEditModal };
})();
