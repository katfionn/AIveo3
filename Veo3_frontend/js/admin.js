/* AIVeo3 Admin Console v2.3 — Observability Logs (Legacy v1 Compat), Provider Editor (FastGPT-grade depth), Live API Model Sync, Global Media Library, WebDAV & Users */

(function () {
  const { request, cachedRequest, getCached, invalidateCache, toast, mediaUrlWithAuth } = window.AIVeo3API;

  const state = {
    tab: "overview",
    providersSubTab: "models",
    catalog: null,
    accounts: [],
    activeTextModel: null,
    modelFilters: { accountId: "", cap: "", status: "", q: "" },
    modelEditDraft: null,
    currentLog: null,
    showRawJson: false,
    fetchedModels: [],
    selectedModelIds: new Set(),
    editDraft: null,
    editTab: "basic",
    editModelSearch: "",
    tabSeq: 0,
    tabAbort: null,
    logsPage: 1,
    mediaPage: 1,
  };

  const CAP_LABELS = {
    text2video: "文生视频",
    img2video: "图生视频",
    first_last_frame: "首尾帧生视频",
    ref2video: "参考生视频",
    video_edit: "视频编辑",
    video_extend: "视频续写",
    text2image: "文生图",
    ref2image: "参考生图",
    image_edit: "图片编辑",
    text_chat: "上下文文本模型",
  };
  const ALL_CAPS = Object.keys(CAP_LABELS);
  const MEDIA_TYPE_LABELS = {
    multimodal: "全模态",
    video: "视频",
    image: "图片",
    text: "文本",
    audio: "音频",
  };
  const META_SOURCE_LABELS = {
    official_api: "官方 API 元数据",
    "official_api+curated": "官方 API + 内置规格补全",
    curated: "内置官方规格库",
    inferred: "规则推断",
  };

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
    general: "通用设置",
  };


  /**
   * Reusable Obsidian Glass Pagination Bar (15 items/page)
   */
  function renderPagination(container, { page, totalPages, total, pageSize = 15, onPage }) {
    if (!container) return;
    const tp = Math.max(1, Number(totalPages) || 1);
    const cur = Math.min(tp, Math.max(1, Number(page) || 1));
    const startItem = total > 0 ? (cur - 1) * pageSize + 1 : 0;
    const endItem = Math.min(total, cur * pageSize);

    // Build compact page number list with ellipsis
    const pages = [];
    if (tp <= 7) {
      for (let i = 1; i <= tp; i++) pages.push(i);
    } else {
      pages.push(1);
      if (cur > 3) pages.push("...");
      for (let i = Math.max(2, cur - 1); i <= Math.min(tp - 1, cur + 1); i++) pages.push(i);
      if (cur < tp - 2) pages.push("...");
      pages.push(tp);
    }

    container.innerHTML = `
      <div class="og-pagination" role="navigation" aria-label="分页导航">
        <div class="og-page-meta muted-text mono-num">
          显示 ${startItem}–${endItem} / 共 ${total} 条 · 每页 ${pageSize} 条
        </div>
        <div class="og-page-controls">
          <button type="button" class="og-page-btn" data-page="${cur - 1}" ${cur <= 1 ? "disabled" : ""} aria-label="上一页">‹ 上一页</button>
          ${pages
            .map((p) =>
              p === "..."
                ? `<span class="og-page-ellipsis">…</span>`
                : `<button type="button" class="og-page-btn ${p === cur ? "active" : ""}" data-page="${p}">${p}</button>`
            )
            .join("")}
          <button type="button" class="og-page-btn" data-page="${cur + 1}" ${cur >= tp ? "disabled" : ""} aria-label="下一页">下一页 ›</button>
        </div>
      </div>
    `;
    container.querySelectorAll(".og-page-btn[data-page]").forEach((btn) => {
      btn.onclick = () => {
        if (btn.disabled) return;
        const next = Number(btn.dataset.page);
        if (next >= 1 && next <= tp && next !== cur) {
          onPage(next);
        }
      };
    });
  }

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

    // Single Model Parameter Edit Modal bindings
    const meModal = document.getElementById("model-edit-modal");
    const meClose = document.getElementById("me-close-btn");
    const meCancel = document.getElementById("me-cancel-btn");
    const meSave = document.getElementById("me-save-btn");
    if (meClose) meClose.onclick = closeModelEditModal;
    if (meCancel) meCancel.onclick = closeModelEditModal;
    if (meModal) {
      meModal.onclick = (e) => {
        if (e.target === meModal) closeModelEditModal();
      };
    }
    if (meSave) meSave.onclick = saveModelEditDraft;

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (meModal && !meModal.classList.contains("hidden")) {
          closeModelEditModal();
        } else if (peModal && !peModal.classList.contains("hidden")) {
          closeProviderEditModal();
        }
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
    if (state.tabAbort) {
      try { state.tabAbort.abort(); } catch (_e) {}
    }
    state.tabAbort = new AbortController();
    const signal = state.tabAbort.signal;
    state.tab = tab;
    const seq = ++state.tabSeq;
    const subTitle = document.getElementById("aosp-subbar-title");
    if (subTitle) subTitle.textContent = TAB_TITLES[tab] || "后台管理";
    document.querySelectorAll(".admin-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    try {
      if (tab === "overview") await renderOverviewTab(seq, signal);
      else if (tab === "providers") await renderProvidersTab(seq, signal);
      else if (tab === "media") await renderMediaLibraryTab(seq, signal);
      else if (tab === "webdav") await renderWebdavTab(seq, signal);
      else if (tab === "users") await renderUsersTab(seq, signal);
      else if (tab === "general") await renderGeneralSettingsTab(seq, signal);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (seq !== state.tabSeq) return;
      toast(err && err.message ? err.message : "加载后台视图失败", true);
    }
  }

  /* ================================================================
     1. Overview & Human-Readable LLM Observability Logs (v1 + v2.3)
     ================================================================ */
  async function renderOverviewTab(seq = state.tabSeq, signal = null) {
    const root = document.getElementById("admin-content");
    state.logsPage = 1;
    const firstLogsUrl = "/api/admin/logs?page=1&limit=15";
    if (!getCached("/api/admin/metrics", 25000) || !getCached(firstLogsUrl, 25000)) {
      renderAdminSkeleton("overview");
    }
    const [metrics, logsRes] = await Promise.all([
      cachedRequest("/api/admin/metrics", { ttlMs: 25000, signal }),
      cachedRequest(firstLogsUrl, { ttlMs: 25000, signal }),
    ]);
    if (seq !== state.tabSeq || (signal && signal.aborted)) return;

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
        <div id="logs-pagination"></div>
      </div>
    `;
    upgradeSelects(root);

    const fillRows = (resData) => {
      const items = resData.items || [];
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

    const loadLogsPage = async (page = 1) => {
      state.logsPage = page;
      const q = new URLSearchParams({ page: String(page), limit: "15" });
      const ip = (document.getElementById("log-filter-ip")?.value || "").trim();
      const s = (document.getElementById("log-filter-search")?.value || "").trim();
      const st = document.getElementById("log-filter-status")?.value || "";
      if (ip) q.set("client_ip", ip);
      if (s) q.set("search", s);
      if (st) q.set("status", st);
      const res = await request(`/api/admin/logs?${q.toString()}`);
      if (seq !== state.tabSeq) return;
      fillRows(res);
      renderPagination(document.getElementById("logs-pagination"), {
        page: res.page || page,
        totalPages: res.total_pages || Math.max(1, Math.ceil((res.total || 0) / 15)),
        total: res.total || 0,
        pageSize: 15,
        onPage: (p) => loadLogsPage(p),
      });
    };

    fillRows(logsRes);
    renderPagination(document.getElementById("logs-pagination"), {
      page: logsRes.page || 1,
      totalPages: logsRes.total_pages || Math.max(1, Math.ceil((logsRes.total || 0) / 15)),
      total: logsRes.total || 0,
      pageSize: 15,
      onPage: (p) => loadLogsPage(p),
    });

    document.getElementById("log-filter-btn").onclick = () => loadLogsPage(1);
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

  async function renderProvidersTab(seq = state.tabSeq, signal = null) {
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
    state.activeTextModel = accRes.active_text_model || null;

    const totalModelsCount = state.accounts.reduce(
      (sum, acc) => sum + ((acc.models_catalog && acc.models_catalog.length) || (acc.enabled_models && acc.enabled_models.length) || 0),
      0
    );

    root.innerHTML = `
      <div class="glass-card" style="padding:14px 20px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div class="pe-tabs" id="providers-subtabs" role="tablist" style="border-bottom:none;padding:0;margin:0;">
            <button type="button" class="pe-tab-btn ${state.providersSubTab === "models" ? "active" : ""}" data-prov-tab="models">
              模型管理 <span class="mono-num" style="opacity:0.75;margin-left:4px;">(${totalModelsCount})</span>
            </button>
            <button type="button" class="pe-tab-btn ${state.providersSubTab === "channels" ? "active" : ""}" data-prov-tab="channels">
              模型渠道管理 <span class="mono-num" style="opacity:0.75;margin-left:4px;">(${state.accounts.length})</span>
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${
              state.activeTextModel
                ? `<span class="pill-badge pill-success" title="文本对话与上下文路由由最高优先级渠道的文本模型自动承担（前端不可手动切换）">
                     优先文本模型 · ${esc(state.activeTextModel.model_id)} (${esc(state.activeTextModel.account_name)} · P${state.activeTextModel.priority ?? 100})
                   </span>`
                : `<span class="pill-badge pill-warn" title="启用任一具备「文本对话」能力的模型后，系统将按渠道优先级自动路由">尚未启用优先文本模型</span>`
            }
          </div>
        </div>
      </div>
      <div id="providers-subtab-body"></div>
    `;

    root.querySelectorAll("[data-prov-tab]").forEach((btn) => {
      btn.onclick = () => {
        state.providersSubTab = btn.dataset.provTab;
        renderProvidersTab(state.tabSeq);
      };
    });

    if (state.providersSubTab === "channels") {
      renderChannelsSubTab();
    } else {
      renderModelsSubTab();
    }
  }

  function renderModelsSubTab() {
    const body = document.getElementById("providers-subtab-body");
    if (!body) return;

    // Flatten models across all channels sorted by channel priority ASC
    const sortedAccounts = [...state.accounts].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
    const flatModels = [];
    sortedAccounts.forEach((acc) => {
      const enabledSet = new Set(acc.enabled_models || []);
      if (!enabledSet.size) return;
      const seen = new Set();
      (acc.models_catalog || []).forEach((m) => {
        if (!m || !m.id || seen.has(m.id)) return;
        if (!enabledSet.has(m.id)) return; // 仅显示在模型渠道中已启用的模型
        seen.add(m.id);
        flatModels.push({
          account: acc,
          model: m,
          enabled: true,
        });
      });
      (acc.enabled_models || []).forEach((mid) => {
        if (!mid || seen.has(mid)) return;
        seen.add(mid);
        flatModels.push({
          account: acc,
          model: { id: mid, name: mid, media_type: "", capabilities: [], aspect_ratios: [], durations: [], estimated_cost_usd: 0, is_custom: true },
          enabled: true,
        });
      });
    });

    body.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <div class="panel-header" style="margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div>
            <h2>模型管理 (${flatModels.length})</h2>
            <p class="muted-text">仅显示各模型渠道中已启用的模型；自定义模型支持完整参数编辑，官方同步模型能力标签与核心参数只读。</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select id="mm-filter-account" class="glass-select" style="width:150px;">
              <option value="">全部渠道</option>
              ${sortedAccounts.map((a) => `<option value="${esc(a.id)}" ${state.modelFilters.accountId === a.id ? "selected" : ""}>${esc(a.name)} (P${a.priority ?? 100})</option>`).join("")}
            </select>
            <select id="mm-filter-cap" class="glass-select" style="width:128px;">
              <option value="">全部能力</option>
              ${ALL_CAPS.map((c) => `<option value="${c}" ${state.modelFilters.cap === c ? "selected" : ""}>${esc(CAP_LABELS[c])}</option>`).join("")}
            </select>

            <input id="mm-filter-q" class="glass-input" style="width:200px;" value="${esc(state.modelFilters.q)}" placeholder="搜索模型 ID / 别名..." />
          </div>
        </div>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr>
                <th>模型 ID / 别名</th>
                <th>所属渠道</th>
                <th>支持能力</th>
                <th>参数与成本</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="models-mgmt-tbody"></tbody>
          </table>
        </div>
      </div>
    `;

    const renderRows = () => {
      const tbody = document.getElementById("models-mgmt-tbody");
      if (!tbody) return;
      const { accountId, cap, status, q } = state.modelFilters;
      const kw = (q || "").trim().toLowerCase();

      const filtered = flatModels.filter((row) => {
        if (accountId && row.account.id !== accountId) return false;
        if (cap && !(row.model.capabilities || []).includes(cap)) return false;
        if (status === "enabled" && !row.enabled) return false;
        if (status === "disabled" && row.enabled) return false;
        if (kw) {
          const hay = `${row.model.id} ${row.model.name || ""} ${row.account.name || ""}`.toLowerCase();
          if (!hay.includes(kw)) return false;
        }
        return true;
      });

      if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="muted-text" style="text-align:center;padding:24px;">${
          flatModels.length
            ? "没有匹配当前筛选条件的模型"
            : "尚未配置任何模型渠道，请切换到「模型渠道管理」新增渠道并拉取模型。"
        }</td></tr>`;
        return;
      }

      tbody.innerHTML = "";
      filtered.forEach((row) => {
        const { account, model, enabled } = row;
        const isDefaultText =
          state.activeTextModel &&
          state.activeTextModel.account_id === account.id &&
          state.activeTextModel.model_id === model.id;
        const mTypeLabel = MEDIA_TYPE_LABELS[model.media_type] || "通用";
        const capsHtml = (model.capabilities || []).length
          ? (model.capabilities || []).map((c) => `<span class="pill-badge" style="font-size:11px;margin:1px 2px;">${esc(CAP_LABELS[c] || c)}</span>`).join("")
          : `<span class="muted-text" style="font-size:11px;">未分配能力</span>`;
        const specs = [];
        if (Array.isArray(model.aspect_ratios) && model.aspect_ratios.length) {
          specs.push(`画幅 ${model.aspect_ratios.slice(0, 3).join("/")}${model.aspect_ratios.length > 3 ? "…" : ""}`);
        }
        if (Array.isArray(model.durations) && model.durations.length) {
          specs.push(`时长 ${model.durations.join("/")}s`);
        }
        if (model.supports_canvas_edit || model.supports_mask_edit) {
          specs.push("画布编辑");
        }
        if (Number(model.estimated_cost_usd || 0) > 0) {
          specs.push(`$${Number(model.estimated_cost_usd).toFixed(3)}/次`);
        }

        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong class="mono-num" style="font-size:12.5px;">${esc(model.id)}</strong>
              <span class="pill-badge" style="font-size:10px;">${esc(mTypeLabel)}</span>
              ${isDefaultText ? `<span class="pill-badge pill-success" style="font-size:10px;">当前优先上下文模型</span>` : ""}
              ${model.is_custom ? `<span class="pill-badge pill-warn" style="font-size:10px;">自定义模型</span>` : `<span class="pill-badge" style="font-size:10px;opacity:.85;">官方同步</span>`}
            </div>
            ${model.name && model.name !== model.id ? `<div class="muted-text" style="font-size:11.5px;margin-top:2px;">${esc(model.name)}</div>` : ""}
          </td>
          <td>
            <div><strong>${esc(account.name)}</strong></div>
            <div class="muted-text mono-num" style="font-size:11px;">P${account.priority ?? 100} · ${account.is_enabled ? "渠道开启" : "渠道停用"}</div>
          </td>
          <td style="max-width:260px;">${capsHtml}</td>
          <td class="muted-text mono-num" style="font-size:11.5px;">${specs.length ? esc(specs.join(" · ")) : "-"}</td>
          <td>
            ${enabled ? `<span class="pill-badge pill-success">已启用</span>` : `<span class="pill-badge pill-warn">已停用</span>`}
          </td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn-ghost btn-xs mm-toggle-btn">${enabled ? "禁用" : "启用"}</button>
            <button type="button" class="btn-primary btn-xs mm-edit-btn">${model.is_custom ? "编辑参数" : "查看 / 备注"}</button>
          </td>
        `;

        tr.querySelector(".mm-toggle-btn").onclick = async (ev) => {
          const b = ev.currentTarget;
          b.disabled = true;
          try {
            await request(`/api/admin/accounts/${account.id}/models/${encodeURIComponent(model.id)}`, {
              method: "PUT",
              body: JSON.stringify({ enabled: !enabled }),
            });
            toast(`模型「${model.id}」已${enabled ? "禁用" : "启用"}`);
            invalidateCache("/api/admin/accounts");
            invalidateCache("/api/models");
            await renderProvidersTab(state.tabSeq);
          } catch (err) {
            toast(err.message || "更新模型状态失败", true);
            b.disabled = false;
          }
        };

        tr.querySelector(".mm-edit-btn").onclick = () => {
          openModelEditModal(account, model, enabled);
        };

        tbody.appendChild(tr);
      });
    };

    document.getElementById("mm-filter-account").onchange = (e) => {
      state.modelFilters.accountId = e.target.value;
      renderRows();
    };
    document.getElementById("mm-filter-cap").onchange = (e) => {
      state.modelFilters.cap = e.target.value;
      renderRows();
    };

    document.getElementById("mm-filter-q").oninput = (e) => {
      state.modelFilters.q = e.target.value;
      renderRows();
    };

    upgradeSelects(body);
    renderRows();
  }

  function renderChannelsSubTab() {
    const body = document.getElementById("providers-subtab-body");
    if (!body) return;

    body.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <div class="panel-header" style="margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div>
            <h2>模型渠道管理 (${state.accounts.length})</h2>
            <p class="muted-text">管理服务商 API 凭证、路由优先级（数值越小越优先）与实时模型同步；点击右上角新增或点击行内「编辑」在大弹窗中配置。</p>
          </div>
          <button type="button" id="add-channel-modal-btn" class="btn-primary btn-sm">+ 新增渠道</button>
        </div>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr><th>渠道名称</th><th>服务商 / 变体</th><th>已启用模型数</th><th>优先级 / 状态</th><th>操作</th></tr>
            </thead>
            <tbody id="accounts-tbody"></tbody>
          </table>
        </div>
      </div>
    `;

    const addBtn = document.getElementById("add-channel-modal-btn");
    if (addBtn) {
      addBtn.onclick = () => openProviderCreateModal();
    }

    const tbody = document.getElementById("accounts-tbody");
    if (!state.accounts.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted-text" style="text-align:center;padding:24px;">尚未配置任何模型渠道，点击右上角「+ 新增渠道」即可开始配置。</td></tr>`;
    } else {
      tbody.innerHTML = "";
      const sorted = [...state.accounts].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
      sorted.forEach((acc) => {
        const isDef = acc.extra_config && acc.extra_config.is_default;
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>
            <strong>${esc(acc.name)}</strong>
            ${isDef ? `<span class="pill-badge" style="margin-left:6px;">默认</span>` : ""}
          </td>
          <td>${esc(acc.provider)} · <code>${esc(acc.variant_id)}</code></td>
          <td class="mono-num">${(acc.enabled_models || []).length} / ${(acc.models_catalog || []).length || (acc.enabled_models || []).length} 个模型</td>
          <td>
            <span class="pill-badge mono-num" title="路由优先级（数值越小越优先）">P${acc.priority ?? 100}</span>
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
              invalidateCache("/api/admin/accounts");
              invalidateCache("/api/models");
              await renderProvidersTab(state.tabSeq);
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
          invalidateCache("/api/admin/accounts");
          invalidateCache("/api/models");
          await renderProvidersTab(state.tabSeq);
        };
        tr.querySelector(".del-btn").onclick = async () => {
          if (!confirm(`确认删除服务商渠道「${acc.name}」？`)) return;
          await request(`/api/admin/accounts/${acc.id}`, { method: "DELETE" });
          invalidateCache("/api/admin/accounts");
          invalidateCache("/api/models");
          await renderProvidersTab(state.tabSeq);
        };
        tbody.appendChild(tr);
      });
    }
  }

  /* ================================================================
     2a. Single Model Parameter Edit Modal
     ================================================================ */
  function closeModelEditModal() {
    document.getElementById("model-edit-modal")?.classList.add("hidden");
    state.modelEditDraft = null;
  }

  function openModelEditModal(account, model, enabled) {
    const isCustom = Boolean(model.is_custom);
    state.modelEditDraft = {
      accountId: account.id,
      accountName: account.name,
      modelId: model.id,
      is_custom: isCustom,
      name: model.name || model.id,
      media_type: model.media_type || "video",
      capabilities: Array.isArray(model.capabilities) ? [...model.capabilities] : [],
      aspect_ratios_text: Array.isArray(model.aspect_ratios) ? model.aspect_ratios.join(", ") : "",
      durations_text: Array.isArray(model.durations) ? model.durations.join(", ") : "",
      estimated_cost_usd: Number(model.estimated_cost_usd || 0),
      supports_canvas_edit: Boolean(model.supports_canvas_edit || model.supports_mask_edit),
      supports_negative_prompt: model.supports_negative_prompt !== false,
      official_meta: model.official_meta || {},
      input_modalities: Array.isArray(model.input_modalities) ? [...model.input_modalities] : [],
      output_modalities: Array.isArray(model.output_modalities) ? [...model.output_modalities] : [],
      metadata_source: model.metadata_source || "",
      enabled: Boolean(enabled),
    };

    const d = state.modelEditDraft;
    const roAttr = isCustom ? "" : "disabled";
    document.getElementById("me-modal-title").textContent = isCustom
      ? `编辑自定义模型参数 · ${d.modelId}`
      : `模型详情与备注 · ${d.modelId}`;
    document.getElementById("me-modal-sub").textContent = isCustom
      ? `所属渠道：${d.accountName} · 自定义模型，可自由编辑所有能力与参数`
      : `所属渠道：${d.accountName} · 官方同步模型，能力与核心参数由官方接口同步（只读），仅可修改别名、成本与启停`;

    const body = document.getElementById("me-modal-body");
    body.innerHTML = `
      <div class="form-stack">
        ${!isCustom ? (() => {
          const om = d.official_meta || {};
          const srcLabel = META_SOURCE_LABELS[d.metadata_source] || "官方同步";
          const inMods = d.input_modalities.length ? d.input_modalities.join(", ") : (Array.isArray(om.input_modalities) && om.input_modalities.length ? om.input_modalities.join(", ") : "");
          const outMods = d.output_modalities.length ? d.output_modalities.join(", ") : (Array.isArray(om.output_modalities) && om.output_modalities.length ? om.output_modalities.join(", ") : "");
          const methods = Array.isArray(om.supported_methods) && om.supported_methods.length ? om.supported_methods.join(", ") : "";
          const metaBits = [
            `来源：${esc(srcLabel)}`,
            inMods ? `输入模态：${esc(inMods)}` : "",
            outMods ? `输出模态：${esc(outMods)}` : "",
            methods ? `官方接口方法：${esc(methods)}` : "",
          ].filter(Boolean).join(" · ");
          return `<div class="policy-banner"><strong>官方同步模型保护：</strong>该模型来自官方渠道同步，其能力标签、媒体类型、画幅与时长参数为只读状态，防止误改导致接口不兼容。<div style="margin-top:6px;font-size:12px;opacity:.9;">${metaBits}</div></div>`;
        })() : ""}
        <div class="form-grid-2">
          <div class="field-group">
            <label>显示别名</label>
            <input id="me-name" class="glass-input" value="${esc(d.name)}" />
          </div>
          <div class="field-group">
            <label>媒体类型${!isCustom ? "（官方只读）" : ""}</label>
            <select id="me-media-type" class="glass-select" ${roAttr}>
              <option value="multimodal" ${d.media_type === "multimodal" ? "selected" : ""}>全模态 (multimodal)</option>
              <option value="video" ${d.media_type === "video" ? "selected" : ""}>视频 (video)</option>
              <option value="image" ${d.media_type === "image" ? "selected" : ""}>图片 (image)</option>
              <option value="text" ${d.media_type === "text" ? "selected" : ""}>文本 (text)</option>
              <option value="audio" ${d.media_type === "audio" ? "selected" : ""}>音频 (audio)</option>
            </select>
          </div>
        </div>

        <div class="field-group">
          <label>支持能力${isCustom ? "（点击切换）" : "（官方同步只读）"}</label>
          <div class="pe-cap-chips" id="me-cap-chips">
            ${isCustom
              ? ALL_CAPS.map((cap) => {
                  const active = d.capabilities.includes(cap);
                  return `<button type="button" class="pe-cap-chip ${active ? "active" : ""}" data-me-cap="${cap}">${esc(CAP_LABELS[cap])}</button>`;
                }).join("")
              : (d.capabilities.length
                  ? d.capabilities.map((cap) => `<span class="pe-cap-badge-readonly">${esc(CAP_LABELS[cap] || cap)}</span>`).join("")
                  : `<span class="muted-text" style="font-size:12px;">暂无官方能力标签</span>`)
            }
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field-group">
            <label>支持画幅比例（逗号分隔）${!isCustom ? "（只读）" : ""}</label>
            <input id="me-ratios" class="glass-input mono-num" value="${esc(d.aspect_ratios_text)}" placeholder="例如：16:9, 9:16, 1:1" ${roAttr} />
          </div>
          <div class="field-group">
            <label>支持视频时长（秒，逗号分隔）${!isCustom ? "（只读）" : ""}</label>
            <input id="me-durations" class="glass-input mono-num" value="${esc(d.durations_text)}" placeholder="例如：5, 8, 10" ${roAttr} />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field-group">
            <label>预估单次成本 (USD)</label>
            <input id="me-cost" type="number" step="0.001" min="0" class="glass-input mono-num" value="${d.estimated_cost_usd}" />
          </div>
          <div class="field-group" style="justify-content:center;gap:8px;padding-top:14px;">
            <label class="checkbox-inline">
              <input type="checkbox" id="me-enabled" ${d.enabled ? "checked" : ""} />
              <span>启用该模型</span>
            </label>
            <label class="checkbox-inline">
              <input type="checkbox" id="me-canvas-edit" ${d.supports_canvas_edit ? "checked" : ""} ${roAttr} />
              <span>支持画布编辑</span>
            </label>
            <label class="checkbox-inline">
              <input type="checkbox" id="me-neg-prompt" ${d.supports_negative_prompt ? "checked" : ""} ${roAttr} />
              <span>支持负向提示词</span>
            </label>
          </div>
        </div>
      </div>
    `;

    if (isCustom) {
      body.querySelectorAll("[data-me-cap]").forEach((chip) => {
        chip.onclick = () => {
          const cap = chip.dataset.meCap;
          const idx = d.capabilities.indexOf(cap);
          if (idx >= 0) d.capabilities.splice(idx, 1);
          else d.capabilities.push(cap);
          chip.classList.toggle("active", idx < 0);
        };
      });
    }

    upgradeSelects(body);
    document.getElementById("model-edit-modal").classList.remove("hidden");
  }

  async function saveModelEditDraft() {
    const d = state.modelEditDraft;
    if (!d) return;
    const ratios = (document.getElementById("me-ratios")?.value || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const durations = (document.getElementById("me-durations")?.value || "")
      .split(",")
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);

    const payload = d.is_custom
      ? {
          name: (document.getElementById("me-name")?.value || d.modelId).trim() || d.modelId,
          media_type: document.getElementById("me-media-type")?.value || d.media_type,
          capabilities: [...d.capabilities],
          aspect_ratios: ratios,
          durations: durations,
          estimated_cost_usd: parseFloat(document.getElementById("me-cost")?.value || "0") || 0,
          supports_canvas_edit: !!document.getElementById("me-canvas-edit")?.checked,
          supports_negative_prompt: !!document.getElementById("me-neg-prompt")?.checked,
          enabled: !!document.getElementById("me-enabled")?.checked,
        }
      : {
          name: (document.getElementById("me-name")?.value || d.modelId).trim() || d.modelId,
          estimated_cost_usd: parseFloat(document.getElementById("me-cost")?.value || "0") || 0,
          enabled: !!document.getElementById("me-enabled")?.checked,
        };

    const btn = document.getElementById("me-save-btn");
    btn.disabled = true;
    btn.textContent = "保存中...";
    try {
      await request(`/api/admin/accounts/${d.accountId}/models/${encodeURIComponent(d.modelId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      toast(`模型「${d.modelId}」参数已保存`);
      closeModelEditModal();
      invalidateCache("/api/admin/accounts");
      invalidateCache("/api/models");
      await renderProvidersTab(state.tabSeq);
    } catch (err) {
      toast(err.message || "保存模型参数失败", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "保存参数";
    }
  }

  function openProviderCreateModal() {
    const allVariants = getAllVariants();
    const firstVar = allVariants[0] || { id: "", name: "", vendor: "" };
    state.editDraft = {
      isNew: true,
      id: "",
      name: "",
      variant_id: firstVar.id,
      priority: 100,
      is_enabled: true,
      masked_credentials: {},
      credentials_edits: {},
      extra_config: {
        base_url_override: "",
        timeout_sec: 120,
        max_concurrency: 5,
        proxy_url: "",
        custom_headers_text: "",
        notes: "",
        is_default: false,
      },
      models: [],
    };
    state.editTab = "basic";
    state.editModelSearch = "";

    document.getElementById("pe-modal-title").textContent = "新增模型渠道";
    document.getElementById("pe-modal-sub").textContent = "配置服务商凭证、高级连接参数，并在「模型列表与能力配置」实时拉取与勾选模型";
    const statusEl = document.getElementById("pe-test-status");
    if (statusEl) statusEl.textContent = "";
    const saveBtn = document.getElementById("pe-save-btn");
    if (saveBtn) saveBtn.textContent = "保存并创建渠道";

    renderProviderEditModalBody();
    document.getElementById("provider-edit-modal").classList.remove("hidden");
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
            capabilities: Array.isArray(m.capabilities) ? [...m.capabilities] : [],
            supports_canvas_edit: typeof m.supports_canvas_edit === "boolean" ? m.supports_canvas_edit : !!m.supports_mask_edit,
            custom_override: !!m.custom_override,
            is_custom: !!m.is_custom,
            official_meta: m.official_meta || undefined,
            input_modalities: Array.isArray(m.input_modalities) ? [...m.input_modalities] : undefined,
            output_modalities: Array.isArray(m.output_modalities) ? [...m.output_modalities] : undefined,
            metadata_source: m.metadata_source || undefined,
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
            protocol: "",
            detected_mask_edit: false,
            supports_mask_edit: false,
            capabilities: ["text2image", "image_edit"],
            media_type: "image",
            is_custom: true,
            supports_canvas_edit: true,
            supports_mask_edit: true,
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
        isNew: false,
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
      const saveBtn = document.getElementById("pe-save-btn");
      if (saveBtn) saveBtn.textContent = "保存修改";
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

      const providersList = (state.catalog && state.catalog.providers) || [];
      const activeProvider =
        providersList.find((p) => (p.variants || []).some((v) => v.id === d.variant_id)) ||
        providersList[0] ||
        null;
      const providerVariants = activeProvider ? activeProvider.variants || [] : allVariants;
      const billingBadgeMeta = (v) => {
        const bm = v.billing_mode || "pay_as_you_go";
        const label =
          v.billing_label ||
          (bm === "subscription"
            ? "订阅计划"
            : bm === "maas_dedicated"
              ? "专属实例"
              : bm === "relay"
                ? "兼容中转"
                : "按量付费");
        return { cls: `pe-bill-badge pe-bill-${bm}`, label };
      };

      body.innerHTML = `
        <div class="form-stack">
          <div class="form-grid-2">
            <div class="field-group">
              <label>账号备注名称<span class="req-star">*</span></label>
              <input id="pe-name" class="glass-input" value="${esc(d.name)}" placeholder="例如：阿里云北京 MaaS / Gemini 主力" required />
            </div>
            <div class="field-group">
              <label>所属服务商<span class="req-star">*</span></label>
              <select id="pe-provider" class="glass-select">
                ${providersList
                  .map(
                    (p) =>
                      `<option value="${esc(p.id)}" ${activeProvider && p.id === activeProvider.id ? "selected" : ""}>${esc(p.name)} (${(p.variants || []).length} 种接口)</option>`
                  )
                  .join("")}
              </select>
              <input type="hidden" id="pe-variant" value="${esc(d.variant_id)}" />
            </div>
          </div>

          <div class="field-group">
            <label>接口变体与计费方式<span class="req-star">*</span></label>
            <div class="pe-variant-grid" id="pe-variant-grid">
              ${providerVariants
                .map((v) => {
                  const active = v.id === d.variant_id;
                  const b = billingBadgeMeta(v);
                  const shortUrl = (v.base_url || "").replace(/^https?:\/\//, "");
                  return `
                    <button type="button" class="pe-variant-card ${active ? "active" : ""}" data-variant-id="${esc(v.id)}">
                      <div class="pe-variant-card-top">
                        <span class="pe-variant-card-name">${esc(v.name)}</span>
                        <span class="${b.cls}">${esc(b.label)}</span>
                      </div>
                      <div class="pe-variant-card-url mono-num">${esc(shortUrl || "自定义 Base URL")}</div>
                    </button>
                  `;
                })
                .join("")}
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

      const provSelect = document.getElementById("pe-provider");
      if (provSelect) {
        provSelect.onchange = () => {
          syncEditDraftFromDom();
          const chosen = providersList.find((p) => p.id === provSelect.value);
          if (chosen && chosen.variants && chosen.variants.length) {
            d.variant_id = chosen.variants[0].id;
            renderProviderEditModalBody();
          }
        };
      }
      body.querySelectorAll(".pe-variant-card[data-variant-id]").forEach((card) => {
        card.onclick = () => {
          const nextVid = card.dataset.variantId;
          if (!nextVid || nextVid === d.variant_id) return;
          syncEditDraftFromDom();
          d.variant_id = nextVid;
          renderProviderEditModalBody();
        };
      });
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
          const isCustom = Boolean(m.is_custom);
          const hasImgEdit = (m.capabilities || []).includes("image_edit");
          const mTypeLabel = MEDIA_TYPE_LABELS[m.media_type] || "通用";
          const ratioMeta = Array.isArray(m.aspect_ratios) && m.aspect_ratios.length ? `画幅 ${m.aspect_ratios.slice(0, 4).join("/")}` : "";
          const durMeta = Array.isArray(m.durations) && m.durations.length ? `时长 ${m.durations.join("/")}s` : "";
          const paramHint = [ratioMeta, durMeta].filter(Boolean).join(" · ");
          const card = document.createElement("div");
          card.className = `pe-model-card ${m.enabled ? "enabled" : ""}`;
          card.dataset.modelId = modelId;
          card.innerHTML = `
            <div class="pe-model-top">
              <label class="checkbox-inline" style="flex:1;min-width:0;">
                <input type="checkbox" class="pe-m-enable" ${m.enabled ? "checked" : ""} />
                <strong class="mono-num" style="font-size:13px;overflow:hidden;text-overflow:ellipsis;">${esc(modelId)}</strong>
                <span class="pill-badge">${esc(mTypeLabel)}</span>
                ${isCustom ? `<span class="pill-badge pill-warn">自定义（可编辑参数）</span>` : `<span class="pill-badge" style="opacity:.85;">官方同步（参数只读）</span>`}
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
            ${isCustom ? `
            <div class="pe-custom-params-row">
              <div class="field-group">
                <label style="font-size:11px;">媒体类型</label>
                <select class="glass-select pe-m-mediatype">
                  <option value="image" ${m.media_type === "image" ? "selected" : ""}>图片 (image)</option>
                  <option value="video" ${m.media_type === "video" ? "selected" : ""}>视频 (video)</option>
                  <option value="text" ${m.media_type === "text" ? "selected" : ""}>文本 (text)</option>
                </select>
              </div>
              <div class="field-group">
                <label style="font-size:11px;">支持画幅（逗号分隔）</label>
                <input type="text" class="glass-input mono-num pe-m-ratios" value="${esc(Array.isArray(m.aspect_ratios) ? m.aspect_ratios.join(", ") : "")}" placeholder="16:9, 9:16, 1:1" />
              </div>
              <div class="field-group">
                <label style="font-size:11px;">支持时长秒数（逗号分隔）</label>
                <input type="text" class="glass-input mono-num pe-m-durations" value="${esc(Array.isArray(m.durations) ? m.durations.join(", ") : "")}" placeholder="5, 10" />
              </div>
            </div>
            ` : ""}
            <div class="pe-cap-chips">
              ${isCustom
                ? ALL_CAPS.map((cap) => {
                    const active = (m.capabilities || []).includes(cap);
                    return `<button type="button" class="pe-cap-chip ${active ? "active" : ""}" data-cap="${cap}">${esc(CAP_LABELS[cap])}</button>`;
                  }).join("")
                : ((m.capabilities || []).length
                    ? (m.capabilities || []).map((cap) => `<span class="pe-cap-badge-readonly">${esc(CAP_LABELS[cap] || cap)}</span>`).join("")
                    : `<span class="muted-text" style="font-size:11px;">未分配能力</span>`)
              }
              ${!isCustom ? `<span class="pe-readonly-note mono-num">${esc(paramHint || "官方同步参数只读")}</span>` : ""}
            </div>
            <div class="pe-mask-row ${hasImgEdit ? "" : "muted-mask-row"}">
              <label class="checkbox-inline pe-mask-toggle-label">
                <input type="checkbox" class="pe-m-mask-toggle" ${m.supports_canvas_edit || m.supports_mask_edit ? "checked" : ""} ${isCustom && hasImgEdit ? "" : "disabled"} />
                <span>允许画布编辑${!isCustom ? "（由官方能力决定）" : ""}</span>
              </label>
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
          if (isCustom) {
            const mtSel = card.querySelector(".pe-m-mediatype");
            if (mtSel) {
              mtSel.onchange = () => {
                const target = d.models.find((item) => item.id === modelId);
                if (target) target.media_type = mtSel.value;
              };
            }
            const ratioInp = card.querySelector(".pe-m-ratios");
            if (ratioInp) {
              ratioInp.oninput = () => {
                const target = d.models.find((item) => item.id === modelId);
                if (target) {
                  target.aspect_ratios = ratioInp.value.split(",").map((s) => s.trim()).filter(Boolean);
                }
              };
            }
            const durInp = card.querySelector(".pe-m-durations");
            if (durInp) {
              durInp.oninput = () => {
                const target = d.models.find((item) => item.id === modelId);
                if (target) {
                  target.durations = durInp.value.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0);
                }
              };
            }
            if (maskCb) {
              maskCb.onchange = () => {
                const target = d.models.find((item) => item.id === modelId);
                if (target) {
                  target.supports_canvas_edit = maskCb.checked;
                  target.supports_mask_edit = maskCb.checked;
                }
              };
            }
            card.querySelectorAll(".pe-cap-chip").forEach((chip) => {
              chip.onclick = () => {
                const target = d.models.find((item) => item.id === modelId);
                if (!target) return;
                const cap = chip.dataset.cap;
                const idx = target.capabilities.indexOf(cap);
                if (idx >= 0) target.capabilities.splice(idx, 1);
                else target.capabilities.push(cap);
                chip.classList.toggle("active", idx < 0);
                if (cap === "image_edit" && maskCb) {
                  const nowHas = target.capabilities.includes("image_edit");
                  maskCb.disabled = !nowHas;
                  if (!nowHas) {
                    target.supports_canvas_edit = false;
                    target.supports_mask_edit = false;
                    maskCb.checked = false;
                  }
                  const row = card.querySelector(".pe-mask-row");
                  if (row) row.classList.toggle("muted-mask-row", !nowHas);
                }
              };
            });
          }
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
            capabilities: ["text2image", "image_edit"],
            media_type: "image",
            is_custom: true,
            supports_canvas_edit: true,
            supports_mask_edit: true,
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
          let res;
          if (d.isNew) {
            const creds = { ...d.credentials_edits };
            if (d.extra_config && d.extra_config.base_url_override) {
              creds.custom_base_url = d.extra_config.base_url_override;
            }
            res = await request("/api/admin/providers/fetch-models", {
              method: "POST",
              body: JSON.stringify({ variant_id: d.variant_id, credentials: creds }),
            });
          } else {
            res = await request(`/api/admin/accounts/${d.id}/sync-models`, { method: "POST" });
          }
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
                  supports_canvas_edit: !!rm.supports_canvas_edit,
                  supports_mask_edit: typeof rm.supports_mask_edit === "boolean" ? rm.supports_mask_edit : !!rm.detected_mask_edit,
                  capabilities: Array.isArray(rm.capabilities) ? [...rm.capabilities] : [],
                  is_custom: Boolean(rm.is_custom),
                  official_meta: rm.official_meta || undefined,
                  input_modalities: Array.isArray(rm.input_modalities) ? [...rm.input_modalities] : undefined,
                  output_modalities: Array.isArray(rm.output_modalities) ? [...rm.output_modalities] : undefined,
                  metadata_source: rm.metadata_source || undefined,
                  estimated_cost_usd: rm.estimated_cost_usd ?? 0,
                  enabled: !!rm.recommended_media,
                });
              } else {
                const ex = byId.get(rm.id);
                if (!ex.is_custom) {
                  if (rm.media_type) ex.media_type = rm.media_type;
                  if (rm.protocol) ex.protocol = rm.protocol;
                  if (Array.isArray(rm.capabilities)) ex.capabilities = [...rm.capabilities];
                  if (Array.isArray(rm.aspect_ratios)) ex.aspect_ratios = [...rm.aspect_ratios];
                  if (Array.isArray(rm.durations)) ex.durations = [...rm.durations];
                  if (typeof rm.supports_canvas_edit === "boolean") ex.supports_canvas_edit = rm.supports_canvas_edit;
                  if (typeof rm.detected_mask_edit === "boolean") ex.detected_mask_edit = rm.detected_mask_edit;
                  if (rm.official_meta) ex.official_meta = rm.official_meta;
                  if (Array.isArray(rm.input_modalities)) ex.input_modalities = [...rm.input_modalities];
                  if (Array.isArray(rm.output_modalities)) ex.output_modalities = [...rm.output_modalities];
                  if (rm.metadata_source) ex.metadata_source = rm.metadata_source;
                }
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
      supports_canvas_edit: !!(m.supports_canvas_edit || m.supports_mask_edit),
      supports_mask_edit: !!(m.supports_canvas_edit || m.supports_mask_edit),
      detected_mask_edit: !!m.detected_mask_edit,
      is_custom: !!m.is_custom,
      custom_override: !!m.custom_override,
      official_meta: m.official_meta || undefined,
      input_modalities: Array.isArray(m.input_modalities) ? m.input_modalities : undefined,
      output_modalities: Array.isArray(m.output_modalities) ? m.output_modalities : undefined,
      metadata_source: m.metadata_source || undefined,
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
      const testUrl = state.editDraft.isNew
        ? "/api/admin/providers/test-connection"
        : `/api/admin/accounts/${state.editDraft.id}/test`;
      const res = await request(testUrl, {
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
    const isNew = !!state.editDraft.isNew;
    try {
      if (isNew) {
        await request("/api/admin/accounts", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast("新模型渠道已创建");
      } else {
        await request(`/api/admin/accounts/${state.editDraft.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast("服务商配置已更新");
      }
      closeProviderEditModal();
      invalidateCache("/api/admin/accounts");
      invalidateCache("/api/models");
      await renderProvidersTab(state.tabSeq);
    } catch (err) {
      toast(err.message || "保存失败", true);
    } finally {
      btn.disabled = false;
      btn.textContent = isNew ? "保存并创建渠道" : "保存修改";
    }
  }

  /* ================================================================
     3. Global Media Library (Storage & Creator Attribution)
     ================================================================ */
  async function renderMediaLibraryTab(seq = state.tabSeq, signal = null) {
    const root = document.getElementById("admin-content");
    state.mediaPage = 1;
    const firstUrl = "/api/admin/media?page=1&page_size=15";
    if (!getCached(firstUrl, 25000)) {
      renderAdminSkeleton("table");
    }
    const [mediaRes, usersRes] = await Promise.all([
      cachedRequest(firstUrl, { ttlMs: 25000, signal }),
      cachedRequest("/api/admin/users", { ttlMs: 45000, signal }),
    ]);
    if (seq !== state.tabSeq || (signal && signal.aborted)) return;
    const users = usersRes.users || [];

    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <div class="panel-header" style="margin-bottom:14px;">
          <div>
            <h2>全站媒体资源库</h2>
            <p class="muted-text">统一管理 AI 生成作品与用户上传附件（原文件无损保存，同步遵循本地 / WebDAV 存储策略）</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select id="ml-user" class="glass-select" style="width:126px;">
              <option value="">全部用户</option>
              ${users.map((u) => `<option value="${u.id}">${esc(u.username)}</option>`).join("")}
            </select>
            <select id="ml-source" class="glass-select" style="width:118px;">
              <option value="">全部来源</option>
              <option value="generated">AI 产出</option>
              <option value="attachment">用户附件</option>
            </select>
            <select id="ml-storage" class="glass-select" style="width:118px;">
              <option value="">全部存储</option>
              <option value="local">本地存储</option>
              <option value="webdav">WebDAV 云端</option>
            </select>
            <select id="ml-type" class="glass-select" style="width:110px;">
              <option value="">全部类型</option>
              <option value="video">视频</option>
              <option value="image">图片</option>
              <option value="attachment">附件</option>
            </select>
            <input id="ml-search" class="glass-input" style="width:150px;" placeholder="搜索文件名/用户" />
            <button id="ml-filter-btn" class="btn-primary btn-sm" type="button">筛选</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr><th>缩略图</th><th>文件名</th><th>类型 / 来源</th><th>存储位置</th><th>体积</th><th>所属用户</th><th>创建时间</th><th>操作</th></tr>
            </thead>
            <tbody id="ml-tbody"></tbody>
          </table>
        </div>
        <div id="ml-pagination"></div>
      </div>
    `;
    upgradeSelects(root);

    const loadMediaPage = async (page = 1) => {
      state.mediaPage = page;
      const q = new URLSearchParams({ page: String(page), page_size: "15" });
      const u = document.getElementById("ml-user")?.value || "";
      const srcType = document.getElementById("ml-source")?.value || "";
      const st = document.getElementById("ml-storage")?.value || "";
      const tp = document.getElementById("ml-type")?.value || "";
      const kw = (document.getElementById("ml-search")?.value || "").trim();
      if (u) q.set("user_id", u);
      if (srcType) q.set("asset_source", srcType);
      if (st) q.set("storage_type", st);
      if (tp) q.set("media_type", tp);
      if (kw) q.set("q", kw);
      const res = await request(`/api/admin/media?${q.toString()}`);
      if (seq !== state.tabSeq) return;
      fillMedia(res);
    };

    const fillMedia = (resData) => {
      const items = resData.items || [];
      const tbody = document.getElementById("ml-tbody");
      if (!tbody) return;
      if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="muted-text" style="text-align:center;padding:24px;">暂无匹配的媒体记录</td></tr>`;
      } else {
        tbody.innerHTML = "";
        items.forEach((m) => {
          const isAtt = m.asset_source === "attachment";
          const tr = document.createElement("tr");
          tr.innerHTML = `
            <td>${m.thumb_url ? `<img src="${mediaUrlWithAuth(m.thumb_url)}" style="width:48px;height:36px;object-fit:cover;border-radius:6px;" loading="lazy" />` : "-"}</td>
            <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(m.filename)}">${esc(m.filename)}</td>
            <td>
              <span class="pill-badge">${esc(MEDIA_TYPE_LABELS[m.media_type] || m.media_type)}</span>
              ${isAtt ? `<span class="pill-badge pill-warn">附件</span>` : `<span class="pill-badge pill-success">AI 产出</span>`}
            </td>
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
            invalidateCache("/api/admin/media");
            await loadMediaPage(state.mediaPage);
          };
          tbody.appendChild(tr);
        });
      }
      renderPagination(document.getElementById("ml-pagination"), {
        page: resData.page || state.mediaPage,
        totalPages: resData.total_pages || Math.max(1, Math.ceil((resData.total || 0) / 15)),
        total: resData.total || 0,
        pageSize: 15,
        onPage: (p) => loadMediaPage(p),
      });
    };

    fillMedia(mediaRes);
    document.getElementById("ml-filter-btn").onclick = () => loadMediaPage(1);
  }

  /* ================================================================
     4. WebDAV Storage Offload Config
     ================================================================ */
  async function renderWebdavTab(seq = state.tabSeq, signal = null) {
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
  async function renderUsersTab(seq = state.tabSeq, signal = null) {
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


  /* ================================================================
     6. General Settings & Performance Optimization (Video Decode Mode)
     ================================================================ */
  async function renderGeneralSettingsTab(seq = state.tabSeq, signal = null) {
    const root = document.getElementById("admin-content");
    if (!getCached("/api/admin/settings", 25000)) {
      renderAdminSkeleton("form");
    }
    const settings = await cachedRequest("/api/admin/settings", { ttlMs: 25000, signal });
    if (seq !== state.tabSeq || (signal && signal.aborted)) return;
    const g = settings.general || {};
    const decodeMode = g.video_decode_mode === "software" ? "software" : "hardware";

    root.innerHTML = `
      <div class="glass-card" style="padding:22px;max-width:780px;">
        <div class="panel-header" style="margin-bottom:18px;">
          <div>
            <h2>通用设置</h2>
            <p class="muted-text">配置站点基础信息、缩略图压缩与视频播放性能优化参数</p>
          </div>
        </div>
        <form id="general-settings-form" class="form-stack">
          <div class="settings-section-card">
            <h3 class="settings-section-title">性能优化设置</h3>
            <p class="muted-text" style="font-size:12.5px;margin-bottom:14px;">
              应用内视频预览采用 512 Kbps 分段流（fMP4 HLS）+ 客户端本地分段缓存，原视频文件保持无损。可按终端硬件环境选择视频解码方式：
            </p>
            <div class="field-group">
              <label>视频解码</label>
              <div class="decode-mode-grid" id="decode-mode-grid">
                <label class="decode-option-card ${decodeMode === "hardware" ? "active" : ""}">
                  <input type="radio" name="video_decode_mode" value="hardware" ${decodeMode === "hardware" ? "checked" : ""} />
                  <div>
                    <div class="decode-opt-title">硬件解码（推荐）</div>
                    <div class="decode-opt-desc">优先调用浏览器 MSE 与 GPU 硬件加速解码，低功耗、流畅度最高</div>
                  </div>
                </label>
                <label class="decode-option-card ${decodeMode === "software" ? "active" : ""}">
                  <input type="radio" name="video_decode_mode" value="software" ${decodeMode === "software" ? "checked" : ""} />
                  <div>
                    <div class="decode-opt-title">软件解码</div>
                    <div class="decode-opt-desc">启用 Web Worker 软解封装与 Canvas 2D 帧合成，兼容无硬解或虚拟化显卡环境</div>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <div class="settings-section-card">
            <h3 class="settings-section-title">站点与媒体基础配置</h3>
            <div class="form-grid-2">
              <div class="field-group">
                <label>站点名称</label>
                <input id="gen-site-name" class="glass-input" value="${esc(g.site_name || "AIVeo3 Studio")}" />
              </div>
              <div class="field-group">
                <label>任务轮询间隔 (秒)</label>
                <input id="gen-poll-sec" type="number" min="2" max="60" class="glass-input mono-num" value="${g.poll_interval_sec ?? 5}" />
              </div>
              <div class="field-group">
                <label>缩略图最大宽度 (px)</label>
                <input id="gen-thumb-w" type="number" min="160" max="1024" class="glass-input mono-num" value="${g.thumbnail_max_width ?? 480}" />
              </div>
              <div class="field-group">
                <label>WebP 缩略图质量 (40–95)</label>
                <input id="gen-thumb-q" type="number" min="40" max="95" class="glass-input mono-num" value="${g.thumbnail_quality ?? 76}" />
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" id="gen-clear-hls-cache-btn" class="btn-ghost btn-sm">清理本地分段缓存</button>
            <button type="submit" class="btn-primary btn-sm">保存通用设置</button>
          </div>
        </form>
      </div>
    `;

    root.querySelectorAll('input[name="video_decode_mode"]').forEach((radio) => {
      radio.onchange = () => {
        root.querySelectorAll(".decode-option-card").forEach((c) => c.classList.remove("active"));
        radio.closest(".decode-option-card")?.classList.add("active");
      };
    });

    const clearBtn = document.getElementById("gen-clear-hls-cache-btn");
    if (clearBtn) {
      clearBtn.onclick = () => {
        if (window.AIVeo3Player && window.AIVeo3Player.clearSegmentCache) {
          window.AIVeo3Player.clearSegmentCache();
        }
        toast("已清空浏览器本地视频分段缓存");
      };
    }

    document.getElementById("general-settings-form").onsubmit = async (e) => {
      e.preventDefault();
      const selectedDecode = root.querySelector('input[name="video_decode_mode"]:checked')?.value || "hardware";
      const payload = {
        site_name: document.getElementById("gen-site-name").value.trim() || "AIVeo3 Studio",
        poll_interval_sec: parseInt(document.getElementById("gen-poll-sec").value || "5", 10),
        thumbnail_max_width: parseInt(document.getElementById("gen-thumb-w").value || "480", 10),
        thumbnail_quality: parseInt(document.getElementById("gen-thumb-q").value || "76", 10),
        video_decode_mode: selectedDecode,
      };
      try {
        await request("/api/admin/settings/general", { method: "PUT", body: JSON.stringify(payload) });
        if (window.AIVeo3Main && window.AIVeo3Main.setVideoDecodeMode) {
          window.AIVeo3Main.setVideoDecodeMode(selectedDecode);
        }
        const siteTitleEl = document.getElementById("site-title");
        if (siteTitleEl) siteTitleEl.textContent = payload.site_name;
        invalidateCache("/api/admin/settings");
        toast("通用设置与性能优化配置已保存");
      } catch (err) {
        toast(err.message, true);
      }
    };
  }

  window.AIVeo3Admin = { init, open, switchTab, openProviderEditModal };
})();
