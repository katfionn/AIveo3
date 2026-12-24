/* AIVeo3 v2.6.2 — Multi-image reference upload & @ mention placeholder enhancer */
(() => {
  const MAX_EXTRA_REFS = 8;
  let extraRefs = [];
  let stripObserver = null;
  let formObserver = null;
  let isInjecting = false;

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function enhancePlaceholder() {
    const ta = document.querySelector('#mode-form-fields textarea[name="prompt"]');
    if (!ta) return;
    const ph = ta.getAttribute("placeholder") || "";
    if (ph && !ph.includes("@")) {
      const clean = ph.replace(/\.\.\.$/, "");
      ta.setAttribute("placeholder", `${clean}（输入 @ 可引用历史素材）...`);
    }
  }

  function isBusinessTemplateStrip(strip) {
    return Boolean(strip.querySelector('[data-slot-wrap="product_image_id"]'));
  }

  function renderMultiRefIntoStrip() {
    const strip = document.getElementById("composer-media-strip");
    if (!strip || isInjecting) return;
    if (isBusinessTemplateStrip(strip)) return;

    isInjecting = true;
    if (stripObserver) stripObserver.disconnect();
    try {
      // Remove previously injected multi-ref nodes before re-rendering
      strip.querySelectorAll(".v262-multi-ref-node").forEach((el) => el.remove());

      const api = window.AIVeo3API;
      if (!api) return;

      const frag = document.createElement("template");
      const chipsHtml = extraRefs
        .map((media, idx) => {
          const thumb = media.thumb_url || media.file_url || "";
          const imgHtml = thumb
            ? `<img src="${api.mediaUrlWithAuth(thumb)}" alt="ref" />`
            : `<span class="media-slot-plus">${idx + 1}</span>`;
          return `
            <div class="media-slot-wrap v262-multi-ref-node" data-v262-ref-idx="${idx}">
              <div class="media-slot-chip has-file" title="${esc(media.filename || `参考图 ${idx + 1}`)}">
                <span class="media-slot-preview">${imgHtml}</span>
                <span class="media-slot-label">${esc(media.filename || `参考图 ${idx + 1}`)}</span>
              </div>
              <button type="button" class="media-slot-clear v262-rm-ref" data-rm-idx="${idx}" title="移除参考图" aria-label="移除参考图">&times;</button>
            </div>
          `;
        })
        .join("");

      const addLabel = extraRefs.length
        ? `多图参考 (${extraRefs.length}/${MAX_EXTRA_REFS})`
        : "上传参考图";
      const addHtml =
        extraRefs.length < MAX_EXTRA_REFS
          ? `
            <div class="media-slot-wrap v262-multi-ref-node">
              <label class="media-slot-chip" title="支持一次选择多张参考图片">
                <input type="file" accept="image/*" multiple class="hidden v262-multi-ref-input" />
                <span class="media-slot-preview"><span class="media-slot-plus">+</span></span>
                <span class="media-slot-label">${esc(addLabel)}</span>
              </label>
            </div>
          `
          : "";

      frag.innerHTML = chipsHtml + addHtml;
      const tipEl = strip.querySelector(".composer-strip-tip");
      if (tipEl) {
        strip.insertBefore(frag.content, tipEl);
        if (extraRefs.length > 0) tipEl.style.display = "none";
        else tipEl.style.display = "";
      } else {
        const brushBtn = strip.querySelector("#open-brush-editor-btn");
        if (brushBtn) strip.insertBefore(frag.content, brushBtn);
        else strip.appendChild(frag.content);
      }

      // Bind multi-file input
      const inp = strip.querySelector(".v262-multi-ref-input");
      if (inp) {
        inp.onchange = async (e) => {
          const files = Array.from(e.target.files || []);
          if (!files.length) return;
          if (api.requireNonGuest && !api.requireNonGuest("上传参考素材")) {
            e.target.value = "";
            return;
          }
          const remain = Math.max(0, MAX_EXTRA_REFS - extraRefs.length);
          if (remain <= 0) {
            api.toast(`最多可附加 ${MAX_EXTRA_REFS} 张参考图`, true);
            e.target.value = "";
            return;
          }
          const batch = files.slice(0, remain);
          const lbl = inp.closest(".media-slot-chip")?.querySelector(".media-slot-label");
          if (lbl) lbl.textContent = `上传中 (${batch.length})...`;
          let okCount = 0;
          for (const file of batch) {
            try {
              const media = await api.uploadFile(file, "");
              if (media && media.id) {
                extraRefs.push(media);
                okCount++;
              }
            } catch (err) {
              api.toast(err.message || "部分图片上传失败", true);
            }
          }
          e.target.value = "";
          renderMultiRefIntoStrip();
          if (okCount > 0) api.toast(`已上传 ${okCount} 张参考图`);
        };
      }

      // Bind individual remove buttons
      strip.querySelectorAll(".v262-rm-ref").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.rmIdx || "-1", 10);
          if (idx >= 0 && idx < extraRefs.length) {
            extraRefs.splice(idx, 1);
            renderMultiRefIntoStrip();
          }
        };
      });
    } finally {
      isInjecting = false;
      if (stripObserver && strip) {
        stripObserver.observe(strip, { childList: true });
      }
    }
  }

  function wrapGenerateRequest() {
    const api = window.AIVeo3API;
    if (!api || typeof api.request !== "function" || api.__v262Wrapped) return;
    const origRequest = api.request;
    api.request = async function (path, options = {}) {
      if (
        path === "/api/generate" &&
        options &&
        String(options.method || "GET").toUpperCase() === "POST" &&
        typeof options.body === "string" &&
        extraRefs.length > 0
      ) {
        try {
          const payload = JSON.parse(options.body);
          if (!Array.isArray(payload.reference_media_ids)) {
            payload.reference_media_ids = [];
          }
          if (payload.mode === "image_edit" && !payload.source_media_id) {
            payload.source_media_id = extraRefs[0].id;
            extraRefs.slice(1).forEach((m) => {
              if (m.id && !payload.reference_media_ids.includes(m.id)) {
                payload.reference_media_ids.push(m.id);
              }
            });
          } else {
            extraRefs.forEach((m) => {
              if (m.id && !payload.reference_media_ids.includes(m.id)) {
                payload.reference_media_ids.push(m.id);
              }
            });
          }
          const patchedOpts = Object.assign({}, options, { body: JSON.stringify(payload) });
          const res = await origRequest.call(this, path, patchedOpts);
          extraRefs = [];
          renderMultiRefIntoStrip();
          return res;
        } catch (_e) {
          // Fallback to original request if body isn't JSON
        }
      }
      return origRequest.call(this, path, options);
    };
    api.__v262Wrapped = true;
  }

  let inited = false;
  function init() {
    if (inited) return;
    inited = true;
    wrapGenerateRequest();
    const strip = document.getElementById("composer-media-strip");
    if (strip) {
      stripObserver = new MutationObserver(() => {
        if (!isInjecting) renderMultiRefIntoStrip();
      });
      stripObserver.observe(strip, { childList: true });
      renderMultiRefIntoStrip();
    }
    const fields = document.getElementById("mode-form-fields");
    if (fields) {
      formObserver = new MutationObserver(() => enhancePlaceholder());
      formObserver.observe(fields, { childList: true, subtree: true });
      enhancePlaceholder();
    }
  }

  if (document.getElementById("composer-media-strip") || document.getElementById("mode-form-fields")) {
    init();
  } else {
    document.addEventListener("DOMContentLoaded", init, { once: true });
    window.addEventListener("load", init, { once: true });
  }
})();
