/* Application bootstrap, login state machine, and Studio/Admin view routing */

(function () {
  const { request, setToken, toast } = window.AIVeo3API;
  let currentUser = null;

  function showLogin() {
    document.getElementById("login-view").classList.remove("hidden");
    document.getElementById("app-shell").classList.add("hidden");
  }

  function showApp(user, siteName) {
    currentUser = user;
    document.getElementById("login-view").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    document.getElementById("site-title").textContent = siteName || "AIVeo3 Studio";
    document.getElementById("user-display-name").textContent = user.display_name || user.username;
    document.getElementById("user-avatar").textContent = (user.username || "U")[0].toUpperCase();
    document.getElementById("user-role-badge").textContent = user.role === "admin" ? "管理员" : "创作者";

    const adminNavBtn = document.getElementById("nav-admin-btn");
    if (user.role === "admin") {
      adminNavBtn.classList.remove("hidden");
    } else {
      adminNavBtn.classList.add("hidden");
    }
    switchView("studio");
  }

  function switchView(view) {
    const isAdmin = view === "admin" && currentUser && currentUser.role === "admin";
    document.getElementById("studio-view").classList.toggle("hidden", isAdmin);
    document.getElementById("admin-view").classList.toggle("hidden", !isAdmin);
    document.getElementById("nav-studio-btn").classList.toggle("active", !isAdmin);
    document.getElementById("nav-admin-btn").classList.toggle("active", isAdmin);

    if (isAdmin) {
      window.AIVeo3Admin.switchTab("overview");
    }
  }

  async function bootstrap() {
    window.AIVeo3Raytrace.init();
    window.AIVeo3Admin.init();

    document.getElementById("nav-studio-btn").onclick = () => switchView("studio");
    document.getElementById("nav-admin-btn").onclick = () => switchView("admin");
    document.getElementById("logout-btn").onclick = async () => {
      try {
        await request("/api/auth/logout", { method: "POST" });
      } catch (_e) {}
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

    // Try auto-login if token or cookie exists
    try {
      const me = await request("/api/auth/me");
      showApp(me.user, me.site_name);
      await window.AIVeo3Studio.init();
    } catch (_err) {
      showLogin();
    }
  }

  window.AIVeo3Main = {
    handleUnauthorized() {
      setToken("");
      showLogin();
    },
  };

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
