/* High-performance GPU-composited volumetric ray-traced lighting & specular card refraction */

(function () {
  const ECO_KEY = "aiveo3_eco_mode";
  let ecoMode = localStorage.getItem(ECO_KEY) === "1";
  let rafId = null;
  let lastX = -999;
  let lastY = -999;

  function applyEcoState() {
    document.body.classList.toggle("eco-mode", ecoMode);
    const label = document.getElementById("eco-mode-label");
    if (label) {
      label.textContent = ecoMode ? "✦ 光追特效：省电" : "✦ 光追特效：标准";
    }
  }

  function updateFrame() {
    rafId = null;
    if (ecoMode) return;
    const orb = document.getElementById("rtCursorGlow");
    if (orb) {
      orb.style.transform = `translate3d(${lastX - 230}px, ${lastY - 230}px, 0)`;
    }
  }

  function onPointerMove(e) {
    if (ecoMode) return;
    lastX = e.clientX;
    lastY = e.clientY;
    if (!rafId) {
      rafId = window.requestAnimationFrame(updateFrame);
    }
    const card = e.target && e.target.closest ? e.target.closest(".glass-card") : null;
    if (card) {
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${Math.round(e.clientX - rect.left)}px`);
      card.style.setProperty("--my", `${Math.round(e.clientY - rect.top)}px`);
    }
  }

  window.AIVeo3Raytrace = {
    init() {
      applyEcoState();
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      const btn = document.getElementById("eco-mode-btn");
      if (btn) {
        btn.addEventListener("click", () => {
          ecoMode = !ecoMode;
          localStorage.setItem(ECO_KEY, ecoMode ? "1" : "0");
          applyEcoState();
        });
      }
    },
  };
})();
