/* AIVeo3 Admin Console v2.2 — Observability Logs (Legacy v1 Compat), Live API Model Sync, Global Media Library, WebDAV & Users */

(function () {
  const { request, toast, mediaUrlWithAuth } = window.AIVeo3API;

  const state = {
    tab: "overview",
    catalog: null,
    accounts: [],
    currentLog: null,
    showRawJson: false,
    fetchedModels: [],
    selectedModelIds: new Set(),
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

  async function switchTab(tab) {
    state.tab = tab;
    const subTitle = document.getElementById("aosp-subbar-title");
    if (subTitle) subTitle.textContent = TAB_TITLES[tab] || "后台管理";
    document.querySelectorAll(".admin-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    if (tab === "overview") await renderOverviewTab();
    else if (tab === "providers") await renderProvidersTab();
    else if (tab === "media") await renderMediaLibraryTab();
    else if (tab === "webdav") await renderWebdavTab();
    else if (tab === "users") await renderUsersTab();
  }

  /* ================================================================
     1. Overview & Human-Readable LLM Observability Logs (v1 + v2.2)
     ================================================================ */
  async function renderOverviewTab() {
    const root = document.getElementById("admin-content");
    root.innerHTML = `<div class="glass-card" style="padding:20px;">加载监控指标与日志中...</div>`;
    const [metrics, logsRes] = await Promise.all([
      request("/api/admin/metrics"),
      request("/api/admin/logs?limit=40"),
    ]);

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
            <select id="log-filter-status" class="glass-select" style="width:110px;">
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
     2. Dynamic Provider & Live API Model Discovery Config
     ================================================================ */
  async function renderProvidersTab() {
    const root = document.getElementById("admin-content");
    const [catalog, accRes] = await Promise.all([
      request("/api/admin/providers/catalog"),
      request("/api/admin/accounts"),
    ]);
    state.catalog = catalog;
    state.accounts = accRes.accounts || [];
    state.fetchedModels = [];
    state.selectedModelIds = new Set();

    const allVariants = [];
    (catalog.providers || []).forEach((p) => {
      (p.variants || []).forEach((v) => allVariants.push({ ...v, provider_name: p.name }));
    });

    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <h2>添加服务商账号（实时拉取接口模型）</h2>
        <p class="muted-text" style="margin-bottom:14px;">
          接口地址与变体统一维护于 <code>providers.json</code>；模型列表不再写死，填写凭证后点击「从接口实时获取模型」即可从服务商 API 拉取并勾选启用。前端仅读取后台已保存的模型列表。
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
              <tr><th>名称</th><th>服务商 / 变体</th><th>已启用模型数</th><th>状态</th><th>操作</th></tr>
            </thead>
            <tbody id="accounts-tbody"></tbody>
          </table>
        </div>
      </div>
    `;

    const collectCredentials = () => {
      const credentials = {};
      document.querySelectorAll("[data-cred-key]").forEach((el) => {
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
      box.innerHTML = "";
      filtered.forEach((m) => {
        const checked = state.selectedModelIds.has(m.id);
        const caps = (m.capabilities || [])
          .slice(0, 4)
          .map((c) => `<span class="pill-badge" style="font-size:10px;padding:1px 6px;">${esc(CAP_LABELS[c] || c)}</span>`)
          .join("");
        const lbl = document.createElement("label");
        lbl.className = `live-model-chip ${checked ? "selected" : ""}`;
        lbl.innerHTML = `
          <input type="checkbox" class="model-check" value="${esc(m.id)}" ${checked ? "checked" : ""} />
          <div style="min-width:0;flex:1;">
            <div class="live-model-id">${esc(m.id)}</div>
            ${m.name && m.name !== m.id ? `<div class="muted-text" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.name)}</div>` : ""}
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">${caps}</div>
          </div>
        `;
        const cb = lbl.querySelector(".model-check");
        cb.onchange = () => {
          if (cb.checked) state.selectedModelIds.add(m.id);
          else state.selectedModelIds.delete(m.id);
          lbl.classList.toggle("selected", cb.checked);
        };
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
      document.getElementById("dynamic-credential-fields").innerHTML = (v.config_fields || [])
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

      const statusEl = document.getElementById("live-models-status");
      if (statusEl) statusEl.textContent = "请先填写上方接口凭证，然后点击「从接口实时获取模型」。";
      renderLiveModelsGrid();
    };

    document.getElementById("variant-select").onchange = renderVariantFields;
    renderVariantFields();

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
          statusEl.innerHTML = `<span style="color:#fca5a5;">✗ ${esc(res.message || "实时拉取失败")}</span>`;
          toast(res.message || "拉取模型失败", true);
        } else {
          state.fetchedModels = res.models || [];
          const rec = state.fetchedModels.filter((m) => m.recommended_media);
          const defaults = rec.length ? rec : state.fetchedModels;
          state.selectedModelIds = new Set(defaults.map((m) => m.id));
          statusEl.innerHTML = `<span style="color:#86efac;">✓ ${esc(res.message || `已拉取 ${state.fetchedModels.length} 个模型`)}（${res.latency_ms || 0} ms，已默认勾选 ${state.selectedModelIds.size} 个）</span>`;
          renderLiveModelsGrid();
          toast(`成功获取 ${state.fetchedModels.length} 个实时模型`);
        }
      } catch (err) {
        statusEl.innerHTML = `<span style="color:#fca5a5;">✗ ${esc(err.message)}</span>`;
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
          capabilities: ["text2video", "image2video", "text2image", "image_edit", "tvc", "ecommerce"],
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
        await renderProvidersTab();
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
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><strong>${esc(acc.name)}</strong></td>
          <td>${esc(acc.provider)} · <code>${esc(acc.variant_id)}</code></td>
          <td>${(acc.enabled_models || []).length} 个模型</td>
          <td>${acc.is_enabled ? `<span class="pill-badge pill-success">已启用</span>` : `<span class="pill-badge pill-warn">已停用</span>`}</td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn-ghost btn-xs sync-btn" type="button">↻ 同步模型</button>
            <button class="btn-ghost btn-xs test-btn" type="button">测通</button>
            <button class="btn-ghost btn-xs toggle-btn" type="button">${acc.is_enabled ? "停用" : "启用"}</button>
            <button class="btn-ghost btn-xs btn-danger del-btn" type="button">删除</button>
          </td>
        `;
        tr.querySelector(".sync-btn").onclick = async (ev) => {
          const b = ev.currentTarget;
          b.disabled = true;
          b.textContent = "同步中...";
          try {
            const res = await request(`/api/admin/accounts/${acc.id}/sync-models`, { method: "POST" });
            if (res.ok) {
              toast(`✓ 已同步 ${(res.models || []).length} 个模型（启用 ${(res.enabled_models || []).length} 个）`);
              await renderProvidersTab();
            } else {
              toast(`✗ ${res.message || "同步模型失败"}`, true);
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
          toast(res.ok ? `✓ ${res.message} (${res.latency_ms}ms)` : `✗ ${res.message}`, !res.ok);
        };
        tr.querySelector(".toggle-btn").onclick = async () => {
          await request(`/api/admin/accounts/${acc.id}`, {
            method: "PUT",
            body: JSON.stringify({ is_enabled: !acc.is_enabled }),
          });
          await renderProvidersTab();
        };
        tr.querySelector(".del-btn").onclick = async () => {
          if (!confirm(`确认删除服务商账号「${acc.name}」？`)) return;
          await request(`/api/admin/accounts/${acc.id}`, { method: "DELETE" });
          await renderProvidersTab();
        };
        tbody.appendChild(tr);
      });
    }
  }

  /* ================================================================
     3. Global Media Library (Storage & Creator Attribution)
     ================================================================ */
  async function renderMediaLibraryTab() {
    const root = document.getElementById("admin-content");
    root.innerHTML = `<div class="glass-card" style="padding:20px;">加载全站媒体资源库中...</div>`;
    const [mediaRes, usersRes] = await Promise.all([
      request("/api/admin/media?limit=80"),
      request("/api/admin/users"),
    ]);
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
          await renderMediaLibraryTab();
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
  async function renderWebdavTab() {
    const root = document.getElementById("admin-content");
    const settings = await request("/api/admin/settings");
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
      toast(res.ok ? `✓ ${res.message}` : `✗ ${res.message}`, !res.ok);
    };
  }

  /* ================================================================
     5. User Account Management
     ================================================================ */
  async function renderUsersTab() {
    const root = document.getElementById("admin-content");
    const res = await request("/api/admin/users");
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
        await renderUsersTab();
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
        await renderUsersTab();
      };
      tr.querySelector(".del-user-btn").onclick = async () => {
        if (!confirm(`确认删除账号「${u.username}」？`)) return;
        try {
          await request(`/api/admin/users/${u.id}`, { method: "DELETE" });
          await renderUsersTab();
        } catch (err) {
          toast(err.message, true);
        }
      };
      tbody.appendChild(tr);
    });
  }

  window.AIVeo3Admin = { init, open, switchTab };
})();
