(() => {
  "use strict";

  const GAME_CONFIG = {
    title: "G0663: Food Spoilage",
    width: 1280,
    height: 720,
    targetFps: 60,
    theme: {
      bgTop: "#111612",
      bgBottom: "#090c09",
      grid: "rgba(143, 179, 89, 0.06)",
      border: "#2c362d",
      vignette: "rgba(0, 0, 0, 0.55)",
      title: "#e4eadc",
      subtitle: "#97a68e",
      muted: "#6d7a67",
      accent: "#8fb359",
      warning: "#c99746",
      panelBg: "rgba(12, 16, 12, 0.72)",
      panelBorder: "rgba(143, 179, 89, 0.25)",
    },
  };

  // Prepared structure for two playable levels (no gameplay implemented yet)
  const LEVELS = [
    {
      id: 1,
      code: "LVL-01",
      name: "Pantry",
      status: "Planned",
      environment: "Dim storage room",
    },
    {
      id: 2,
      code: "LVL-02",
      name: "Cold Vault",
      status: "Planned",
      environment: "Failing refrigeration unit",
    },
  ];

  const state = {
    initialized: false,
    running: false,
    screen: "foundation",
    currentLevelIndex: 0,
    elapsedTime: 0,
    lastTimestamp: 0,
    deltaTime: 0,
  };

  const canvas = document.getElementById("game-canvas");
  const container = document.getElementById("game-container");
  const ctx = canvas ? canvas.getContext("2d") : null;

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

  function update(dt) {
    state.deltaTime = dt;
    state.elapsedTime += dt;
  }

  function drawBackground() {
    const { width, height, theme } = GAME_CONFIG;

    const bgGradient = ctx.createLinearGradient(0, 0, 0, height);
    bgGradient.addColorStop(0, theme.bgTop);
    bgGradient.addColorStop(1, theme.bgBottom);
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, width, height);

    // Subtle survival-blueprint grid
    const gridSize = 40;
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = gridSize; x < width; x += gridSize) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = gridSize; y < height; y += gridSize) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    // Soft radial vignette
    const vignette = ctx.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.25,
      width / 2,
      height / 2,
      width * 0.65
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, theme.vignette);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  function drawLevelSlots() {
    const { width, theme } = GAME_CONFIG;
    const cardWidth = 260;
    const cardHeight = 92;
    const gap = 28;
    const totalWidth = LEVELS.length * cardWidth + (LEVELS.length - 1) * gap;
    const startX = (width - totalWidth) / 2;
    const startY = 420;

    LEVELS.forEach((level, index) => {
      const x = startX + index * (cardWidth + gap);
      const y = startY;
      const isSelected = index === state.currentLevelIndex;

      ctx.fillStyle = theme.panelBg;
      ctx.strokeStyle = isSelected ? theme.accent : theme.panelBorder;
      ctx.lineWidth = isSelected ? 2 : 1;

      ctx.beginPath();
      ctx.roundRect(x, y, cardWidth, cardHeight, 6);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.font = "600 12px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = isSelected ? theme.accent : theme.muted;
      ctx.fillText(level.code, x + 18, y + 26);

      ctx.font = "600 20px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = theme.title;
      ctx.fillText(level.name, x + 18, y + 54);

      ctx.font = "400 13px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = theme.subtitle;
      ctx.fillText(level.environment, x + 18, y + 76);
    });
  }

  function render() {
    if (!ctx) {
      return;
    }

    const { width, height, title, theme } = GAME_CONFIG;
    ctx.clearRect(0, 0, width, height);

    drawBackground();

    // Inner safe-frame border
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, width - 48, height - 48);

    // Corner status metadata
    ctx.textAlign = "left";
    ctx.font = "600 13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = theme.muted;
    ctx.fillText("PROJECT FOUNDATION // 1280x720", 44, 52);

    ctx.textAlign = "right";
    ctx.fillStyle = theme.warning;
    ctx.fillText("GAMEPLAY NOT YET IMPLEMENTED", width - 44, 52);

    // Center title block
    ctx.textAlign = "center";
    ctx.font = "700 54px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = theme.title;
    ctx.fillText(title, width / 2, 265);

    ctx.font = "400 20px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = theme.subtitle;
    ctx.fillText("Dark Survival 2D Canvas Setup — Ready for Two Levels", width / 2, 312);

    // Subtle animated divider line
    const pulse = 0.55 + Math.sin(state.elapsedTime * 2) * 0.25;
    ctx.strokeStyle = `rgba(143, 179, 89, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width / 2 - 120, 352);
    ctx.lineTo(width / 2 + 120, 352);
    ctx.stroke();

    drawLevelSlots();

    // Footer status bar
    ctx.textAlign = "center";
    ctx.font = "400 13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = theme.muted;
    ctx.fillText("HTML5 Canvas  •  CSS3  •  Vanilla JavaScript", width / 2, height - 44);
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
    window.addEventListener("resize", resizeContainer);

    state.initialized = true;
    state.running = true;
    state.lastTimestamp = 0;

    render();
    window.requestAnimationFrame(gameLoop);
  }

  // Expose minimal read-only handle for future modules
  window.G0663 = {
    config: GAME_CONFIG,
    levels: LEVELS,
    state,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
