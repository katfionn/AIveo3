/* AIVeo3 Studio v2.3 — Stitch Custom Glass Dropdown & Modern UI Controls */

(function () {
  function closeAllSelects(exceptWrap) {
    document.querySelectorAll('.glass-select-wrap[data-open="true"]').forEach((wrap) => {
      if (wrap === exceptWrap) return;
      wrap.removeAttribute("data-open");
      const btn = wrap.querySelector(".glass-select-trigger");
      const menu = wrap.querySelector(".glass-select-menu");
      if (btn) btn.setAttribute("aria-expanded", "false");
      if (menu) menu.classList.add("hidden");
    });
  }

  function renderSelectOptions(selectEl, wrap) {
    const valEl = wrap.querySelector(".glass-select-value");
    const menu = wrap.querySelector(".glass-select-menu");
    const btn = wrap.querySelector(".glass-select-trigger");
    if (!valEl || !menu || !btn) return;

    const options = Array.from(selectEl.options || []);
    const selectedOpt = options[selectEl.selectedIndex] || options[0];
    valEl.textContent = selectedOpt ? selectedOpt.textContent : "请选择";
    btn.disabled = !!selectEl.disabled;

    menu.innerHTML = "";
    options.forEach((opt) => {
      const active = opt.value === selectEl.value && opt.selected;
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(active));
      item.className = `glass-select-opt${active ? " active" : ""}`;
      item.disabled = !!opt.disabled;
      item.innerHTML = `
        <span class="glass-select-opt-label">${escapeHtml(opt.textContent)}</span>
        ${active ? '<span class="glass-select-check" aria-hidden="true">✓</span>' : ""}
      `;
      item.onclick = (e) => {
        e.stopPropagation();
        if (opt.disabled) return;
        const changed = selectEl.value !== opt.value;
        selectEl.value = opt.value;
        renderSelectOptions(selectEl, wrap);
        closeAllSelects();
        btn.focus();
        if (changed) {
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        }
      };
      menu.appendChild(item);
    });
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function upgradeOneSelect(selectEl) {
    if (!selectEl || selectEl.tagName !== "SELECT") return;
    if (selectEl.dataset.glassUpgraded === "1") {
      const existingWrap = selectEl.closest(".glass-select-wrap");
      if (existingWrap) renderSelectOptions(selectEl, existingWrap);
      return;
    }

    selectEl.dataset.glassUpgraded = "1";
    const wrap = document.createElement("div");
    wrap.className = "glass-select-wrap";
    if (selectEl.classList.contains("compact-select")) {
      wrap.classList.add("compact");
    }
    if (selectEl.style.width) {
      wrap.style.width = selectEl.style.width;
    }

    const dropDir =
      selectEl.dataset.drop ||
      (selectEl.closest("#morph-composer") ? "up" : "down");
    wrap.dataset.drop = dropDir;

    const parent = selectEl.parentNode;
    parent.insertBefore(wrap, selectEl);
    wrap.appendChild(selectEl);
    selectEl.classList.add("glass-select-native-hidden");
    selectEl.setAttribute("tabindex", "-1");
    selectEl.setAttribute("aria-hidden", "true");

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "glass-select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    if (selectEl.getAttribute("aria-label")) {
      trigger.setAttribute("aria-label", selectEl.getAttribute("aria-label"));
    }
    trigger.innerHTML = `
      <span class="glass-select-value"></span>
      <span class="glass-select-chevron" aria-hidden="true">▾</span>
    `;

    const menu = document.createElement("div");
    menu.className = "glass-select-menu hidden";
    menu.setAttribute("role", "listbox");

    wrap.appendChild(trigger);
    wrap.appendChild(menu);

    renderSelectOptions(selectEl, wrap);

    trigger.onclick = (e) => {
      e.stopPropagation();
      const isOpen = wrap.getAttribute("data-open") === "true";
      closeAllSelects(isOpen ? null : wrap);
      if (!isOpen) {
        renderSelectOptions(selectEl, wrap);
        // Smart viewport collision check for drop direction
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        if (dropDir === "up" || (spaceBelow < 220 && spaceAbove > spaceBelow)) {
          wrap.dataset.drop = "up";
        } else {
          wrap.dataset.drop = "down";
        }
        wrap.setAttribute("data-open", "true");
        trigger.setAttribute("aria-expanded", "true");
        menu.classList.remove("hidden");
      } else {
        wrap.removeAttribute("data-open");
        trigger.setAttribute("aria-expanded", "false");
        menu.classList.add("hidden");
      }
    };

    trigger.onkeydown = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const opts = Array.from(selectEl.options || []).filter((o) => !o.disabled);
        if (!opts.length) return;
        const idx = opts.findIndex((o) => o.value === selectEl.value);
        const nextIdx =
          e.key === "ArrowDown"
            ? (idx + 1) % opts.length
            : (idx - 1 + opts.length) % opts.length;
        selectEl.value = opts[nextIdx].value;
        renderSelectOptions(selectEl, wrap);
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (e.key === "Escape") {
        closeAllSelects();
      }
    };

    // Keep UI synced if native select changes programmatically
    selectEl.addEventListener("change", () => renderSelectOptions(selectEl, wrap));
  }

  function upgradeSelects(root = document) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("select.glass-select").forEach(upgradeOneSelect);
  }

  function syncSelect(selectEl) {
    if (!selectEl) return;
    if (selectEl.dataset.glassUpgraded === "1") {
      const wrap = selectEl.closest(".glass-select-wrap");
      if (wrap) renderSelectOptions(selectEl, wrap);
    } else {
      upgradeOneSelect(selectEl);
    }
  }

  document.addEventListener("click", () => closeAllSelects());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllSelects();
  });

  window.AIVeo3UI = {
    upgradeSelects,
    syncSelect,
    closeAllSelects,
  };
})();
