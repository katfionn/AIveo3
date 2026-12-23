/* AIVeo3 Studio v2.4.0 — GPU-Optimized 8-Source Volumetric Breathing Light Field
 * Preserves all 8 luminous sources & 5 randomized physical behaviors while pre-feathering
 * gradients so GPU blur passes stay ultra-lightweight (zero compositor stalls or blank flashes).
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

  const LIGHT_TYPES = ["wander", "scatter-30", "diffuse-120", "fixed-breathe", "move-breathe"];

  // Luminous Obsidian-Sapphire / Ice-Cyan / Electric-Indigo / Warm-Gold spectrum
  const PALETTES = [
    ["rgba(191, 219, 254, 0.44)", "rgba(59, 130, 246, 0.24)"],
    ["rgba(129, 140, 248, 0.40)", "rgba(59, 130, 246, 0.20)"],
    ["rgba(253, 224, 71, 0.28)", "rgba(245, 158, 11, 0.12)"],
    ["rgba(56, 189, 248, 0.38)", "rgba(37, 99, 235, 0.19)"],
    ["rgba(165, 180, 252, 0.38)", "rgba(99, 102, 241, 0.18)"],
    ["rgba(196, 181, 253, 0.34)", "rgba(124, 58, 237, 0.16)"],
    ["rgba(253, 186, 116, 0.30)", "rgba(234, 88, 12, 0.12)"],
    ["rgba(147, 197, 253, 0.42)", "rgba(37, 99, 235, 0.22)"],
  ];

  const ANCHORS = [
    { x: 78, y: 6 },
    { x: 8, y: 18 },
    { x: 52, y: 86 },
    { x: 20, y: 72 },
    { x: 84, y: 54 },
    { x: 44, y: 12 },
    { x: 68, y: 80 },
    { x: 12, y: 46 },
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

    const assignedTypes = shuffle([
      ...LIGHT_TYPES,
      ...Array.from({ length: 3 }, () => LIGHT_TYPES[Math.floor(Math.random() * LIGHT_TYPES.length)]),
    ]);
    const shuffledPalettes = shuffle(PALETTES);

    const frag = document.createDocumentFragment();
    for (let i = 0; i < 8; i++) {
      const type = assignedTypes[i];
      const [c1, c2] = shuffledPalettes[i % shuffledPalettes.length];
      const anchor = ANCHORS[i];
      const orb = document.createElement("div");
      orb.className = `rt-beam rt-orb rt-orb--${type}`;
      orb.dataset.lightType = type;

      const jitterX = randBetween(-8, 8);
      const jitterY = randBetween(-7, 7);
      const leftPct = Math.max(-6, Math.min(92, anchor.x + jitterX));
      const topPct = Math.max(-6, Math.min(92, anchor.y + jitterY));
      const randomAngle = Math.round(randBetween(0, 360));

      let size, gradient;
      let sMin = randBetween(0.78, 0.92).toFixed(2);
      let sMax = randBetween(1.12, 1.34).toFixed(2);

      if (type === "scatter-30") {
        size = Math.round(randBetween(440, 620));
        gradient = `conic-gradient(from -15deg at 50% 50%, transparent 0deg, ${c2} 6deg, ${c1} 15deg, ${c2} 24deg, transparent 30deg, transparent 360deg)`;
      } else if (type === "diffuse-120") {
        size = Math.round(randBetween(480, 660));
        gradient = `conic-gradient(from -60deg at 50% 50%, transparent 0deg, ${c2} 24deg, ${c1} 60deg, ${c2} 96deg, transparent 120deg, transparent 360deg)`;
      } else if (type === "wander") {
        size = Math.round(randBetween(340, 480));
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 32%, rgba(59, 130, 246, 0.05) 56%, transparent 72%)`;
      } else if (type === "move-breathe") {
        size = Math.round(randBetween(280, 500));
        sMin = randBetween(0.72, 0.86).toFixed(2);
        sMax = randBetween(1.16, 1.38).toFixed(2);
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 34%, transparent 70%)`;
      } else {
        size = Math.round(randBetween(260, 480));
        sMin = randBetween(0.70, 0.85).toFixed(2);
        sMax = randBetween(1.18, 1.40).toFixed(2);
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 36%, transparent 70%)`;
      }

      const dx1 = Math.round(randBetween(-110, 110));
      const dy1 = Math.round(randBetween(-90, 90));
      const dx2 = Math.round(randBetween(-110, 110));
      const dy2 = Math.round(randBetween(-90, 90));
      const dx3 = Math.round(randBetween(-90, 90));
      const dy3 = Math.round(randBetween(-75, 75));
      const dur = randBetween(11, 20).toFixed(1);
      const delay = (-randBetween(0, 14)).toFixed(1);

      orb.style.width = `${size}px`;
      orb.style.height = `${size}px`;
      orb.style.left = `${leftPct.toFixed(1)}%`;
      orb.style.top = `${topPct.toFixed(1)}%`;
      orb.style.background = gradient;
      orb.style.setProperty("--rt-angle", `${randomAngle}deg`);
      orb.style.setProperty("--rt-dx1", `${dx1}px`);
      orb.style.setProperty("--rt-dy1", `${dy1}px`);
      orb.style.setProperty("--rt-dx2", `${dx2}px`);
      orb.style.setProperty("--rt-dy2", `${dy2}px`);
      orb.style.setProperty("--rt-dx3", `${dx3}px`);
      orb.style.setProperty("--rt-dy3", `${dy3}px`);
      orb.style.setProperty("--rt-smin", sMin);
      orb.style.setProperty("--rt-smax", sMax);
      orb.style.animationDuration = `${dur}s`;
      orb.style.animationDelay = `${delay}s`;

      frag.appendChild(orb);
    }
    field.appendChild(frag);
  }

  function applyEcoState() {
    document.body.classList.toggle("eco-mode", ecoMode);
    const label = document.getElementById("eco-mode-label");
    if (label) {
      label.textContent = ecoMode ? "光追特效：省电" : "光追特效：标准";
    }
    const drawerBtn = document.getElementById("drawer-eco-btn");
    if (drawerBtn) {
      const sp = drawerBtn.querySelector("span"); if (sp) sp.textContent = ecoMode ? "省电" : "标准"; else drawerBtn.textContent = ecoMode ? "省电" : "标准";
    }
    const aospSub = document.getElementById("aosp-sub-eco");
    const aospPill = document.getElementById("aosp-eco-pill");
    if (aospSub) aospSub.textContent = ecoMode ? "省电模式（已降低光追采样与模糊开销）" : "标准模式（8 光源 5 态随机呼吸体积光场）";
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
