/* Unified API client, in-memory SWR cache, request deduplication, guest write guard & toast helper */

(function () {
  const TOKEN_KEY = "aiveo3_jwt";
  const cacheStore = new Map(); // path -> { data, ts, fingerprint }
  const inflight = new Map();   // path -> Promise

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || "";
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    cacheStore.clear();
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
      el.style.transform = "translateY(-4px)";
      el.style.transition = "opacity 0.22s ease, transform 0.22s ease";
      setTimeout(() => el.remove(), 240);
    }, 3200);
  }

  function isGuest() {
    return Boolean(window.AIVeo3Main && window.AIVeo3Main.isGuest && window.AIVeo3Main.isGuest());
  }

  function blockGuestAction(actionHint = "") {
    const msg = actionHint
      ? `访客体验模式不支持${actionHint}，请登录正式账号后操作`
      : "访客体验模式仅支持浏览，请登录正式账号后操作";
    toast(msg, true);
    if (window.AIVeo3Main && window.AIVeo3Main.redirectGuestToLogin) {
      window.AIVeo3Main.redirectGuestToLogin();
    }
  }

  function requireNonGuest(actionHint = "") {
    if (isGuest()) {
      blockGuestAction(actionHint);
      return false;
    }
    return true;
  }

  function makeFingerprint(data) {
    try {
      return JSON.stringify(data);
    } catch (_e) {
      return String(Date.now());
    }
  }

  function getCached(path, maxAgeMs = 60000) {
    const entry = cacheStore.get(path);
    if (!entry) return null;
    if (maxAgeMs > 0 && Date.now() - entry.ts > maxAgeMs) return null;
    return entry.data;
  }

  function setCached(path, data) {
    cacheStore.set(path, {
      data,
      ts: Date.now(),
      fingerprint: makeFingerprint(data),
    });
  }

  function invalidateCache(prefix = "") {
    if (!prefix) {
      cacheStore.clear();
      return;
    }
    for (const key of cacheStore.keys()) {
      if (key.startsWith(prefix)) {
        cacheStore.delete(key);
      }
    }
  }

  async function request(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const isGet = method === "GET" && !options.body;

    // Frontend strict guest write-blocker: zero backend API call on write attempts
    const isAuthPath = path === "/api/auth/login" || path === "/api/auth/logout" || path === "/api/auth/guest";
    if (!isGet && !isAuthPath && isGuest()) {
      blockGuestAction();
      const err = new Error("访客体验模式仅支持浏览，请登录正式账号后操作");
      err.isGuestBlocked = true;
      throw err;
    }

    // Deduplicate concurrent identical GET requests (when no AbortSignal is attached)
    if (isGet && !options.noDedupe && !options.signal && inflight.has(path)) {
      return inflight.get(path);
    }

    const exec = (async () => {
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
        } else if (resp.status === 403 && data && data.code === "GUEST_READ_ONLY" && window.AIVeo3Main) {
          window.AIVeo3Main.redirectGuestToLogin();
        }
        throw new Error(msg);
      }
      if (isGet) {
        setCached(path, data);
      }
      return data;
    })();

    if (isGet && !options.noDedupe && !options.signal) {
      inflight.set(path, exec);
      exec.finally(() => inflight.delete(path));
    }
    return exec;
  }

  /**
   * Stale-While-Revalidate helper:
   * - If cache exists, returns it immediately without blocking.
   * - Triggers background refresh when stale or `onFresh` is supplied, calling `onFresh(data)` only if changed.
   */
  async function cachedRequest(path, { ttlMs = 30000, force = false, onFresh = null, signal = null } = {}) {
    const entry = !force ? cacheStore.get(path) : null;
    if (entry) {
      const isFresh = Date.now() - entry.ts < ttlMs;
      if (!isFresh || onFresh) {
        const prevFp = entry.fingerprint;
        request(path, signal ? { signal } : {})
          .then((fresh) => {
            if (onFresh && makeFingerprint(fresh) !== prevFp) {
              onFresh(fresh);
            }
          })
          .catch(() => {});
      }
      return entry.data;
    }
    return request(path, signal ? { signal } : {});
  }

  async function uploadFile(file, sessionId = "") {
    if (!requireNonGuest("上传文件")) {
      const err = new Error("访客体验模式不支持上传文件");
      err.isGuestBlocked = true;
      throw err;
    }
    const fd = new FormData();
    fd.append("file", file);
    if (sessionId) fd.append("session_id", sessionId);
    const res = await request("/api/media/upload", { method: "POST", body: fd });
    invalidateCache("/api/media/library");
    return res.media;
  }

  function mediaUrlWithAuth(url) {
    if (!url) return "";
    const token = getToken();
    if (!token) return url;
    if (url.includes("token=")) return url;
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}token=${encodeURIComponent(token)}`;
  }

  window.AIVeo3API = {
    getToken,
    setToken,
    toast,
    isGuest,
    requireNonGuest,
    blockGuestAction,
    request,
    cachedRequest,
    getCached,
    setCached,
    invalidateCache,
    makeFingerprint,
    uploadFile,
    mediaUrlWithAuth,
  };
})();
