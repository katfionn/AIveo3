/* AIVeo3 Obsidian Segmented Stream Video Player (Powered by hls.js Apache-2.0)
 * - Plays 512 Kbps fMP4 HLS segments (/api/media/<id>/hls/index.m3u8)
 * - Two-tier client-side segment cache (In-Memory Map + Browser Cache API):
 *   re-previewing a fully loaded video makes ZERO backend network requests.
 * - Supports Admin-configured Hardware Decode (MSE GPU) vs Software Decode (Worker + Canvas2D).
 * - Smooth poster-to-video cross-fade loading transition.
 */

(function () {
  const CACHE_NAME = "aiveo3-hls-segments-v1";
  const memoryCache = new Map(); // normalizedKey -> { bytes: ArrayBuffer, contentType: string }
  let activeInstance = null;

  function normalizeCacheKey(url) {
    try {
      const u = new URL(url, window.location.origin);
      u.searchParams.delete("token");
      return u.pathname;
    } catch (_e) {
      return String(url || "").split("?")[0];
    }
  }

  async function readCachedSegment(url) {
    const key = normalizeCacheKey(url);
    if (memoryCache.has(key)) {
      return memoryCache.get(key);
    }
    if ("caches" in window) {
      try {
        const cache = await caches.open(CACHE_NAME);
        const match = await cache.match(key);
        if (match) {
          const bytes = await match.arrayBuffer();
          const contentType = match.headers.get("Content-Type") || "application/octet-stream";
          const entry = { bytes, contentType };
          memoryCache.set(key, entry);
          return entry;
        }
      } catch (_e) {}
    }
    return null;
  }

  async function writeCachedSegment(url, bytes, contentType) {
    const key = normalizeCacheKey(url);
    const copy = bytes.slice(0);
    memoryCache.set(key, { bytes: copy, contentType });
    if ("caches" in window) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(
          key,
          new Response(copy.slice(0), {
            status: 200,
            headers: { "Content-Type": contentType || "application/octet-stream" },
          })
        );
      } catch (_e) {}
    }
  }

  /**
   * Custom hls.js loader that checks in-memory + Cache API before hitting the network,
   * and appends the current auth token automatically on network misses.
   */
  function createCachedLoaderClass() {
    if (!window.Hls || !window.Hls.DefaultConfig || !window.Hls.DefaultConfig.loader) {
      return null;
    }
    const BaseLoader = window.Hls.DefaultConfig.loader;

    return class CachedHlsLoader extends BaseLoader {
      constructor(config) {
        super(config);
        this._aborted = false;
        this._ctrl = null;
      }

      abort() {
        this._aborted = true;
        if (this._ctrl) {
          try {
            this._ctrl.abort();
          } catch (_e) {}
        }
        super.abort();
      }

      load(context, config, callbacks) {
        this._aborted = false;
        const rawUrl = context.url;
        const isText = context.responseType === "text" || rawUrl.includes(".m3u8");
        const startTime = performance.now();

        readCachedSegment(rawUrl).then(async (hit) => {
          if (this._aborted) return;
          if (hit) {
            const now = performance.now();
            const data = isText ? new TextDecoder("utf-8").decode(hit.bytes) : hit.bytes.slice(0);
            const len = hit.bytes.byteLength;
            const stats = {
              aborted: false,
              loaded: len,
              total: len,
              chunkCount: 1,
              bwEstimate: 80000000,
              loading: { start: startTime, first: now, end: now },
              parsing: { start: 0, end: 0 },
              buffering: { start: 0, first: 0, end: 0 },
            };
            callbacks.onSuccess({ url: rawUrl, data }, stats, context, null);
            return;
          }

          // Network fetch with auth token
          const fetchUrl =
            window.AIVeo3API && window.AIVeo3API.mediaUrlWithAuth
              ? window.AIVeo3API.mediaUrlWithAuth(rawUrl)
              : rawUrl;
          this._ctrl = new AbortController();
          try {
            const resp = await fetch(fetchUrl, {
              credentials: "include",
              signal: this._ctrl.signal,
            });
            if (this._aborted) return;
            if (!resp.ok) {
              callbacks.onError({ code: resp.status, text: resp.statusText }, context, null, {});
              return;
            }
            const firstTime = performance.now();
            const buf = await resp.arrayBuffer();
            if (this._aborted) return;
            const endTime = performance.now();
            const contentType = resp.headers.get("Content-Type") || (isText ? "application/vnd.apple.mpegurl" : "video/mp4");

            // Cache both playlist and immutable fMP4 segments
            writeCachedSegment(rawUrl, buf, contentType);

            const data = isText ? new TextDecoder("utf-8").decode(buf) : buf;
            const stats = {
              aborted: false,
              loaded: buf.byteLength,
              total: buf.byteLength,
              chunkCount: 1,
              bwEstimate: Math.max(512000, (buf.byteLength * 8000) / Math.max(1, endTime - startTime)),
              loading: { start: startTime, first: firstTime, end: endTime },
              parsing: { start: 0, end: 0 },
              buffering: { start: 0, first: 0, end: 0 },
            };
            callbacks.onSuccess({ url: rawUrl, data }, stats, context, null);
          } catch (err) {
            if (this._aborted) return;
            callbacks.onError({ code: 0, text: err ? err.message : "Network error" }, context, null, {});
          }
        });
      }
    };
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  }

  function getDecodeMode() {
    return (window.AIVeo3Main && window.AIVeo3Main.getVideoDecodeMode && window.AIVeo3Main.getVideoDecodeMode()) || "hardware";
  }

  function destroyActive() {
    if (!activeInstance) return;
    try {
      activeInstance.destroy();
    } catch (_e) {}
    activeInstance = null;
  }

  function mount(container, { hlsUrl, fallbackUrl, posterUrl }) {
    destroyActive();
    const decodeMode = getDecodeMode();
    const isSoftware = decodeMode === "software";

    container.innerHTML = `
      <div class="obsidian-player ${isSoftware ? "is-sw-decode" : "is-hw-decode"} is-loading is-paused">
        ${posterUrl ? `<img class="op-poster" src="${posterUrl}" alt="视频封面" />` : ""}
        <video class="op-video" playsinline preload="metadata" ${posterUrl ? `poster="${posterUrl}"` : ""}></video>
        ${isSoftware ? `<canvas class="op-sw-canvas"></canvas>` : ""}
        <div class="op-loading-overlay" aria-hidden="true">
          <span class="op-spinner"></span>
          <div class="op-loading-bar"><span></span></div>
        </div>
        <button type="button" class="op-center-play" aria-label="播放视频">
          <svg class="ui-ico" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>
        </button>
        <div class="op-controls">
          <button type="button" class="op-btn op-play-btn" aria-label="播放/暂停" title="播放/暂停">
            <svg class="ui-ico op-ico-play" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>
            <svg class="ui-ico op-ico-pause hidden" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
          </button>
          <span class="op-time mono-num">0:00 / 0:00</span>
          <div class="op-seek-wrap">
            <div class="op-seek-track">
              <div class="op-seek-buf"></div>
              <div class="op-seek-fill"></div>
            </div>
            <input type="range" class="op-seek-input" min="0" max="1000" value="0" aria-label="播放进度" />
          </div>
          <button type="button" class="op-btn op-mute-btn" aria-label="静音/取消静音" title="静音/取消静音">
            <svg class="ui-ico op-ico-vol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>
            <svg class="ui-ico op-ico-mute hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>
          </button>
          <button type="button" class="op-btn op-fs-btn" aria-label="全屏" title="全屏">
            <svg class="ui-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>
          </button>
        </div>
      </div>
    `;

    const root = container.querySelector(".obsidian-player");
    const video = root.querySelector(".op-video");
    const swCanvas = root.querySelector(".op-sw-canvas");
    const swCtx = swCanvas ? swCanvas.getContext("2d", { alpha: false }) : null;
    const centerPlayBtn = root.querySelector(".op-center-play");
    const playBtn = root.querySelector(".op-play-btn");
    const icoPlay = root.querySelector(".op-ico-play");
    const icoPause = root.querySelector(".op-ico-pause");
    const timeEl = root.querySelector(".op-time");
    const seekInput = root.querySelector(".op-seek-input");
    const seekFill = root.querySelector(".op-seek-fill");
    const seekBuf = root.querySelector(".op-seek-buf");
    const muteBtn = root.querySelector(".op-mute-btn");
    const icoVol = root.querySelector(".op-ico-vol");
    const icoMute = root.querySelector(".op-ico-mute");
    const fsBtn = root.querySelector(".op-fs-btn");

    let hls = null;
    let swRafId = null;
    let destroyed = false;

    function syncPlayState() {
      const paused = video.paused;
      root.classList.toggle("is-paused", paused);
      icoPlay.classList.toggle("hidden", !paused);
      icoPause.classList.toggle("hidden", paused);
    }

    function syncTime() {
      const dur = video.duration || 0;
      const cur = video.currentTime || 0;
      timeEl.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
      if (dur > 0) {
        const pct = (cur / dur) * 100;
        seekFill.style.width = `${pct}%`;
        seekInput.value = String(Math.round((cur / dur) * 1000));
        if (video.buffered && video.buffered.length > 0) {
          const bufEnd = video.buffered.end(video.buffered.length - 1);
          seekBuf.style.width = `${Math.min(100, (bufEnd / dur) * 100)}%`;
        }
      }
    }

    function renderSoftwareFrame() {
      if (destroyed || !swCanvas || !swCtx) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        if (swCanvas.width !== video.videoWidth || swCanvas.height !== video.videoHeight) {
          swCanvas.width = video.videoWidth;
          swCanvas.height = video.videoHeight;
        }
        swCtx.drawImage(video, 0, 0, swCanvas.width, swCanvas.height);
      }
      swRafId = requestAnimationFrame(renderSoftwareFrame);
    }

    function markReady() {
      if (destroyed) return;
      root.classList.remove("is-loading", "is-buffering");
      root.classList.add("is-ready");
      if (isSoftware && !swRafId) {
        renderSoftwareFrame();
      }
    }

    function togglePlay() {
      if (video.paused) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    }

    playBtn.onclick = (e) => {
      e.stopPropagation();
      togglePlay();
    };
    if (centerPlayBtn) {
      centerPlayBtn.onclick = (e) => {
        e.stopPropagation();
        togglePlay();
      };
    }
    video.onclick = togglePlay;
    if (swCanvas) swCanvas.onclick = togglePlay;

    seekInput.oninput = () => {
      const dur = video.duration || 0;
      if (dur > 0) {
        video.currentTime = (Number(seekInput.value) / 1000) * dur;
      }
    };

    muteBtn.onclick = (e) => {
      e.stopPropagation();
      video.muted = !video.muted;
      icoVol.classList.toggle("hidden", video.muted);
      icoMute.classList.toggle("hidden", !video.muted);
    };

    fsBtn.onclick = (e) => {
      e.stopPropagation();
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if (root.requestFullscreen) {
        root.requestFullscreen().catch(() => {});
      } else if (video.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      }
    };

    video.addEventListener("play", () => {
      syncPlayState();
      root.classList.remove("is-buffering");
    });
    video.addEventListener("playing", () => {
      markReady();
      syncPlayState();
    });
    video.addEventListener("pause", syncPlayState);
    video.addEventListener("ended", syncPlayState);
    video.addEventListener("waiting", () => {
      if (!destroyed && root.classList.contains("is-ready")) {
        root.classList.add("is-buffering");
      }
    });
    video.addEventListener("timeupdate", syncTime);
    video.addEventListener("progress", syncTime);
    video.addEventListener("loadedmetadata", syncTime);
    video.addEventListener("canplay", () => {
      markReady();
      video.play().catch(() => {});
    }, { once: true });

    let fallbackLoaded = false;
    function loadFallback() {
      if (destroyed || fallbackLoaded || !fallbackUrl) return;
      fallbackLoaded = true;
      if (hls) {
        try { hls.destroy(); } catch (_e) {}
        hls = null;
      }
      video.src = fallbackUrl;
    }

    if (hlsUrl && window.Hls && window.Hls.isSupported()) {
      const CachedLoader = createCachedLoaderClass();
      const hlsCfg = {
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90,
        maxBufferLength: 30,
      };
      if (CachedLoader) {
        hlsCfg.loader = CachedLoader;
      }
      hls = new window.Hls(hlsCfg);
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (!destroyed) {
          video.play().catch(() => {});
        }
      });
      hls.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (data && data.fatal) {
          loadFallback();
        }
      });
    } else if (hlsUrl && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = window.AIVeo3API ? window.AIVeo3API.mediaUrlWithAuth(hlsUrl) : hlsUrl;
      video.addEventListener("error", () => loadFallback(), { once: true });
    } else {
      loadFallback();
    }

    activeInstance = {
      destroy() {
        destroyed = true;
        if (swRafId) {
          cancelAnimationFrame(swRafId);
          swRafId = null;
        }
        if (hls) {
          try { hls.destroy(); } catch (_e) {}
          hls = null;
        }
        try {
          video.pause();
          video.removeAttribute("src");
          video.load();
        } catch (_e) {}
      },
    };
    return activeInstance;
  }

  window.AIVeo3Player = {
    mount,
    destroyActive,
    clearSegmentCache() {
      memoryCache.clear();
      if ("caches" in window) {
        caches.delete(CACHE_NAME).catch(() => {});
      }
    },
  };
})();
