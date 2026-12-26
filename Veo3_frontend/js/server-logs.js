/* Standalone Full-Screen Server Logs Console (/server-log, /slogs, /server_log) — Admin Only */

window.AIVeo3ServerLogs = (function () {
  const { request, toast } = window.AIVeo3API;

  const state = {
    page: 1,
    pageSize: 25,
    total: 0,
    items: [],
    selectedId: null,
    detailTab: "structured", // "structured" | "raw"
    search: "",
    status: "",
    provider: "",
    loading: false,
    searchTimer: null,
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
    return String(iso).replace("T", " ").replace("Z", "").slice(0, 19);
  }

  function copyText(text, label) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(`已复制${label}`)).catch(() => {});
    }
  }

  async function fetchLogs(resetPage = false) {
    if (resetPage) state.page = 1;
    if (state.loading) return;
    state.loading = true;
    renderTableLoading();
    try {
      const qs = new URLSearchParams({
        page: String(state.page),
        page_size: String(state.pageSize),
      });
      if (state.search) qs.set("search", state.search);
      if (state.status) qs.set("status", state.status);
      if (state.provider) qs.set("provider", state.provider);

      const res = await request(`/api/admin/logs?${qs.toString()}`, { noDedupe: true });
      state.items = res.items || [];
      state.total = Number(res.total || 0);
      if (state.selectedId && !state.items.some((x) => x.id === state.selectedId)) {
        state.selectedId = state.items[0] ? state.items[0].id : null;
      } else if (!state.selectedId && state.items[0]) {
        state.selectedId = state.items[0].id;
      }
      renderList();
      renderDetail();
    } catch (err) {
      toast(err.message || "加载服务日志失败", true);
    } finally {
      state.loading = false;
    }
  }

  function renderTableLoading() {
    const tbody = document.getElementById("slogs-tbody");
    if (tbody && !state.items.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="slogs-empty">正在加载服务日志...</td></tr>`;
    }
  }

  function renderList() {
    const tbody = document.getElementById("slogs-tbody");
    const countEl = document.getElementById("slogs-total-badge");
    const pageInfo = document.getElementById("slogs-page-info");
    const prevBtn = document.getElementById("slogs-prev-btn");
    const nextBtn = document.getElementById("slogs-next-btn");

    if (countEl) countEl.textContent = `共 ${state.total} 条记录`;
    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (pageInfo) pageInfo.textContent = `第 ${state.page} / ${totalPages} 页`;
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= totalPages;

    if (!tbody) return;
    if (!state.items.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="slogs-empty">暂无符合条件的服务日志</td></tr>`;
      return;
    }

    tbody.innerHTML = state.items
      .map((item) => {
        const isErr = item.status === "error";
        const isSel = item.id === state.selectedId;
        const summary = item.error_detail || item.request_summary || item.response_summary || "-";
        return `
          <tr class="slogs-row${isSel ? " active" : ""}${isErr ? " is-error" : ""}" data-log-id="${esc(item.id)}">
            <td class="mono-num slogs-col-time">${esc(fmtTime(item.created_at))}</td>
            <td>
              <span class="slogs-status-pill ${isErr ? "err" : "ok"}">${isErr ? "FAIL" : "OK"} ${esc(item.http_status || (isErr ? 500 : 200))}</span>
            </td>
            <td class="mono-num">${esc(item.mode || "-")}</td>
            <td>
              <div class="slogs-model-main">${esc(item.model_id || "-")}</div>
              <div class="slogs-model-sub">${esc(item.provider || "-")} · ${esc(item.account_name || item.variant_id || "-")}</div>
            </td>
            <td class="mono-num">${esc(item.username || "system")}<div class="slogs-model-sub">${esc(item.client_ip || "-")}</div></td>
            <td class="mono-num">${esc(item.latency_ms || 0)}ms<div class="slogs-model-sub">tok: ${esc(item.total_tokens || 0)}</div></td>
            <td class="slogs-col-summary" title="${esc(summary)}">${esc(summary)}</td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("tr[data-log-id]").forEach((tr) => {
      tr.onclick = () => {
        state.selectedId = tr.dataset.logId;
        tbody.querySelectorAll("tr[data-log-id]").forEach((r) => r.classList.toggle("active", r === tr));
        renderDetail();
      };
    });
  }

  function renderKvTable(obj) {
    if (!obj || typeof obj !== "object") {
      return `<div class="muted-text" style="font-size:12px;">无结构化字段</div>`;
    }
    const entries = Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== "");
    if (!entries.length) {
      return `<div class="muted-text" style="font-size:12px;">无结构化字段</div>`;
    }
    return `
      <div class="slogs-kv-grid">
        ${entries
          .map(([k, v]) => {
            const valStr = typeof v === "object" ? JSON.stringify(v, null, 2) : String(v);
            const isLong = valStr.length > 90 || valStr.includes("\n");
            return `
              <div class="slogs-kv-item${isLong ? " full" : ""}">
                <div class="slogs-kv-key">${esc(k)}</div>
                <div class="slogs-kv-val${isLong ? " pre-wrap" : ""}">${esc(valStr)}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderDetail() {
    const panel = document.getElementById("slogs-detail-body");
    const metaEl = document.getElementById("slogs-detail-meta");
    if (!panel) return;
    const item = state.items.find((x) => x.id === state.selectedId);
    if (!item) {
      if (metaEl) metaEl.textContent = "点击左侧任意一条日志查看每轮请求与响应详情";
      panel.innerHTML = `<div class="slogs-empty">未选中日志记录</div>`;
      return;
    }

    if (metaEl) {
      metaEl.textContent = `Trace: ${item.trace_id || item.id.slice(0, 12)} · ${fmtTime(item.created_at)} · ${item.provider}/${item.model_id}`;
    }

    const reqPayload = item.request_payload || {};
    const respPayload = item.response_payload || {};
    const reqRaw = item.request_raw || JSON.stringify(reqPayload, null, 2);
    const respRaw = item.response_raw || JSON.stringify(respPayload, null, 2);

    if (state.detailTab === "raw") {
      panel.innerHTML = `
        <div class="slogs-section">
          <div class="slogs-section-head">
            <span>请求原文（Request Raw JSON）</span>
            <button type="button" class="btn-ghost btn-xs" id="slogs-copy-req">复制原文</button>
          </div>
          <pre class="slogs-raw-pre">${esc(reqRaw)}</pre>
        </div>
        <div class="slogs-section">
          <div class="slogs-section-head">
            <span>响应原文（Response Raw JSON）</span>
            <button type="button" class="btn-ghost btn-xs" id="slogs-copy-resp">复制原文</button>
          </div>
          <pre class="slogs-raw-pre">${esc(respRaw)}</pre>
        </div>
      `;
      document.getElementById("slogs-copy-req")?.addEventListener("click", () => copyText(reqRaw, "请求原文"));
      document.getElementById("slogs-copy-resp")?.addEventListener("click", () => copyText(respRaw, "响应原文"));
      return;
    }

    // Structured View
    const overviewObj = {
      trace_id: item.trace_id,
      session_id: item.session_id || "-",
      task_id: item.task_id || "-",
      endpoint_url: item.endpoint_url || "-",
      http_status: item.http_status,
      status: item.status,
      latency_ms: `${item.latency_ms || 0} ms`,
      ttft_ms: `${item.ttft_ms || 0} ms`,
      tokens: `prompt=${item.prompt_tokens || 0} / completion=${item.completion_tokens || 0} / total=${item.total_tokens || 0}`,
      user: `${item.username || "system"} (${item.client_ip || "-"})`,
    };

    panel.innerHTML = `
      <div class="slogs-section">
        <div class="slogs-section-head"><span>调用概览</span></div>
        ${renderKvTable(overviewObj)}
      </div>
      <div class="slogs-section">
        <div class="slogs-section-head"><span>请求结构化内容（Request）</span></div>
        ${renderKvTable(reqPayload)}
      </div>
      <div class="slogs-section">
        <div class="slogs-section-head"><span>响应结构化内容（Response）</span></div>
        ${renderKvTable(respPayload)}
      </div>
    `;
  }

  let initialized = false;
  function init() {
    if (initialized) return;
    initialized = true;

    const searchInp = document.getElementById("slogs-search-input");
    const statusSel = document.getElementById("slogs-status-filter");
    const providerSel = document.getElementById("slogs-provider-filter");
    const refreshBtn = document.getElementById("slogs-refresh-btn");
    const prevBtn = document.getElementById("slogs-prev-btn");
    const nextBtn = document.getElementById("slogs-next-btn");

    if (searchInp) {
      searchInp.addEventListener("input", () => {
        state.search = searchInp.value.trim();
        clearTimeout(state.searchTimer);
        state.searchTimer = setTimeout(() => fetchLogs(true), 240);
      });
    }
    if (statusSel) {
      statusSel.addEventListener("change", () => {
        state.status = statusSel.value;
        fetchLogs(true);
      });
    }
    if (providerSel) {
      providerSel.addEventListener("change", () => {
        state.provider = providerSel.value;
        fetchLogs(true);
      });
    }
    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => fetchLogs(false));
    }
    if (prevBtn) {
      prevBtn.addEventListener("click", () => {
        if (state.page > 1) {
          state.page -= 1;
          fetchLogs(false);
        }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
        if (state.page < totalPages) {
          state.page += 1;
          fetchLogs(false);
        }
      });
    }

    document.querySelectorAll("[data-slogs-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.detailTab = btn.dataset.slogsTab;
        document.querySelectorAll("[data-slogs-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        renderDetail();
      });
    });
  }

  function open() {
    init();
    fetchLogs(true);
  }

  return { open, init, fetchLogs };
})();
