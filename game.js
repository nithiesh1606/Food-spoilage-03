(() => {
  "use strict";

  const GAME_CONFIG = {
    title: "FOOD SPOILAGE",
    code: "G0663",
    subtitle: "Survive. Store. Consume.",
    width: 1280,
    height: 720,
    theme: {
      wallTop: "#131914",
      wallBottom: "#0b0f0b",
      floorTop: "#161b15",
      floorBottom: "#0a0d0a",
      grid: "rgba(143, 179, 89, 0.04)",
      lampGlow: "rgba(214, 196, 128, 0.14)",
      vignette: "rgba(0, 0, 0, 0.62)",
      woodBase: "#4f3a25",
      woodDark: "#382718",
      woodLight: "#694d32",
      metalBase: "#2b332d",
      metalDark: "#1c221e",
      metalLight: "#3f4b42",
      accent: "#8fb359",
      warning: "#c99746",
    },
  };

  // Two playable levels; only Level 1 is initially unlocked
  const LEVELS = [
    {
      id: 1,
      code: "LVL 01",
      name: "Level 1",
      location: "Pantry",
      unlocked: true,
    },
    {
      id: 2,
      code: "LVL 02",
      name: "Level 2",
      location: "Cold Vault",
      unlocked: false,
    },
  ];

  const state = {
    initialized: false,
    running: false,
    screen: "menu", // "menu" | "instructions" | "level"
    currentLevelId: 1,
    elapsedTime: 0,
    lastTimestamp: 0,
  };

  // Ambient floating dust/spore particles
  const dustParticles = Array.from({ length: 28 }, (_, i) => ({
    x: (i * 97) % GAME_CONFIG.width,
    y: (i * 53) % GAME_CONFIG.height,
    radius: 1.2 + (i % 3) * 0.9,
    speedY: -6 - (i % 5) * 3,
    driftAmp: 8 + (i % 4) * 5,
    phase: i * 0.7,
    alpha: 0.12 + (i % 4) * 0.06,
  }));

  const canvas = document.getElementById("game-canvas");
  const container = document.getElementById("game-container");
  const ctx = canvas ? canvas.getContext("2d") : null;

  const ui = {
    mainMenu: document.getElementById("main-menu"),
    howToPlayScreen: document.getElementById("how-to-play-screen"),
    levelScreen: document.getElementById("level-screen"),
    btnPlay: document.getElementById("btn-play"),
    btnHowToPlay: document.getElementById("btn-how-to-play"),
    btnCloseInstructions: document.getElementById("btn-close-instructions"),
    btnLevel1: document.getElementById("btn-level-1"),
    btnLevel2: document.getElementById("btn-level-2"),
    btnBackToMenu: document.getElementById("btn-back-to-menu"),
    hudLevelCode: document.getElementById("hud-level-code"),
    hudLevelName: document.getElementById("hud-level-name"),
    levelBannerTitle: document.getElementById("level-banner-title"),
    levelBannerDesc: document.getElementById("level-banner-desc"),
  };

  function setupCanvasResolution() {
    if (!canvas || !ctx) {
      return;
    }
    canvas.width = GAME_CONFIG.width;
    canvas.height = GAME_CONFIG.height;
  }

  function resizeContainer() {
    if (!container) {
      return;
    }
    const aspectRatio = GAME_CONFIG.width / GAME_CONFIG.height;
    const padding = 32;
    const availableWidth = Math.max(320, window.innerWidth - padding);
    const availableHeight = Math.max(180, window.innerHeight - padding);

    let targetWidth = availableWidth;
    let targetHeight = targetWidth / aspectRatio;

    if (targetHeight > availableHeight) {
      targetHeight = availableHeight;
      targetWidth = targetHeight * aspectRatio;
    }

    container.style.width = `${Math.floor(targetWidth)}px`;
    container.style.height = `${Math.floor(targetHeight)}px`;
  }

  function showScreen(screenName) {
    state.screen = screenName;

    const screenMap = {
      menu: ui.mainMenu,
      instructions: ui.howToPlayScreen,
      level: ui.levelScreen,
    };

    Object.entries(screenMap).forEach(([key, el]) => {
      if (!el) {
        return;
      }
      const isActive = key === screenName;
      el.hidden = !isActive;
      el.classList.toggle("active", isActive);
    });
  }

  function startLevel(levelId) {
    const level = LEVELS.find((item) => item.id === levelId);
    if (!level || !level.unlocked) {
      return;
    }

    state.currentLevelId = level.id;
    if (ui.hudLevelCode) {
      ui.hudLevelCode.textContent = level.code;
    }
    if (ui.hudLevelName) {
      ui.hudLevelName.textContent = `${level.name} — ${level.location}`;
    }
    if (ui.levelBannerTitle) {
      ui.levelBannerTitle.textContent = `${level.name.toUpperCase()}: ${level.location.toUpperCase()}`;
    }
    if (ui.levelBannerDesc) {
      ui.levelBannerDesc.textContent = "Level started. Gameplay will be added next.";
    }

    showScreen("level");
  }

  function bindEvents() {
    if (ui.btnPlay) {
      ui.btnPlay.addEventListener("click", () => startLevel(1));
    }
    if (ui.btnHowToPlay) {
      ui.btnHowToPlay.addEventListener("click", () => showScreen("instructions"));
    }
    if (ui.btnCloseInstructions) {
      ui.btnCloseInstructions.addEventListener("click", () => showScreen("menu"));
    }
    if (ui.btnLevel1) {
      ui.btnLevel1.addEventListener("click", () => startLevel(1));
    }
    if (ui.btnLevel2) {
      ui.btnLevel2.addEventListener("click", () => startLevel(2));
    }
    if (ui.btnBackToMenu) {
      ui.btnBackToMenu.addEventListener("click", () => showScreen("menu"));
    }

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && state.screen !== "menu") {
        showScreen("menu");
      }
    });
  }

  function update(dt) {
    state.elapsedTime += dt;

    dustParticles.forEach((p) => {
      p.y += p.speedY * dt;
      if (p.y < -10) {
        p.y = GAME_CONFIG.height + 10;
      }
    });
  }

  function drawWoodenCrate(x, y, w, h, label) {
    const { woodBase, woodDark, woodLight } = GAME_CONFIG.theme;

    // Ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fillRect(x + 8, y + h - 4, w - 4, 14);

    // Main crate body
    ctx.fillStyle = woodBase;
    ctx.fillRect(x, y, w, h);

    // Horizontal planks
    ctx.strokeStyle = woodDark;
    ctx.lineWidth = 2;
    for (let py = y + 20; py < y + h; py += 20) {
      ctx.beginPath();
      ctx.moveTo(x, py);
      ctx.lineTo(x + w, py);
      ctx.stroke();
    }

    // Diagonal brace
    ctx.strokeStyle = woodLight;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x + 12, y + h - 12);
    ctx.lineTo(x + w - 12, y + 12);
    ctx.stroke();

    // Frame border
    ctx.strokeStyle = woodDark;
    ctx.lineWidth = 5;
    ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);

    // Top highlight
    ctx.fillStyle = "rgba(255, 224, 178, 0.08)";
    ctx.fillRect(x, y, w, 6);

    // Stenciled label
    if (label) {
      ctx.fillStyle = "rgba(22, 16, 10, 0.55)";
      ctx.fillRect(x + 14, y + h / 2 - 12, w - 28, 22);
      ctx.textAlign = "center";
      ctx.font = "700 12px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "rgba(218, 206, 170, 0.72)";
      ctx.fillText(label, x + w / 2, y + h / 2 + 3);
    }
  }

  function drawStorageBox(x, y, w, h, hasHazardStripe) {
    const { metalBase, metalDark, metalLight, warning } = GAME_CONFIG.theme;

    // Ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fillRect(x + 6, y + h - 4, w - 4, 12);

    // Box body
    ctx.fillStyle = metalBase;
    ctx.fillRect(x, y, w, h);

    // Lid
    ctx.fillStyle = metalLight;
    ctx.fillRect(x - 3, y, w + 6, 14);

    // Side seam & handle
    ctx.strokeStyle = metalDark;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = "#5c6a5f";
    ctx.fillRect(x + w / 2 - 18, y + 24, 36, 7);

    // Optional warning stripe
    if (hasHazardStripe) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 6, y + h - 18, w - 12, 10);
      ctx.clip();
      ctx.fillStyle = warning;
      ctx.fillRect(x + 6, y + h - 18, w - 12, 10);
      ctx.strokeStyle = "#19150c";
      ctx.lineWidth = 6;
      for (let sx = x; sx < x + w + 20; sx += 16) {
        ctx.beginPath();
        ctx.moveTo(sx, y + h - 18);
        ctx.lineTo(sx - 10, y + h - 8);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawShelf(x, y, w, h) {
    ctx.fillStyle = "#1d231e";
    ctx.fillRect(x, y, 8, h);
    ctx.fillRect(x + w - 8, y, 8, h);

    const levels = 3;
    for (let i = 0; i < levels; i += 1) {
      const sy = y + 28 + i * Math.floor((h - 40) / levels);
      ctx.fillStyle = "#262f28";
      ctx.fillRect(x, sy, w, 8);

      // Small canned food silhouettes
      ctx.fillStyle = "#4b5a49";
      ctx.fillRect(x + 20, sy - 20, 16, 20);
      ctx.fillStyle = "#6c4f3d";
      ctx.fillRect(x + 42, sy - 24, 20, 24);
      ctx.fillStyle = "#3f4c45";
      ctx.fillRect(x + w - 58, sy - 18, 22, 18);
      ctx.fillStyle = "#7a6642";
      ctx.fillRect(x + w - 32, sy - 22, 14, 22);
    }
  }

  function drawEnvironment() {
    const { width, height, theme } = GAME_CONFIG;
    const floorY = 540;

    // Back wall gradient
    const wallGrad = ctx.createLinearGradient(0, 0, 0, floorY);
    wallGrad.addColorStop(0, theme.wallTop);
    wallGrad.addColorStop(1, theme.wallBottom);
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, width, floorY);

    // Concrete wall panels
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    for (let x = 80; x < width; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, floorY);
      ctx.stroke();
    }

    // Overhead hanging lamp & flickering cone of light
    const flicker = 0.85 + Math.sin(state.elapsedTime * 2.2) * 0.08;
    ctx.strokeStyle = "#262c26";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(width / 2, 0);
    ctx.lineTo(width / 2, 42);
    ctx.stroke();

    ctx.fillStyle = "#2d352e";
    ctx.beginPath();
    ctx.moveTo(width / 2 - 26, 56);
    ctx.lineTo(width / 2 + 26, 56);
    ctx.lineTo(width / 2 + 12, 40);
    ctx.lineTo(width / 2 - 12, 40);
    ctx.closePath();
    ctx.fill();

    const lightCone = ctx.createRadialGradient(
      width / 2,
      62,
      10,
      width / 2,
      260,
      540
    );
    lightCone.addColorStop(0, `rgba(214, 196, 128, ${(0.18 * flicker).toFixed(3)})`);
    lightCone.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = lightCone;
    ctx.fillRect(0, 0, width, height);

    // Floor gradient
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, height);
    floorGrad.addColorStop(0, theme.floorTop);
    floorGrad.addColorStop(1, theme.floorBottom);
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, floorY, width, height - floorY);

    // Floor baseboard line
    ctx.strokeStyle = "#283228";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(width, floorY);
    ctx.stroke();

    // Background storage shelves
    drawShelf(64, 240, 210, 300);
    drawShelf(1006, 250, 210, 290);

    // Left cluster: food crates & storage boxes
    drawWoodenCrate(46, 488, 152, 118, "RATIONS");
    drawWoodenCrate(210, 526, 116, 86, "GRAIN");
    drawStorageBox(78, 412, 110, 76, true);

    // Right cluster: food crates & storage boxes
    drawWoodenCrate(1082, 480, 150, 126, "CANNED");
    drawStorageBox(958, 514, 114, 92, true);
    drawWoodenCrate(1110, 392, 112, 88, "DRY");

    // Foreground corner accents
    drawStorageBox(26, 616, 128, 74, false);
    drawStorageBox(1126, 618, 128, 72, false);

    // Subtle hazard caution strip along the very bottom border
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = theme.warning;
    ctx.fillRect(0, height - 8, width, 8);
    ctx.strokeStyle = "#0a0c0a";
    ctx.lineWidth = 10;
    for (let x = -20; x < width + 40; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, height - 8);
      ctx.lineTo(x + 12, height);
      ctx.stroke();
    }
    ctx.restore();

    // Ambient floating dust/spore particles
    dustParticles.forEach((p) => {
      const driftX = p.x + Math.sin(state.elapsedTime * 0.8 + p.phase) * p.driftAmp;
      ctx.fillStyle = `rgba(185, 206, 148, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(driftX, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    });

    // Vignette
    const vignette = ctx.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.28,
      width / 2,
      height / 2,
      width * 0.68
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, theme.vignette);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  function render() {
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);
    drawEnvironment();
  }

  function gameLoop(timestamp) {
    if (!state.running) {
      return;
    }

    if (state.lastTimestamp === 0) {
      state.lastTimestamp = timestamp;
    }

    const rawDt = (timestamp - state.lastTimestamp) / 1000;
    const dt = Math.min(rawDt, 0.1);
    state.lastTimestamp = timestamp;

    update(dt);
    render();

    window.requestAnimationFrame(gameLoop);
  }

  function init() {
    if (!canvas || !ctx || state.initialized) {
      return;
    }

    setupCanvasResolution();
    resizeContainer();
    bindEvents();
    window.addEventListener("resize", resizeContainer);

    state.initialized = true;
    state.running = true;
    state.lastTimestamp = 0;

    showScreen("menu");
    render();
    window.requestAnimationFrame(gameLoop);
  }

  window.G0663 = {
    config: GAME_CONFIG,
    levels: LEVELS,
    state,
    showScreen,
    startLevel,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
