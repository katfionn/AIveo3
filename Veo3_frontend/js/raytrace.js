/* High-performance GPU-composited volumetric ray-traced lighting (touch-aware & Eco toggle) */

(function () {
  const ECO_KEY = "aiveo3_eco_mode";
  const isTouch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  let ecoMode = localStorage.getItem(ECO_KEY) === "1";
  let rafId = null;
  let lastX = -999;
  let lastY = -999;

  function applyEcoState() {
    document.body.classList.toggle("eco-mode", ecoMode);
    const label = document.getElementById("eco-mode-label");
    if (label) {
      label.textContent = ecoMode ? "✧ 光追特效：省电" : "✧ 光追特效：标准";
    }
    const drawerBtn = document.getElementById("drawer-eco-btn");
    if (drawerBtn) {
      drawerBtn.textContent = ecoMode ? "✧ 省电" : "✧ 标准";
    }
  }

  function toggleEco() {
    ecoMode = !ecoMode;
    localStorage.setItem(ECO_KEY, ecoMode ? "1" : "0");
    applyEcoState();
  }

  function updateFrame() {
    rafId = null;
    if (ecoMode || isTouch) return;
    const orb = document.getElementById("rtCursorGlow");
    if (orb) {
      orb.style.transform = `translate3d(${lastX - 220}px, ${lastY - 220}px, 0)`;
    }
  }

  function onPointerMove(e) {
    if (ecoMode || isTouch) return;
    lastX = e.clientX;
    lastY = e.clientY;
    if (!rafId) {
      rafId = window.requestAnimationFrame(updateFrame);
    }
  }

  window.AIVeo3Raytrace = {
    init() {
      applyEcoState();
      if (!isTouch) {
        window.addEventListener("pointermove", onPointerMove, { passive: true });
      } else {
        const orb = document.getElementById("rtCursorGlow");
        if (orb) orb.style.display = "none";
      }
      ["eco-mode-btn", "drawer-eco-btn"].forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener("click", toggleEco);
      });
    },
    toggleEco,
  };
})();
