/* AIVeo3 Studio v2.3.2 — Brighter 8-Source Volumetric Breathing Light Field
 * Standard Mode: 8 GPU-composited light sources randomly distributed across 5 physical behaviors:
 *   1) wander       — 随机游走 (organic multi-waypoint drift + breathing)
 *   2) scatter-30   — 随机朝一个方向 30° 角张开线性散射 (directional 30-deg cone beam)
 *   3) diffuse-120  — 随机朝一个方向 120° 角漫反射 (directional 120-deg wide reflection fan)
 *   4) fixed-breathe— 随机大小原地呼吸 (randomized size anchored pulse)
 *   5) move-breathe — 随机大小的边游走边呼吸 (randomized size wandering pulse)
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

  // Brighter luminous Obsidian-Sapphire / Ice-Cyan / Electric-Indigo / Warm-Gold spectrum
  const PALETTES = [
    ["rgba(191, 219, 254, 0.56)", "rgba(59, 130, 246, 0.34)"],
    ["rgba(129, 140, 248, 0.52)", "rgba(59, 130, 246, 0.30)"],
    ["rgba(253, 224, 71, 0.36)", "rgba(245, 158, 11, 0.18)"],
    ["rgba(56, 189, 248, 0.50)", "rgba(37, 99, 235, 0.28)"],
    ["rgba(165, 180, 252, 0.48)", "rgba(99, 102, 241, 0.26)"],
    ["rgba(196, 181, 253, 0.44)", "rgba(124, 58, 237, 0.22)"],
    ["rgba(253, 186, 116, 0.38)", "rgba(234, 88, 12, 0.16)"],
    ["rgba(147, 197, 253, 0.54)", "rgba(37, 99, 235, 0.30)"],
  ];

  // 8 balanced viewport anchor zones
  const ANCHORS = [
    { x: 80, y: 8 },
    { x: 10, y: 20 },
    { x: 52, y: 88 },
    { x: 22, y: 74 },
    { x: 86, y: 56 },
    { x: 45, y: 14 },
    { x: 70, y: 82 },
    { x: 14, y: 48 },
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

    // Guarantee all 5 behaviors appear across the 8 sources + 3 random picks
    const assignedTypes = shuffle([
      ...LIGHT_TYPES,
      ...Array.from({ length: 3 }, () => LIGHT_TYPES[Math.floor(Math.random() * LIGHT_TYPES.length)]),
    ]);
    const shuffledPalettes = shuffle(PALETTES);

    for (let i = 0; i < 8; i++) {
      const type = assignedTypes[i];
      const [c1, c2] = shuffledPalettes[i % shuffledPalettes.length];
      const anchor = ANCHORS[i];
      const orb = document.createElement("div");
      orb.className = `rt-beam rt-orb rt-orb--${type}`;
      orb.dataset.lightType = type;

      const jitterX = randBetween(-8, 8);
      const jitterY = randBetween(-7, 7);
      const leftPct = Math.max(-6, Math.min(94, anchor.x + jitterX));
      const topPct = Math.max(-6, Math.min(94, anchor.y + jitterY));
      const randomAngle = Math.round(randBetween(0, 360));

      let width, height, gradient;
      let sMin = randBetween(0.76, 0.92).toFixed(2);
      let sMax = randBetween(1.12, 1.38).toFixed(2);

      if (type === "scatter-30") {
        // 30-degree linear directional scatter cone rotated to a random heading
        const size = Math.round(randBetween(540, 780));
        width = size;
        height = size;
        gradient = `conic-gradient(from -15deg at 50% 50%, transparent 0deg, ${c2} 5deg, ${c1} 15deg, ${c2} 25deg, transparent 30deg, transparent 360deg)`;
      } else if (type === "diffuse-120") {
        // 120-degree wide directional diffuse reflection fan rotated to a random heading
        const size = Math.round(randBetween(600, 860));
        width = size;
        height = size;
        gradient = `conic-gradient(from -60deg at 50% 50%, transparent 0deg, ${c2} 22deg, ${c1} 60deg, ${c2} 98deg, transparent 120deg, transparent 360deg)`;
      } else if (type === "wander") {
        // Random organic wandering luminous bloom
        const size = Math.round(randBetween(360, 560));
        width = size;
        height = size;
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 40%, rgba(147,197,253,0.08) 66%, transparent 80%)`;
      } else if (type === "move-breathe") {
        // Randomized size wandering + deep breathing
        const size = Math.round(randBetween(280, 620));
        width = size;
        height = size;
        sMin = randBetween(0.68, 0.86).toFixed(2);
        sMax = randBetween(1.18, 1.46).toFixed(2);
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 42%, transparent 76%)`;
      } else {
        // fixed-breathe: randomized size anchored breathing
        const size = Math.round(randBetween(260, 600));
        width = size;
        height = size;
        sMin = randBetween(0.66, 0.84).toFixed(2);
        sMax = randBetween(1.20, 1.48).toFixed(2);
        gradient = `radial-gradient(circle, ${c1} 0%, ${c2} 44%, transparent 76%)`;
      }

      const dx1 = Math.round(randBetween(-135, 135));
      const dy1 = Math.round(randBetween(-105, 105));
      const dx2 = Math.round(randBetween(-135, 135));
      const dy2 = Math.round(randBetween(-105, 105));
      const dx3 = Math.round(randBetween(-110, 110));
      const dy3 = Math.round(randBetween(-90, 90));
      const dur = randBetween(10, 20).toFixed(1);
      const delay = (-randBetween(0, 14)).toFixed(1);

      orb.style.width = `${width}px`;
      orb.style.height = `${height}px`;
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
