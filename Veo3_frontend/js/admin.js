/* AIVeo3 Admin Console — Dynamic Provider Config, LLM Observability Logs, Summarizer, WebDAV & Users */

(function () {
  const { request, toast } = window.AIVeo3API;

  const state = {
    tab: "overview",
    catalog: null,
    accounts: [],
    settings: null,
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function init() {
    document.querySelectorAll(".admin-nav-btn").forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });
    document.getElementById("log-modal-close").onclick = () => {
      document.getElementById("log-modal").classList.add("hidden");
    };
  }

  async function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".admin-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    if (tab === "overview") await renderOverviewTab();
    else if (tab === "providers") await renderProvidersTab();
    else if (tab === "summarizer") await renderSummarizerTab();
    else if (tab === "webdav") await renderWebdavTab();
    else if (tab === "users") await renderUsersTab();
  }

  /* ================================================================
     1. Overview & LLM Observability Logs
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
          <div class="kpi-value">${metrics.total_calls}</div>
          <div class="kpi-sub">独立访问 IP: ${metrics.unique_ips}</div>
        </div>
        <div class="glass-card kpi-card">
          <div class="muted-label">成功率</div>
          <div class="kpi-value" style="color:#86efac;">${metrics.success_rate}%</div>
          <div class="kpi-sub">成功 ${metrics.success_count} / 失败 ${metrics.error_count}</div>
        </div>
        <div class="glass-card kpi-card">
          <div class="muted-label">平均延迟 / P95</div>
          <div class="kpi-value">${metrics.avg_latency_ms} ms</div>
          <div class="kpi-sub">P95: ${metrics.p95_latency_ms} ms · TTFT: ${metrics.avg_ttft_ms} ms</div>
        </div>
        <div class="glass-card kpi-card">
          <div class="muted-label">Token 消耗 / 预估费用</div>
          <div class="kpi-value">${metrics.total_tokens.toLocaleString()}</div>
          <div class="kpi-sub">预估总成本: $${metrics.estimated_cost_usd}</div>
        </div>
      </div>

      <div class="glass-card" style="padding:20px;">
        <div class="panel-header" style="margin-bottom:14px;">
          <div>
            <h2>模型调用明细日志</h2>
            <p class="muted-text">完整记录客户端 IP、调用时间、用户、模型、延迟、Token 与返回摘要</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input id="log-filter-ip" class="glass-input" style="width:140px;" placeholder="按 IP 筛选" />
            <input id="log-filter-search" class="glass-input" style="width:180px;" placeholder="搜索提示词/模型/用户" />
            <select id="log-filter-status" class="glass-select" style="width:110px;">
              <option value="">全部状态</option>
              <option value="success">成功</option>
              <option value="error">失败</option>
            </select>
            <button id="log-filter-btn" class="btn-primary btn-sm">查询</button>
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
                <th>延迟 (ms)</th>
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
        tr.innerHTML = `
          <td style="white-space:nowrap;">${esc(lg.created_at)}</td>
          <td><code>${esc(lg.client_ip)}</code></td>
          <td>${esc(lg.username || "-")} <span class="pill-badge">${esc(lg.mode || "-")}</span></td>
          <td>${esc(lg.provider)} / <strong>${esc(lg.model_id)}</strong></td>
          <td>${lg.status === "success" ? `<span class="pill-badge pill-success">HTTP ${lg.http_status}</span>` : `<span class="pill-badge pill-danger">ERR ${lg.http_status}</span>`}</td>
          <td>${lg.latency_ms}</td>
          <td>${lg.total_tokens || 0}</td>
          <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(lg.request_summary || lg.error_detail || lg.response_summary)}</td>
          <td><button class="btn-ghost btn-xs detail-btn">详情</button></td>
        `;
        tr.querySelector(".detail-btn").onclick = () => {
          document.getElementById("log-modal-body").textContent = JSON.stringify(lg, null, 2);
          document.getElementById("log-modal").classList.remove("hidden");
        };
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
     2. Dynamic Provider & Account Config
     ================================================================ */
  async function renderProvidersTab() {
    const root = document.getElementById("admin-content");
    const [catalog, accRes] = await Promise.all([
      request("/api/admin/providers/catalog"),
      request("/api/admin/accounts"),
    ]);
    state.catalog = catalog;
    state.accounts = accRes.accounts || [];

    const allVariants = [];
    (catalog.providers || []).forEach((p) => {
      (p.variants || []).forEach((v) => allVariants.push({ ...v, provider_name: p.name }));
    });

    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <h2>添加服务商账号（动态变体适配）</h2>
        <p class="muted-text" style="margin-bottom:14px;">
          接口地址与变体统一维护于 <code>providers.json</code>，选择对应变体后表单将动态生成该服务商所需的认证参数与模型列表。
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
            <label>启用该账号下的模型（取消勾选将不会出现在创作端）</label>
            <div id="dynamic-model-checkboxes" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
          </div>
          <div>
            <button type="submit" class="btn-primary">保存并启用服务商账号</button>
          </div>
        </form>
      </div>

      <div class="glass-card" style="padding:20px;">
        <h2 style="margin-bottom:12px;">已配置的服务商账号 (${state.accounts.length})</h2>
        <div class="table-wrap">
          <table class="glass-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>服务商 / 变体</th>
                <th>已启用模型数</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="accounts-tbody"></tbody>
          </table>
        </div>
      </div>
    `;

    const renderVariantFields = () => {
      const vid = document.getElementById("variant-select").value;
      const v = allVariants.find((x) => x.id === vid);
      if (!v) return;
      document.getElementById("variant-meta-banner").innerHTML = `
        <div><strong>默认接口地址模板：</strong><code>${esc(v.base_url)}</code></div>
        <div style="margin-top:4px;">${esc(v.description)}</div>
      `;
      const fieldsWrap = document.getElementById("dynamic-credential-fields");
      fieldsWrap.innerHTML = (v.config_fields || [])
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

      const modelWrap = document.getElementById("dynamic-model-checkboxes");
      modelWrap.innerHTML = (v.models || [])
        .map(
          (m) => `
          <label class="glass-subcard checkbox-inline" style="padding:6px 10px;">
            <input type="checkbox" class="model-check" value="${esc(m.id)}" checked />
            <span>${esc(m.name)}</span>
          </label>
        `
        )
        .join("");
    };

    document.getElementById("variant-select").onchange = renderVariantFields;
    renderVariantFields();

    document.getElementById("add-account-form").onsubmit = async (e) => {
      e.preventDefault();
      const variant_id = document.getElementById("variant-select").value;
      const name = document.getElementById("account-name-input").value.trim();
      const credentials = {};
      document.querySelectorAll("[data-cred-key]").forEach((el) => {
        credentials[el.dataset.credKey] = el.value.trim();
      });
      const enabled_models = Array.from(document.querySelectorAll(".model-check:checked")).map((c) => c.value);
      try {
        await request("/api/admin/accounts", {
          method: "POST",
          body: JSON.stringify({ name, variant_id, credentials, enabled_models, is_enabled: true }),
        });
        toast("服务商账号已保存");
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
          <td style="display:flex;gap:6px;">
            <button class="btn-ghost btn-xs test-btn">测通</button>
            <button class="btn-ghost btn-xs toggle-btn">${acc.is_enabled ? "停用" : "启用"}</button>
            <button class="btn-ghost btn-xs btn-danger del-btn">删除</button>
          </td>
        `;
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
     3. Independent OpenAI-Compatible Session Summarizer Config
     ================================================================ */
  async function renderSummarizerTab() {
    const root = document.getElementById("admin-content");
    const settings = await request("/api/admin/settings");
    const s = settings.summarizer || {};
    root.innerHTML = `
      <div class="glass-card" style="padding:20px;">
        <h2>会话上下文总结模型（独立 OpenAI 兼容 API）</h2>
        <p class="muted-text" style="margin-bottom:14px;">
          与音视频生成模型完全解耦，仅需兼容 OpenAI <code>/v1/chat/completions</code> 协议即可。同一会话未总结轮次达到阈值（≤10 轮）时自动触发压缩。
        </p>
        <form id="summarizer-form" class="form-stack">
          <label class="checkbox-inline">
            <input type="checkbox" id="sum-enabled" ${s.enabled ? "checked" : ""} />
            <span>启用外部 OpenAI 兼容模型自动总结（关闭时将使用内置轻量摘要兜底）</span>
          </label>
          <div class="form-grid-2">
            <div class="field-group">
              <label>OpenAI 兼容 Base URL</label>
              <input id="sum-base-url" class="glass-input" value="${esc(s.base_url || "https://api.openai.com/v1")}" />
            </div>
            <div class="field-group">
              <label>API Key</label>
              <input id="sum-api-key" type="password" class="glass-input" value="${esc(s.api_key || "")}" placeholder="sk-..." />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field-group">
              <label>总结模型名称</label>
              <input id="sum-model" class="glass-input" value="${esc(s.model || "gpt-4o-mini")}" placeholder="gpt-4o-mini / qwen-turbo / deepseek-chat" />
            </div>
            <div class="field-group">
              <label>自动触发总结轮次阈值 (2 ~ 10 轮)</label>
              <input id="sum-max-turns" type="number" min="2" max="10" class="glass-input" value="${s.max_turns_before_summary || 10}" />
            </div>
          </div>
          <div class="field-group">
            <label>总结系统提示词</label>
            <textarea id="sum-sys-prompt" class="glass-textarea">${esc(s.system_prompt || "")}</textarea>
          </div>
          <div style="display:flex;gap:10px;">
            <button type="submit" class="btn-primary">保存配置</button>
            <button type="button" id="sum-test-btn" class="btn-ghost">测试连通性</button>
          </div>
        </form>
      </div>
    `;
    document.getElementById("summarizer-form").onsubmit = async (e) => {
      e.preventDefault();
      await request("/api/admin/settings/summarizer", {
        method: "PUT",
        body: JSON.stringify({
          enabled: document.getElementById("sum-enabled").checked,
          base_url: document.getElementById("sum-base-url").value.trim(),
          api_key: document.getElementById("sum-api-key").value.trim(),
          model: document.getElementById("sum-model").value.trim(),
          max_turns_before_summary: parseInt(document.getElementById("sum-max-turns").value || "10", 10),
          system_prompt: document.getElementById("sum-sys-prompt").value.trim(),
        }),
      });
      toast("总结模型配置已保存");
    };
    document.getElementById("sum-test-btn").onclick = async () => {
      const res = await request("/api/admin/settings/summarizer/test", { method: "POST" });
      toast(res.ok ? `✓ ${res.message} (${res.latency_ms}ms)` : `✗ ${res.message}`, !res.ok);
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
              <label class="checkbox-inline" style="margin-top:20px;">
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
              <tr>
                <th>用户名</th>
                <th>显示名</th>
                <th>角色</th>
                <th>状态</th>
                <th>最近登录</th>
                <th>操作</th>
              </tr>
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
        <td>${esc(u.last_login_at || "从未登录")}</td>
        <td style="display:flex;gap:6px;">
          <button class="btn-ghost btn-xs toggle-user-btn">${u.is_active ? "禁用" : "启用"}</button>
          <button class="btn-ghost btn-xs btn-danger del-user-btn">删除</button>
        </td>
      `;
      tr.querySelector(".toggle-user-btn").onclick = async () => {
        await request(`/api/admin/users/${u.id}`, {
          method: "PUT",
          body: JSON.stringify({ is_active: !u.is_active }),
        });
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

  window.AIVeo3Admin = { init, switchTab };
})();
