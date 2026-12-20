/* Unified API client & toast helper */

(function () {
  const TOKEN_KEY = "aiveo3_jwt";

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || "";
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function toast(message, isError = false) {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast${isError ? " error" : ""}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  async function request(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    const token = getToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const resp = await fetch(path, {
      credentials: "include",
      ...options,
      headers,
    });
    const contentType = resp.headers.get("Content-Type") || "";
    const data = contentType.includes("application/json") ? await resp.json() : await resp.text();
    if (!resp.ok) {
      const msg = (data && data.error) || `请求失败 (HTTP ${resp.status})`;
      if (resp.status === 401 && window.AIVeo3Main) {
        window.AIVeo3Main.handleUnauthorized();
      }
      throw new Error(msg);
    }
    return data;
  }

  async function uploadFile(file, sessionId = "") {
    const fd = new FormData();
    fd.append("file", file);
    if (sessionId) fd.append("session_id", sessionId);
    const res = await request("/api/media/upload", { method: "POST", body: fd });
    return res.media;
  }

  function mediaUrlWithAuth(url) {
    if (!url) return "";
    const token = getToken();
    if (!token) return url;
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}token=${encodeURIComponent(token)}`;
  }

  window.AIVeo3API = {
    getToken,
    setToken,
    toast,
    request,
    uploadFile,
    mediaUrlWithAuth,
  };
})();
