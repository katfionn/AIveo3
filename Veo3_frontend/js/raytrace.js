/* AIVeo3 Studio v2.3 — 8-Source Randomized Volumetric Ray-Traced Lighting & Specular Sheen
 * Standard Mode: 8 GPU-composited light sources randomly assigned across 4 physical behaviors:
 *   1) scatter       — 散射 (wide dispersed chromatic halo)
 *   2) diffuse       — 漫反射 (soft ambient glass-edge reflection wash)
 *   3) move-breathe  — 边移动边呼吸 (orbit drift + rhythmic intensity pulse)
 *   4) fixed-breathe — 固定位置呼吸 (anchored spatial bloom breathing)
 */

(function () {
  const ECO_KEY = "aiveo3_eco_mode";
  const isTouch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let ecoMode = localStorage.getItem(ECO_KEY) === "1";
  let rafId = null;
  let lastX = -999;
  let lastY = -999;
  let hoveredCard = null;
  let lightsBuilt = false;

  const LIGHT_TYPES = ["scatter", "diffuse", "move-breathe", "fixed-breathe"];

  // Harmonious Obsidian-Sapphire / Ice-Cyan / Deep-Indigo / Warm-Amber spectrum
  const PALETTES = [
    ["rgba(191, 219, 254, 0.36)", "rgba(59, 130, 246, 0.22)"],
    ["rgba(99, 102, 241, 0.34)", "rgba(37, 99, 235, 0.18)"],
    ["rgba(251, 191, 36, 0.24)", "rgba(217, 119, 6, 0.10)"],
    ["rgba(56, 189, 248, 0.30)", "rgba(59, 130, 246, 0.14)"],
    ["rgba(129, 140, 248, 0.30)", "rgba(79, 70, 229, 0.14)"],
    ["rgba(167, 139, 250, 0.26)", "rgba(99, 102, 241, 0.12)"],
    ["rgba(253, 186, 116, 0.22)", "rgba(245, 158, 11, 0.08)"],
    ["rgba(147, 197, 253, 0.32)", "rgba(37, 99, 235, 0.16)"],
  ];

  // 8 well-distributed anchor zones across the viewport so no corner feels dead
  const ANCHORS = [
    { x: 82, y: 6 },
    { x: 8, y: 22 },
    { x: 50, y: 92 },
    { x: 24, y: 74 },
    { x: 88, y: 58 },
    { x: 46, y: 14 },
    { x: 72, y: 84 },
    { x: 14, y: 52 },
  ];

  function randBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function buildEightLightSources() {
    const field = document.getElementById("rtLightField");
    if (!field || lightsBuilt) return;
    lightsBuilt = true;
    field.innerHTML = "";

    // Guarantee all 4 behaviors appear while randomizing the remaining 4 slots
    const assignedTypes = shuffle([
      ...LIGHT_TYPES,
      ...Array.from({ length: 4 }, () => LIGHT_TYPES[Math.floor(Math.random() * LIGHT_TYPES.length)]),
    ]);
    const shuffledPalettes = shuffle(PALETTES);

    for (let i = 0; i < 8; i++) {
      const type = assignedTypes[i];
      const [c1, c2] = shuffledPalettes[i % shuffledPalettes.length];
      const anchor = ANCHORS[i];
      const orb = document.createElement("div");
      orb.className = `rt-beam rt-orb rt-orb--${type}`;
      orb.dataset.lightType = type;

      const jitterX = randBetween(-7, 7);
      const jitterY = randBetween(-6, 6);
      const leftPct = Math.max(-8, Math.min(96, anchor.x + jitterX));
      const topPct = Math.max(-8, Math.min(96, anchor.y + jitterY));

      let width, height, gradient;
      if (type === "scatter") {
        // 散射: wide multi-ring dispersed luminous halo
        width = Math.round(randBetween(440, 620));
        height = Math.round(randBetween(420, 580));
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 34%, rgba(147,197,253,0.06) 62%, transparent 80%)`;
      } else if (type === "diffuse") {
        // 漫反射: broad soft elliptical ambient reflection wash
        width = Math.round(randBetween(560, 780));
        height = Math.round(randBetween(280, 420));
        gradient = `radial-gradient(ellipse at center, ${c1} 0%, ${c2} 48%, transparent 78%)`;
      } else if (type === "move-breathe") {
        // 边移动边呼吸: medium focused volumetric cone
        width = Math.round(randBetween(380, 540));
        height = Math.round(randBetween(380, 540));
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 40%, transparent 74%)`;
      } else {
        // 固定位置呼吸: anchored pulsing spotlight
        width = Math.round(randBetween(340, 500));
        height = Math.round(randBetween(340, 500));
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 42%, transparent 74%)`;
      }

      const dx1 = Math.round(randBetween(-95, 95));
      const dy1 = Math.round(randBetween(-75, 75));
      const dx2 = Math.round(randBetween(-95, 95));
      const dy2 = Math.round(randBetween(-75, 75));
      const dur = randBetween(11, 22).toFixed(1);
      const delay = (-randBetween(0, 14)).toFixed(1);

      orb.style.width = `${width}px`;
      orb.style.height = `${height}px`;
      orb.style.left = `${leftPct.toFixed(1)}%`;
      orb.style.top = `${topPct.toFixed(1)}%`;
      orb.style.background = gradient;
      orb.style.setProperty("--rt-dx1", `${dx1}px`);
      orb.style.setProperty("--rt-dy1", `${dy1}px`);
      orb.style.setProperty("--rt-dx2", `${dx2}px`);
      orb.style.setProperty("--rt-dy2", `${dy2}px`);
      orb.style.animationDuration = `${dur}s`;
      orb.style.animationDelay = `${delay}s`;

      field.appendChild(orb);
    }
  }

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
    const aospSub = document.getElementById("aosp-sub-eco");
    const aospPill = document.getElementById("aosp-eco-pill");
    if (aospSub) aospSub.textContent = ecoMode ? "省电模式（已降低光追采样与模糊开销）" : "标准模式（8 光源随机体积光场）";
    if (aospPill) aospPill.textContent = ecoMode ? "省电" : "标准";
  }

  function toggleEco() {
    ecoMode = !ecoMode;
    localStorage.setItem(ECO_KEY, ecoMode ? "1" : "0");
    applyEcoState();
  }

  function updateFrame() {
    rafId = null;
    if (ecoMode || isTouch || reducedMotion) return;
    const orb = document.getElementById("rtCursorGlow");
    if (orb) {
      orb.style.transform = `translate3d(${lastX - 230}px, ${lastY - 230}px, 0)`;
    }
    if (hoveredCard) {
      const rect = hoveredCard.getBoundingClientRect();
      hoveredCard.style.setProperty("--mx", `${(lastX - rect.left).toFixed(1)}px`);
      hoveredCard.style.setProperty("--my", `${(lastY - rect.top).toFixed(1)}px`);
    }
  }

  function onPointerMove(e) {
    if (ecoMode || isTouch || reducedMotion) return;
    lastX = e.clientX;
    lastY = e.clientY;
    hoveredCard = e.target && e.target.closest ? e.target.closest(".glass-card, .ai-media-card") : null;
    if (!rafId) {
      rafId = window.requestAnimationFrame(updateFrame);
    }
  }

  window.AIVeo3Raytrace = {
    init() {
      buildEightLightSources();
      applyEcoState();
      if (!isTouch && !reducedMotion) {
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
