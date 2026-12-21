/* AIVeo3 Studio v2.3.1 — Portal-Based Stitch Glass Dropdown & Modern UI Controls */

(function () {
  let activeWrap = null;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cleanupOrphanedMenus() {
    document.querySelectorAll(".glass-select-portal").forEach((menu) => {
      if (!menu._ownerWrap || !document.body.contains(menu._ownerWrap)) {
        menu.remove();
      }
    });
  }

  function positionPortalMenu(wrap, trigger, menu, preferredDir) {
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const gap = 8;

    menu.style.visibility = "hidden";
    menu.classList.remove("hidden");
    menu.style.maxHeight = "260px";

    const menuWidth = Math.min(Math.max(rect.width, 180), Math.min(360, vw - margin * 2));
    menu.style.width = `${menuWidth}px`;

    const measuredH = Math.min(menu.scrollHeight || 220, 260);
    const spaceAbove = rect.top - margin - gap;
    const spaceBelow = vh - rect.bottom - margin - gap;

    let dropDir = preferredDir || "down";
    if (dropDir === "up") {
      if (spaceAbove < Math.min(measuredH, 140) && spaceBelow > spaceAbove) {
        dropDir = "down";
      }
    } else if (spaceBelow < Math.min(measuredH, 160) && spaceAbove > spaceBelow) {
      dropDir = "up";
    }

    const avail = dropDir === "up" ? Math.max(110, spaceAbove) : Math.max(110, spaceBelow);
    const finalH = Math.min(measuredH, avail, 260);
    menu.style.maxHeight = `${Math.floor(avail)}px`;

    let left = rect.left;
    if (left + menuWidth > vw - margin) {
      left = Math.max(margin, rect.right - menuWidth);
    }
    if (left < margin) left = margin;

    let top;
    if (dropDir === "up") {
      top = Math.max(margin, rect.top - gap - finalH);
    } else {
      top = Math.min(vh - margin - finalH, rect.bottom + gap);
    }

    menu.dataset.drop = dropDir;
    wrap.dataset.drop = dropDir;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = "visible";
  }

  function closeAllSelects(exceptWrap) {
    document.querySelectorAll('.glass-select-wrap[data-open="true"]').forEach((wrap) => {
      if (wrap === exceptWrap) return;
      wrap.removeAttribute("data-open");
      const btn = wrap.querySelector(".glass-select-trigger");
      const menu = wrap._portalMenu;
      if (btn) btn.setAttribute("aria-expanded", "false");
      if (menu) menu.classList.add("hidden");
    });
    if (!exceptWrap) activeWrap = null;
    cleanupOrphanedMenus();
  }

  function renderSelectOptions(selectEl, wrap) {
    const valEl = wrap.querySelector(".glass-select-value");
    const menu = wrap._portalMenu;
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

  function upgradeOneSelect(selectEl) {
    if (!selectEl || selectEl.tagName !== "SELECT") return;
    if (selectEl.dataset.glassUpgraded === "1") {
      const existingWrap = selectEl.closest(".glass-select-wrap");
      if (existingWrap) renderSelectOptions(selectEl, existingWrap);
      return;
    }

    cleanupOrphanedMenus();
    selectEl.dataset.glassUpgraded = "1";
    const wrap = document.createElement("div");
    wrap.className = "glass-select-wrap";
    if (selectEl.classList.contains("compact-select")) {
      wrap.classList.add("compact");
    }
    if (selectEl.style.width) {
      wrap.style.width = selectEl.style.width;
    }

    const preferredDir =
      selectEl.dataset.drop ||
      (selectEl.closest("#morph-composer") ? "up" : "down");
    wrap.dataset.drop = preferredDir;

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

    // Portal menu to document.body so parent overflow/clip never obscures it
    const menu = document.createElement("div");
    menu.className = "glass-select-menu glass-select-portal hidden";
    menu.setAttribute("role", "listbox");
    menu._ownerWrap = wrap;
    menu.addEventListener("mousedown", (e) => e.stopPropagation());
    menu.addEventListener("click", (e) => e.stopPropagation());
    document.body.appendChild(menu);

    wrap._portalMenu = menu;
    wrap._preferredDir = preferredDir;
    wrap.appendChild(trigger);

    renderSelectOptions(selectEl, wrap);

    trigger.onclick = (e) => {
      e.stopPropagation();
      const isOpen = wrap.getAttribute("data-open") === "true";
      closeAllSelects(isOpen ? null : wrap);
      if (!isOpen) {
        renderSelectOptions(selectEl, wrap);
        positionPortalMenu(wrap, trigger, menu, preferredDir);
        wrap.setAttribute("data-open", "true");
        trigger.setAttribute("aria-expanded", "true");
        activeWrap = wrap;
      } else {
        wrap.removeAttribute("data-open");
        trigger.setAttribute("aria-expanded", "false");
        menu.classList.add("hidden");
        activeWrap = null;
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

    selectEl.addEventListener("change", () => renderSelectOptions(selectEl, wrap));
  }

  function repositionActiveMenu() {
    if (!activeWrap) return;
    if (!document.body.contains(activeWrap)) {
      closeAllSelects();
      return;
    }
    const trigger = activeWrap.querySelector(".glass-select-trigger");
    const menu = activeWrap._portalMenu;
    if (trigger && menu && !menu.classList.contains("hidden")) {
      positionPortalMenu(activeWrap, trigger, menu, activeWrap._preferredDir);
    }
  }

  function upgradeSelects(root = document) {
    if (!root || !root.querySelectorAll) return;
    cleanupOrphanedMenus();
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
  window.addEventListener("resize", repositionActiveMenu, { passive: true });
  window.addEventListener(
    "scroll",
    (e) => {
      if (activeWrap && activeWrap._portalMenu && e.target === activeWrap._portalMenu) return;
      repositionActiveMenu();
    },
    { passive: true, capture: true }
  );

  window.AIVeo3UI = {
    upgradeSelects,
    syncSelect,
    closeAllSelects,
  };
})();
