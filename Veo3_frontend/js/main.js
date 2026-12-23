/* Application bootstrap, PWA registration/install prompt, morphing top bar, and zero-flash view routing */

(function () {
  const { request, setToken, toast, invalidateCache } = window.AIVeo3API;
  let currentUser = null;
  let currentView = "studio";
  let deferredInstallPrompt = null;
  let scrollRaf = null;

  function registerPWA() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    }
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const btn = document.getElementById("pwa-install-btn");
      if (btn) btn.classList.remove("hidden");
      const aospBtn = document.getElementById("aosp-pwa-install-row");
      if (aospBtn) aospBtn.classList.remove("hidden");
    });
    const installBtn = document.getElementById("pwa-install-btn");
    if (installBtn) {
      installBtn.onclick = () => triggerPwaInstall();
    }
  }

  async function triggerPwaInstall() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    const btn = document.getElementById("pwa-install-btn");
    if (btn) btn.classList.add("hidden");
    const aospBtn = document.getElementById("aosp-pwa-install-row");
    if (aospBtn) aospBtn.classList.add("hidden");
    closeDropdown();
  }

  function syncTopBar() {
    const bar = document.getElementById("top-glass-bar");
    const brand = document.getElementById("top-bar-brand");
    const scrolledTitle = document.getElementById("top-bar-scrolled-title");
    const topSplitPill = document.getElementById("top-split-pill");
    const mobileNewBtn = document.getElementById("mobile-new-session-btn");
    const scrolled = window.scrollY > 56;

    if (bar) bar.classList.toggle("scrolled", scrolled);

    if (currentView === "studio") {
      if (brand) brand.classList.toggle("hidden", scrolled);
      if (scrolledTitle) scrolledTitle.classList.toggle("hidden", !scrolled);
      // Hide top-bar "+ 新会话 | 历史" when at top (where waterfall header already shows title & controls)
      if (topSplitPill) topSplitPill.classList.toggle("top-pill-hidden", !scrolled);
      if (mobileNewBtn) mobileNewBtn.classList.toggle("top-pill-hidden", !scrolled);
    } else {
      if (brand) brand.classList.remove("hidden");
      if (scrolledTitle) scrolledTitle.classList.add("hidden");
      if (topSplitPill) topSplitPill.classList.remove("top-pill-hidden");
      if (mobileNewBtn) mobileNewBtn.classList.remove("top-pill-hidden");
    }
  }

  function initMorphingTopBar() {
    const updateBar = () => {
      scrollRaf = null;
      syncTopBar();
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!scrollRaf) scrollRaf = window.requestAnimationFrame(updateBar);
      },
      { passive: true }
    );
    syncTopBar();
  }

  function closeDropdown() {
    const dd = document.getElementById("account-dropdown");
    const btn = document.getElementById("account-menu-btn");
    if (dd) dd.classList.add("hidden");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function showLogin() {
    document.getElementById("login-view").classList.remove("hidden");
    document.getElementById("app-shell").classList.add("hidden");
  }

  function showApp(user, siteName) {
    currentUser = user;
    document.getElementById("login-view").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    document.getElementById("site-title").textContent = siteName || "AIVeo3 Studio";

    const displayName = user.display_name || user.username;
    const roleText = user.role === "admin" ? "管理员" : "创作者";
    document.getElementById("user-display-name").textContent = displayName;
    document.getElementById("user-avatar").textContent = (user.username || "U")[0].toUpperCase();
    document.getElementById("user-role-badge").textContent = roleText;
    document.getElementById("dd-user-name").textContent = displayName;
    document.getElementById("dd-user-role").textContent = roleText;

    const isAdmin = user.role === "admin";
    document.getElementById("nav-admin-btn").classList.toggle("hidden", !isAdmin);
    document.getElementById("drawer-admin-btn").classList.toggle("hidden", !isAdmin);
    switchView("studio");
  }

  function animateViewEnter(el) {
    if (!el) return;
    el.classList.remove("view-entering");
    requestAnimationFrame(() => {
      el.classList.add("view-entering");
    });
  }

  function switchView(view) {
    if (view === "admin" && (!currentUser || currentUser.role !== "admin")) {
      view = "studio";
    }
    const prevView = currentView;
    currentView = view;
    closeDropdown();
    if (window.AIVeo3UI && window.AIVeo3UI.closeAllSelects) {
      window.AIVeo3UI.closeAllSelects();
    }
    if (window.AIVeo3Studio) {
      if (window.AIVeo3Studio.closeDrawer) window.AIVeo3Studio.closeDrawer();
      if (window.AIVeo3Studio.closeHistoryModal) window.AIVeo3Studio.closeHistoryModal();
      if (window.AIVeo3Studio.closeComposerPopovers) window.AIVeo3Studio.closeComposerPopovers();
    }

    const studioEl = document.getElementById("studio-view");
    const portfolioEl = document.getElementById("portfolio-view");
    const adminEl = document.getElementById("admin-view");
    const composerDock = document.getElementById("morph-composer");
    const scrollLatestBtn = document.getElementById("scroll-latest-btn");

    // Zero-blank-flash direct DOM toggle
    studioEl.classList.toggle("hidden", view !== "studio");
    portfolioEl.classList.toggle("hidden", view !== "portfolio");
    adminEl.classList.toggle("hidden", view !== "admin");
    if (composerDock) composerDock.classList.toggle("hidden", view !== "studio");
    if (scrollLatestBtn && view !== "studio") scrollLatestBtn.classList.add("hidden");

    if (prevView !== view) {
      animateViewEnter(view === "studio" ? studioEl : view === "portfolio" ? portfolioEl : adminEl);
    }
    syncTopBar();

    if (view === "portfolio") {
      window.AIVeo3Studio.loadPortfolio();
      window.scrollTo({ top: 0, behavior: "instant" });
      syncTopBar();
    } else if (view === "admin") {
      window.AIVeo3Admin.open();
      window.scrollTo({ top: 0, behavior: "instant" });
      syncTopBar();
    } else if (view === "studio") {
      if (window.AIVeo3Studio && window.AIVeo3Studio.scrollToLatest) {
        window.AIVeo3Studio.scrollToLatest("instant");
      }
      requestAnimationFrame(syncTopBar);
    }
  }

  function openLogoutModal() {
    closeDropdown();
    document.getElementById("logout-modal").classList.remove("hidden");
  }

  function closeLogoutModal() {
    document.getElementById("logout-modal").classList.add("hidden");
  }

  async function bootstrap() {
    registerPWA();
    initMorphingTopBar();
    window.AIVeo3Raytrace.init();
    window.AIVeo3Admin.init();

    // Account dropdown
    const menuBtn = document.getElementById("account-menu-btn");
    menuBtn.onclick = (e) => {
      e.stopPropagation();
      const dd = document.getElementById("account-dropdown");
      const open = dd.classList.toggle("hidden");
      menuBtn.setAttribute("aria-expanded", String(!open));
    };
    document.addEventListener("click", (e) => {
      const wrap = document.getElementById("account-menu-wrap");
      if (wrap && !wrap.contains(e.target)) closeDropdown();
    });

    // Navigation bindings
    document.getElementById("nav-studio-btn").onclick = () => switchView("studio");
    document.getElementById("nav-portfolio-btn").onclick = () => switchView("portfolio");
    document.getElementById("header-portfolio-btn").onclick = () => switchView("portfolio");
    document.getElementById("drawer-portfolio-btn").onclick = () => switchView("portfolio");
    document.getElementById("portfolio-back-btn").onclick = () => switchView("studio");
    document.getElementById("nav-admin-btn").onclick = () => switchView("admin");
    document.getElementById("drawer-admin-btn").onclick = () => switchView("admin");
    document.getElementById("admin-back-studio-btn").onclick = () => switchView("studio");

    // Global Logout Confirmation Modal
    document.getElementById("logout-btn").onclick = openLogoutModal;
    document.getElementById("logout-cancel-btn").onclick = closeLogoutModal;
    document.getElementById("logout-cancel-x").onclick = closeLogoutModal;
    document.getElementById("logout-modal").onclick = (e) => {
      if (e.target.id === "logout-modal") closeLogoutModal();
    };
    document.getElementById("logout-confirm-btn").onclick = async () => {
      closeLogoutModal();
      try {
        await request("/api/auth/logout", { method: "POST" });
      } catch (_e) {}
      invalidateCache();
      setToken("");
      showLogin();
    };

    document.getElementById("login-form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("login-submit-btn");
      btn.disabled = true;
      btn.textContent = "登录中...";
      try {
        const res = await request("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({
            username: document.getElementById("login-username").value.trim(),
            password: document.getElementById("login-password").value,
          }),
        });
        invalidateCache();
        setToken(res.token);
        showApp(res.user, "AIVeo3 Studio");
        await window.AIVeo3Studio.init();
        toast(`欢迎回来，${res.user.display_name || res.user.username}`);
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = "登录工作台";
      }
    };

    try {
      const me = await request("/api/auth/me");
      showApp(me.user, me.site_name);
      await window.AIVeo3Studio.init();
    } catch (_err) {
      showLogin();
    }
  }

  window.AIVeo3Main = {
    switchView,
    syncTopBar,
    triggerPwaInstall,
    handleUnauthorized() {
      invalidateCache();
      setToken("");
      showLogin();
    },
  };

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
