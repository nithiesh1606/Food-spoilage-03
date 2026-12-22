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
      location: "BASIC FOOD SURVIVAL",
      unlocked: true,
    },
    {
      id: 2,
      code: "LVL 02",
      name: "Level 2",
      location: "THE SPOILAGE CRISIS",
      unlocked: false,
    },
  ];

  const state = {
    initialized: false,
    running: false,
    paused: false,
    levelCompleted: false,
    gameOver: false,
    screen: "menu", // "menu" | "instructions" | "level"
    currentLevelId: 1,
    score: 0,
    remainingTime: 120,
    elapsedTime: 0,
    lastTimestamp: 0,
  };

  // Safe procedural Web Audio synthesizer (no external files required)
  const audio = {
    ctx: null,
    volume: 0.6,
    muted: false,
    stepCooldown: 0,
    ensureCtx() {
      if (this.muted || this.volume <= 0) return null;
      try {
        if (!this.ctx) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return null;
          this.ctx = new AudioCtx();
        }
        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return this.ctx;
      } catch {
        return null;
      }
    },
    tone(freq, endFreq, duration, type = "sine", gainScale = 0.14) {
      const ctxA = this.ensureCtx();
      if (!ctxA) return;
      try {
        const now = ctxA.currentTime;
        const osc = ctxA.createOscillator();
        const gain = ctxA.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (endFreq && endFreq !== freq) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
        }
        gain.gain.setValueAtTime(gainScale * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(gain);
        gain.connect(ctxA.destination);
        osc.start(now);
        osc.stop(now + duration);
      } catch {
        // Never break gameplay on audio errors
      }
    },
    playWalk() {
      if (this.stepCooldown > 0) return;
      this.stepCooldown = 0.28;
      this.tone(110, 65, 0.06, "triangle", 0.08);
    },
    playPickup() {
      this.tone(420, 660, 0.11, "sine", 0.14);
    },
    playConsume() {
      this.tone(320, 520, 0.08, "triangle", 0.16);
      setTimeout(() => this.tone(480, 720, 0.12, "sine", 0.12), 70);
    },
    playStorage() {
      this.tone(240, 180, 0.1, "square", 0.07);
    },
    playSpoilWarning() {
      this.tone(520, 260, 0.22, "sawtooth", 0.09);
    },
    playComplete() {
      this.tone(440, 440, 0.12, "triangle", 0.16);
      setTimeout(() => this.tone(554, 554, 0.12, "triangle", 0.16), 110);
      setTimeout(() => this.tone(659, 659, 0.25, "triangle", 0.18), 220);
    },
    playGameOver() {
      this.tone(260, 110, 0.35, "sawtooth", 0.12);
    },
  };

  const objectives = {
    step1Done: false,
    step2Done: false,
    hungerTarget: 60,
    storeTarget: 3,
    reset() {
      this.step1Done = false;
      this.step2Done = false;
    },
  };

  // Playable movement bounds (floor area inside the 1280x720 canvas)
  const PLAY_BOUNDS = {
    left: 36,
    right: 1244,
    top: 300,
    bottom: 694,
  };

  // Distinct 2D survival character with smooth velocity and collision box
  const player = {
    x: 640,
    y: 520,
    width: 44,
    height: 68,
    vx: 0,
    vy: 0,
    maxSpeed: 280,
    accel: 1800,
    friction: 1500,
    facing: 1, // 1 = right, -1 = left
    isMoving: false,
    walkCycle: 0,
    health: 100,
    maxHealth: 100,
    hunger: 60,
    maxHunger: 100,
    consumeAnimTimer: 0,
    inventory: [],
    maxInventory: 4,
    // Collision hitbox relative to player center-bottom (x, y)
    hitbox: {
      offsetX: -18,
      offsetY: -54,
      width: 36,
      height: 54,
    },
    getBounds() {
      return {
        left: this.x + this.hitbox.offsetX,
        right: this.x + this.hitbox.offsetX + this.hitbox.width,
        top: this.y + this.hitbox.offsetY,
        bottom: this.y + this.hitbox.offsetY + this.hitbox.height,
        width: this.hitbox.width,
        height: this.hitbox.height,
      };
    },
    reset() {
      this.x = 640;
      this.y = 395;
      this.vx = 0;
      this.vy = 0;
      this.facing = 1;
      this.isMoving = false;
      this.walkCycle = 0;
      this.health = 100;
      this.hunger = 60;
      this.consumeAnimTimer = 0;
      this.inventory = [];
    },
  };

  const keys = {
    left: false,
    right: false,
    up: false,
    down: false,
  };

  // Food type definitions (stored as structured JS objects)
  const FOOD_TYPES = {
    apple: {
      id: "apple",
      name: "Fresh Apple",
      spoilRate: 2.0, // freshness points lost per second
      baseFreshness: 100,
      hungerRestore: 15,
      radius: 20,
      color: "#c9433b",
    },
    bread: {
      id: "bread",
      name: "Bread",
      spoilRate: 1.6,
      baseFreshness: 100,
      hungerRestore: 28,
      radius: 24,
      color: "#c8964e",
    },
    meat: {
      id: "meat",
      name: "Meat",
      spoilRate: 3.4,
      baseFreshness: 100,
      hungerRestore: 35,
      radius: 24,
      color: "#b0484f",
    },
    milk: {
      id: "milk",
      name: "Milk",
      spoilRate: 2.8,
      baseFreshness: 100,
      hungerRestore: 18,
      radius: 22,
      color: "#dfe6e8",
    },
    vegetables: {
      id: "vegetables",
      name: "Vegetables",
      spoilRate: 2.3,
      baseFreshness: 100,
      hungerRestore: 22,
      radius: 24,
      color: "#5fa352",
    },
  };

  const INTERACT_DISTANCE = 86;
  let foodItems = [];
  let nextFoodId = 1;
  let activeInteraction = null;
  let activeStorageTarget = null;
  let openStorage = null;
  let storageUnits = [];
  let levelObstacles = [];
  let dangerZones = [];
  let foodZones = [];
  let movingHazards = [];
  let tempGates = [];
  let hazardHitCooldown = 0;
  let solidCache = []; // Precomputed AABB rectangles for fast collision checks
  let collisionFeedbackTimer = 0;
  let storageUiRefreshTimer = 0;
  let interactionToast = { text: "", timer: 0 };
  let consumeEffects = [];

  function rebuildSolidCache() {
    solidCache = [
      ...levelObstacles.map((o) => ({
        x: o.x,
        y: o.y,
        width: o.width,
        height: o.height,
        type: o.type,
      })),
      ...storageUnits.map((u) => ({
        x: u.x - u.width / 2,
        y: u.y - u.height / 2 + 12,
        width: u.width,
        height: u.height - 12,
        type: u.type,
      })),
    ];
  }

  function isRectOverlapping(a, b, padding = 0) {
    return (
      a.x + a.width + padding > b.x &&
      a.x - padding < b.x + b.width &&
      a.y + a.height + padding > b.y &&
      a.y - padding < b.y + b.height
    );
  }

  function ensureFoodClearOfObstacles(item) {
    const r = item.radius || 20;
    const foodBox = { x: item.x - r, y: item.y - r, width: r * 2, height: r * 2 };

    for (let attempt = 0; attempt < 24; attempt += 1) {
      const overlaps = solidCache.some((s) => isRectOverlapping(foodBox, s, 8));
      if (!overlaps) {
        return;
      }
      // Nudge outward toward the nearest clear floor lane
      const dx = GAME_CONFIG.width / 2 - item.x;
      const dy = 415 - item.y;
      item.x += Math.sign(dx || 1) * 20;
      item.y += Math.sign(dy || 1) * 14;
      foodBox.x = item.x - r;
      foodBox.y = item.y - r;
    }
  }

  function spawnLevelObstacles(levelId) {
    if (levelId === 1) {
      // Static obstacles for Level 1: BASIC FOOD SURVIVAL
      levelObstacles = [
        // Top back wall shelving units
        { id: "shelf-l", type: "shelf", x: 100, y: 310, width: 120, height: 34, label: "SHELF" },
        { id: "shelf-r", type: "shelf", x: 1040, y: 310, width: 140, height: 34, label: "SHELF" },
        // Center prep table
        { id: "table-c", type: "table", x: 540, y: 465, width: 200, height: 52, label: "PREP TABLE" },
        // Lower wall dividers (keep wide walkways open)
        { id: "wall-l", type: "wall", x: 350, y: 585, width: 110, height: 28, label: "" },
        { id: "wall-r", type: "wall", x: 820, y: 585, width: 110, height: 28, label: "" },
      ];
    } else {
      // Level 2: THE SPOILAGE CRISIS — distinct dual-zone layout with tighter obstacles
      levelObstacles = [
        // Central dividing wall with top & bottom passages
        { id: "wall-mid-t", type: "wall", x: 622, y: 315, width: 36, height: 115, label: "" },
        { id: "wall-mid-b", type: "wall", x: 622, y: 530, width: 36, height: 120, label: "" },
        // West & East shelves
        { id: "shelf-w", type: "shelf", x: 80, y: 310, width: 120, height: 34, label: "SHELF" },
        { id: "shelf-e", type: "shelf", x: 1080, y: 310, width: 120, height: 34, label: "SHELF" },
        // Prep tables inside each wing
        { id: "table-w", type: "table", x: 350, y: 455, width: 130, height: 48, label: "WEST BENCH" },
        { id: "table-e", type: "table", x: 800, y: 455, width: 130, height: 48, label: "EAST BENCH" },
      ];
      foodZones = [
        { x: 160, y: 380, width: 360, height: 270, label: "WEST FOOD ZONE" },
        { x: 760, y: 380, width: 360, height: 270, label: "EAST FOOD ZONE" },
      ];
      dangerZones = [
        { x: 525, y: 470, radius: 46, label: "HEAT LEAK" },
        { x: 755, y: 470, radius: 46, label: "HEAT LEAK" },
      ];
      // Predictable patrolling hazard objects (kept clear of storage doors)
      movingHazards = [
        {
          id: "drone-w",
          x: 280,
          y: 520,
          radius: 18,
          axis: "x",
          origin: 315,
          range: 95,
          speed: 1.5,
          phase: 0,
        },
        {
          id: "drone-e",
          x: 965,
          y: 520,
          radius: 18,
          axis: "x",
          origin: 965,
          range: 95,
          speed: 1.5,
          phase: Math.PI,
        },
      ];
      // Temporary blocked pathways (only one closes at a time)
      tempGates = [
        {
          id: "gate-top",
          x: 622,
          y: 430,
          width: 36,
          height: 30,
          phase: 0,
          cycle: 10,
          state: "open", // "open" | "warning" | "closed"
        },
        {
          id: "gate-bot",
          x: 622,
          y: 500,
          width: 36,
          height: 30,
          phase: 5,
          cycle: 10,
          state: "open",
        },
      ];
      hazardHitCooldown = 0;
    }
    if (levelId === 1) {
      foodZones = [];
      dangerZones = [];
      movingHazards = [];
      tempGates = [];
      hazardHitCooldown = 0;
    }
  }

  const STORAGE_TYPES = {
    fridge: {
      id: "fridge",
      label: "REFRIGERATOR",
      capacity: 6,
      spoilMultiplier: 0.15, // 85% slower spoilage
      protectionText: "Refrigerator • Slows spoilage by 85%",
    },
    crate: {
      id: "crate",
      label: "STORAGE CRATE",
      capacity: 4,
      spoilMultiplier: 0.65, // 35% slower spoilage
      protectionText: "Storage Crate • Slows spoilage by 35%",
    },
  };

  function spawnLevelStorage(levelId) {
    if (levelId === 1) {
      storageUnits = [
        {
          id: "fridge-1",
          type: "fridge",
          name: "Pantry Refrigerator",
          x: 245,
          y: 390,
          width: 78,
          height: 112,
          items: [],
          hovered: false,
        },
        {
          id: "crate-1",
          type: "crate",
          name: "Supply Crate",
          x: 1035,
          y: 410,
          width: 82,
          height: 68,
          items: [],
          hovered: false,
        },
      ];
    } else {
      storageUnits = [
        {
          id: "fridge-2",
          type: "fridge",
          name: "West Refrigerator",
          x: 150,
          y: 390,
          width: 78,
          height: 112,
          items: [],
          hovered: false,
        },
        {
          id: "crate-w",
          type: "crate",
          name: "West Crate",
          x: 540,
          y: 365,
          width: 74,
          height: 60,
          items: [],
          hovered: false,
        },
        {
          id: "fridge-3",
          type: "fridge",
          name: "East Refrigerator",
          x: 1130,
          y: 390,
          width: 78,
          height: 112,
          items: [],
          hovered: false,
        },
        {
          id: "crate-e",
          type: "crate",
          name: "East Crate",
          x: 740,
          y: 365,
          width: 74,
          height: 60,
          items: [],
          hovered: false,
        },
      ];
    }
    openStorage = null;
    activeStorageTarget = null;
  }

  function createFoodItem(typeId, x, y, options = {}) {
    const def = FOOD_TYPES[typeId];
    if (!def) {
      return null;
    }
    const freshness = Math.max(0, Math.min(100, options.freshness ?? def.baseFreshness));
    const spoilRate = options.spoilRate ?? def.spoilRate;

    return {
      id: nextFoodId++,
      type: def.id,
      name: def.name,
      x,
      y,
      radius: def.radius,
      hungerRestore: def.hungerRestore,
      color: def.color,
      freshness,
      maxFreshness: 100,
      spoilRate,
      spoilTimer: 0, // seconds elapsed while spoiling
      spoiled: freshness <= 0,
      interactable: true,
      hovered: false,
      collected: false,
    };
  }

  function spawnLevelFood(levelId) {
    foodItems = [];
    nextFoodId = 1;
    activeInteraction = null;
    interactionToast = { text: "", timer: 0 };

    if (levelId === 1) {
      foodItems.push(
        createFoodItem("apple", 330, 420),
        createFoodItem("bread", 540, 595),
        createFoodItem("meat", 790, 415),
        createFoodItem("milk", 920, 580),
        createFoodItem("vegetables", 460, 470),
        createFoodItem("apple", 710, 610)
      );
    } else {
      // Level 2: Two separate food collection zones with faster spoilage (1.5x)
      const fast = 1.5;
      foodItems.push(
        // West zone
        createFoodItem("meat", 220, 440, { spoilRate: FOOD_TYPES.meat.spoilRate * fast }),
        createFoodItem("milk", 300, 560, { spoilRate: FOOD_TYPES.milk.spoilRate * fast }),
        createFoodItem("apple", 410, 405, { spoilRate: FOOD_TYPES.apple.spoilRate * fast }),
        createFoodItem("bread", 450, 590, { spoilRate: FOOD_TYPES.bread.spoilRate * fast }),
        createFoodItem("vegetables", 210, 610, { spoilRate: FOOD_TYPES.vegetables.spoilRate * fast }),
        // East zone
        createFoodItem("meat", 1040, 440, { spoilRate: FOOD_TYPES.meat.spoilRate * fast }),
        createFoodItem("milk", 970, 565, { spoilRate: FOOD_TYPES.milk.spoilRate * fast }),
        createFoodItem("apple", 850, 405, { spoilRate: FOOD_TYPES.apple.spoilRate * fast }),
        createFoodItem("bread", 830, 590, { spoilRate: FOOD_TYPES.bread.spoilRate * fast }),
        createFoodItem("vegetables", 1050, 610, { spoilRate: FOOD_TYPES.vegetables.spoilRate * fast })
      );
    }
  }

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
    hudHealthWrap: document.getElementById("hud-health-wrap"),
    hudHealthFill: document.getElementById("hud-health-fill"),
    hudHealthValue: document.getElementById("hud-health-value"),
    hudHungerWrap: document.getElementById("hud-hunger-wrap"),
    hudHungerFill: document.getElementById("hud-hunger-fill"),
    hudHungerValue: document.getElementById("hud-hunger-value"),
    hudFreshnessValue: document.getElementById("hud-freshness-value"),
    hudInventoryValue: document.getElementById("hud-inventory-value"),
    hudInvCap: document.getElementById("hud-inv-cap"),
    hudInvSlots: document.getElementById("hud-inv-slots"),
    hudStoredValue: document.getElementById("hud-stored-value"),
    hudSpoiledValue: document.getElementById("hud-spoiled-value"),
    hudScoreValue: document.getElementById("hud-score-value"),
    hudTimeValue: document.getElementById("hud-time-value"),
    btnPause: document.getElementById("btn-pause"),
    btnMute: document.getElementById("btn-mute"),
    volumeSlider: document.getElementById("volume-slider"),
    pauseModal: document.getElementById("pause-modal"),
    btnResume: document.getElementById("btn-resume"),
    btnRestartPause: document.getElementById("btn-restart-pause"),
    hudObjectives: document.getElementById("hud-objectives"),
    hudObjectivesL2: document.getElementById("hud-objectives-l2"),
    objL2A: document.getElementById("obj-l2-a"),
    objL2ACheck: document.getElementById("obj-l2-a-check"),
    objL2AProgress: document.getElementById("obj-l2-a-progress"),
    objL2B: document.getElementById("obj-l2-b"),
    objL2BCheck: document.getElementById("obj-l2-b-check"),
    objL2BProgress: document.getElementById("obj-l2-b-progress"),
    objStep1: document.getElementById("obj-step-1"),
    objStep1Check: document.getElementById("obj-step-1-check"),
    objStep1Progress: document.getElementById("obj-step-1-progress"),
    objStep2: document.getElementById("obj-step-2"),
    objStep2Check: document.getElementById("obj-step-2-check"),
    objStep2Progress: document.getElementById("obj-step-2-progress"),
    levelCompleteModal: document.getElementById("level-complete-modal"),
    completeTitle: document.getElementById("complete-title"),
    completeDesc: document.getElementById("complete-desc"),
    completeScore: document.getElementById("complete-score"),
    completeStored: document.getElementById("complete-stored"),
    completeTime: document.getElementById("complete-time"),
    completeObjectives: document.getElementById("complete-objectives"),
    btnNextLevel: document.getElementById("btn-next-level"),
    btnCompleteMenu: document.getElementById("btn-complete-menu"),
    gameOverModal: document.getElementById("game-over-modal"),
    gameOverTitle: document.getElementById("gameover-title"),
    gameOverDesc: document.getElementById("gameover-desc"),
    gameOverScore: document.getElementById("gameover-score"),
    gameOverSpoiled: document.getElementById("gameover-spoiled"),
    btnRetryLevel: document.getElementById("btn-retry-level"),
    btnGameOverMenu: document.getElementById("btn-gameover-menu"),
    storageModal: document.getElementById("storage-modal"),
    storageTypeBadge: document.getElementById("storage-type-badge"),
    storageTitle: document.getElementById("storage-title"),
    storageProtection: document.getElementById("storage-protection"),
    storageUsageValue: document.getElementById("storage-usage-value"),
    storageStoredList: document.getElementById("storage-stored-list"),
    storageAvailableList: document.getElementById("storage-available-list"),
    btnCloseStorage: document.getElementById("btn-close-storage"),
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
    state.levelCompleted = false;
    state.gameOver = false;
    state.score = 0;
    state.remainingTime = level.id === 1 ? 150 : 105;
    objectives.reset();
    setPaused(false);
    player.reset();
    if (level.id === 1) {
      player.hunger = 40; // Start below 60% so Step 1 is immediately actionable
    } else {
      player.x = 640;
      player.y = 480; // Clear center corridor between West & East wings
      player.hunger = 55;
    }
    consumeEffects = [];
    interactionToast = { text: "", timer: 0 };
    collisionFeedbackTimer = 0;
    hazardHitCooldown = 0;
    storageUiRefreshTimer = 0;
    activeInteraction = null;
    activeStorageTarget = null;
    keys.left = false;
    keys.right = false;
    keys.up = false;
    keys.down = false;
    closeStorageModal();
    if (ui.levelCompleteModal) {
      ui.levelCompleteModal.hidden = true;
      ui.levelCompleteModal.classList.remove("active");
    }
    if (ui.gameOverModal) {
      ui.gameOverModal.hidden = true;
      ui.gameOverModal.classList.remove("active");
    }
    spawnLevelStorage(level.id);
    spawnLevelObstacles(level.id);
    rebuildSolidCache();
    spawnLevelFood(level.id);
    foodItems.forEach(ensureFoodClearOfObstacles);
    updateHud();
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

  let eventsBound = false;

  function bindEvents() {
    if (eventsBound) {
      return;
    }
    eventsBound = true;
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
      ui.btnBackToMenu.addEventListener("click", () => {
        setPaused(false);
        closeStorageModal();
        showScreen("menu");
      });
    }
    if (ui.btnPause) {
      ui.btnPause.addEventListener("click", () => {
        if (state.screen === "level") {
          setPaused(!state.paused);
        }
      });
    }
    if (ui.btnMute) {
      ui.btnMute.addEventListener("click", () => {
        audio.muted = !audio.muted;
        ui.btnMute.textContent = audio.muted ? "MUTE" : "SFX";
      });
    }
    if (ui.volumeSlider) {
      ui.volumeSlider.addEventListener("input", (event) => {
        audio.volume = Number(event.target.value) / 100;
        if (audio.volume > 0 && audio.muted) {
          audio.muted = false;
          if (ui.btnMute) ui.btnMute.textContent = "SFX";
        }
      });
    }
    if (ui.btnResume) {
      ui.btnResume.addEventListener("click", () => setPaused(false));
    }
    if (ui.btnRestartPause) {
      ui.btnRestartPause.addEventListener("click", () => {
        setPaused(false);
        startLevel(state.currentLevelId);
      });
    }
    if (ui.btnNextLevel) {
      ui.btnNextLevel.addEventListener("click", () => startLevel(2));
    }
    if (ui.btnCompleteMenu) {
      ui.btnCompleteMenu.addEventListener("click", () => {
        if (ui.levelCompleteModal) {
          ui.levelCompleteModal.hidden = true;
          ui.levelCompleteModal.classList.remove("active");
        }
        showScreen("menu");
      });
    }
    if (ui.btnRetryLevel) {
      ui.btnRetryLevel.addEventListener("click", () => startLevel(state.currentLevelId));
    }
    if (ui.btnGameOverMenu) {
      ui.btnGameOverMenu.addEventListener("click", () => {
        if (ui.gameOverModal) {
          ui.gameOverModal.hidden = true;
          ui.gameOverModal.classList.remove("active");
        }
        showScreen("menu");
      });
    }
    if (ui.btnCloseStorage) {
      ui.btnCloseStorage.addEventListener("click", closeStorageModal);
    }

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (openStorage) {
          closeStorageModal();
          return;
        }
        if (state.screen === "level") {
          setPaused(!state.paused);
          return;
        }
        if (state.screen !== "menu") {
          showScreen("menu");
          return;
        }
      }

      const key = event.key.toLowerCase();
      if (key === "p" && state.screen === "level" && !event.repeat && !openStorage) {
        setPaused(!state.paused);
        return;
      }
      if (state.paused) {
        return;
      }
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
        if (state.screen === "level") {
          event.preventDefault();
        }
      }

      if (key === "e" && state.screen === "level" && !event.repeat) {
        if (openStorage) {
          closeStorageModal();
        } else if (activeStorageTarget) {
          openStorageModal(activeStorageTarget);
        } else {
          interactWithNearestFood();
        }
        return;
      }

      if (key === "f" && state.screen === "level" && !event.repeat && !openStorage) {
        pickupNearestFood();
        return;
      }

      if (key === "q" && state.screen === "level" && !event.repeat && !openStorage) {
        if (player.inventory.length > 0) {
          dropFoodFromInventory(player.inventory[player.inventory.length - 1].id);
        }
        return;
      }

      if (openStorage) {
        return;
      }

      if (key === "a" || key === "arrowleft") keys.left = true;
      if (key === "d" || key === "arrowright") keys.right = true;
      if (key === "w" || key === "arrowup") keys.up = true;
      if (key === "s" || key === "arrowdown") keys.down = true;
    });

    window.addEventListener("keyup", (event) => {
      const key = event.key.toLowerCase();
      if (key === "a" || key === "arrowleft") keys.left = false;
      if (key === "d" || key === "arrowright") keys.right = false;
      if (key === "w" || key === "arrowup") keys.up = false;
      if (key === "s" || key === "arrowdown") keys.down = false;
    });

    window.addEventListener("blur", () => {
      keys.left = false;
      keys.right = false;
      keys.up = false;
      keys.down = false;
    });
  }

  function moveToward(current, target, maxDelta) {
    if (current < target) {
      return Math.min(current + maxDelta, target);
    }
    if (current > target) {
      return Math.max(current - maxDelta, target);
    }
    return target;
  }

  function updatePlayer(dt) {
    let inputX = 0;
    let inputY = 0;

    if (keys.left) inputX -= 1;
    if (keys.right) inputX += 1;
    if (keys.up) inputY -= 1;
    if (keys.down) inputY += 1;

    // Normalize diagonal movement so speed stays consistent
    if (inputX !== 0 && inputY !== 0) {
      const inv = 1 / Math.SQRT2;
      inputX *= inv;
      inputY *= inv;
    }

    if (inputX !== 0 || inputY !== 0) {
      const targetVx = inputX * player.maxSpeed;
      const targetVy = inputY * player.maxSpeed;
      player.vx = moveToward(player.vx, targetVx, player.accel * dt);
      player.vy = moveToward(player.vy, targetVy, player.accel * dt);
      if (inputX > 0.05) player.facing = 1;
      if (inputX < -0.05) player.facing = -1;
    } else {
      player.vx = moveToward(player.vx, 0, player.friction * dt);
      player.vy = moveToward(player.vy, 0, player.friction * dt);
    }

    // Axis-separated AABB resolution for smooth corner sliding
    let hitSolid = false;

    // 1. Move & resolve X axis
    player.x += player.vx * dt;
    for (let i = 0; i < solidCache.length; i += 1) {
      const box = solidCache[i];
      const pLeft = player.x + player.hitbox.offsetX;
      const pRight = pLeft + player.hitbox.width;
      const pTop = player.y + player.hitbox.offsetY;
      const pBottom = pTop + player.hitbox.height;

      if (
        pRight > box.x &&
        pLeft < box.x + box.width &&
        pBottom > box.y &&
        pTop < box.y + box.height
      ) {
        if (player.vx > 0) {
          player.x = box.x - (player.hitbox.offsetX + player.hitbox.width);
        } else if (player.vx < 0) {
          player.x = box.x + box.width - player.hitbox.offsetX;
        }
        player.vx = 0;
        hitSolid = true;
      }
    }

    // 2. Move & resolve Y axis
    player.y += player.vy * dt;
    for (let i = 0; i < solidCache.length; i += 1) {
      const box = solidCache[i];
      const pLeft = player.x + player.hitbox.offsetX;
      const pRight = pLeft + player.hitbox.width;
      const pTop = player.y + player.hitbox.offsetY;
      const pBottom = pTop + player.hitbox.height;

      if (
        pRight > box.x &&
        pLeft < box.x + box.width &&
        pBottom > box.y &&
        pTop < box.y + box.height
      ) {
        if (player.vy > 0) {
          player.y = box.y - (player.hitbox.offsetY + player.hitbox.height);
        } else if (player.vy < 0) {
          player.y = box.y + box.height - player.hitbox.offsetY;
        }
        player.vy = 0;
        hitSolid = true;
      }
    }

    if (hitSolid) {
      collisionFeedbackTimer = 0.18;
    } else if (collisionFeedbackTimer > 0) {
      collisionFeedbackTimer = Math.max(0, collisionFeedbackTimer - dt);
    }

    // Clamp player collision box inside playable boundaries
    const minX = PLAY_BOUNDS.left - player.hitbox.offsetX;
    const maxX = PLAY_BOUNDS.right - (player.hitbox.offsetX + player.hitbox.width);
    const minY = PLAY_BOUNDS.top - player.hitbox.offsetY;
    const maxY = PLAY_BOUNDS.bottom - (player.hitbox.offsetY + player.hitbox.height);

    if (player.x < minX) {
      player.x = minX;
      player.vx = 0;
    } else if (player.x > maxX) {
      player.x = maxX;
      player.vx = 0;
    }

    if (player.y < minY) {
      player.y = minY;
      player.vy = 0;
    } else if (player.y > maxY) {
      player.y = maxY;
      player.vy = 0;
    }

    const speed = Math.hypot(player.vx, player.vy);
    player.isMoving = speed > 12;

    if (player.isMoving) {
      player.walkCycle += dt * (6 + (speed / player.maxSpeed) * 6);
      audio.playWalk();
    } else {
      player.walkCycle = 0;
    }
  }

  function getFreshnessColor(freshness) {
    if (freshness > 70) return "#7ec850"; // Fresh
    if (freshness > 40) return "#e3b23c"; // Warning (<=70%)
    if (freshness > 0) return "#d96b38";  // Critical / visibly decaying (<=40%)
    return "#b83b3b";                     // Spoiled (0%)
  }

  function getConditionLabel(item) {
    if (item.spoiled || item.freshness <= 0) return "SPOILED";
    if (item.freshness <= 40) return "DECAYING";
    if (item.freshness <= 70) return "WARNING";
    return "FRESH";
  }

  function setPaused(paused) {
    state.paused = paused;
    if (paused) {
      keys.left = false;
      keys.right = false;
      keys.up = false;
      keys.down = false;
    }
    if (ui.pauseModal) {
      ui.pauseModal.hidden = !paused;
      ui.pauseModal.classList.toggle("active", paused);
    }
    if (ui.btnPause) {
      ui.btnPause.textContent = paused ? "RESUME" : "PAUSE";
    }
  }

  function formatTime(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function updateHud() {
    // Health meter
    if (ui.hudHealthFill && ui.hudHealthValue) {
      const hp = Math.max(0, Math.min(100, Math.round(player.health)));
      ui.hudHealthFill.style.width = `${hp}%`;
      ui.hudHealthValue.textContent = `${hp}%`;
      ui.hudHealthFill.classList.toggle("warning", hp <= 50 && hp > 25);
      ui.hudHealthFill.classList.toggle("critical", hp <= 25);
      if (ui.hudHealthWrap) {
        ui.hudHealthWrap.classList.toggle("critical-pulse", hp <= 25);
      }
    }

    // Hunger meter
    if (ui.hudHungerFill && ui.hudHungerValue) {
      const pct = Math.max(0, Math.min(100, Math.round(player.hunger)));
      ui.hudHungerFill.style.width = `${pct}%`;
      ui.hudHungerValue.textContent = `${pct}%`;
      ui.hudHungerFill.classList.toggle("warning", pct <= 50 && pct > 25);
      ui.hudHungerFill.classList.toggle("critical", pct <= 25);
      if (ui.hudHungerWrap) {
        ui.hudHungerWrap.classList.toggle("critical-pulse", pct <= 25);
      }
    }

    // Food counts & freshness
    const floorItems = foodItems.filter((f) => !f.collected);
    const storedItems = storageUnits.flatMap((u) => u.items);
    const allRemaining = [...floorItems, ...storedItems];
    const spoiledCount = allRemaining.filter((f) => f.spoiled || f.freshness <= 0).length;
    const avgFreshness =
      allRemaining.length > 0
        ? Math.round(
            allRemaining.reduce((sum, f) => sum + f.freshness, 0) / allRemaining.length
          )
        : 0;

    if (ui.hudFreshnessValue) {
      ui.hudFreshnessValue.textContent = `${avgFreshness}%`;
      ui.hudFreshnessValue.classList.toggle("fresh", avgFreshness > 70);
      ui.hudFreshnessValue.classList.toggle("warning", avgFreshness <= 70 && avgFreshness > 40);
      ui.hudFreshnessValue.classList.toggle("spoiled", avgFreshness <= 40);
    }
    if (ui.hudInventoryValue) ui.hudInventoryValue.textContent = String(player.inventory.length);
    if (ui.hudStoredValue) ui.hudStoredValue.textContent = String(storedItems.length);
    if (ui.hudSpoiledValue) ui.hudSpoiledValue.textContent = String(spoiledCount);
    if (ui.hudScoreValue) ui.hudScoreValue.textContent = String(state.score);
    if (ui.hudTimeValue) ui.hudTimeValue.textContent = formatTime(state.remainingTime);

    renderInventoryHud();
    updateObjectives(storedItems.length);
  }

  function updateObjectives(storedCount) {
    if (!ui.hudObjectives) {
      return;
    }
    const isLevel1 = state.currentLevelId === 1;
    ui.hudObjectives.style.display = isLevel1 ? "block" : "none";
    if (ui.hudObjectivesL2) {
      ui.hudObjectivesL2.style.display = isLevel1 ? "none" : "block";
    }
    if (!isLevel1) {
      updateLevel2Objectives();
      return;
    }

    const hungerPct = Math.round(player.hunger);
    if (!objectives.step1Done && hungerPct >= objectives.hungerTarget) {
      objectives.step1Done = true;
      state.score += 50;
      interactionToast = { text: "Objective Complete: Hunger Restored!", timer: 2.5 };
    }
    if (!objectives.step2Done && storedCount >= objectives.storeTarget) {
      objectives.step2Done = true;
      state.score += 100;
      interactionToast = { text: "Objective Complete: Food Stored!", timer: 2.5 };
    }

    if (ui.objStep1) {
      ui.objStep1.classList.toggle("done", objectives.step1Done);
      ui.objStep1.classList.toggle("active", !objectives.step1Done);
    }
    if (ui.objStep1Check) ui.objStep1Check.textContent = objectives.step1Done ? "✓" : "○";
    if (ui.objStep1Progress) {
      ui.objStep1Progress.textContent = objectives.step1Done
        ? "DONE"
        : `${hungerPct}/${objectives.hungerTarget}%`;
    }

    if (ui.objStep2) {
      ui.objStep2.classList.toggle("done", objectives.step2Done);
      ui.objStep2.classList.toggle("active", objectives.step1Done && !objectives.step2Done);
    }
    if (ui.objStep2Check) ui.objStep2Check.textContent = objectives.step2Done ? "✓" : "○";
    if (ui.objStep2Progress) {
      ui.objStep2Progress.textContent = objectives.step2Done
        ? "DONE"
        : `${Math.min(storedCount, objectives.storeTarget)}/${objectives.storeTarget}`;
    }

    if (objectives.step1Done && objectives.step2Done && !state.levelCompleted) {
      completeLevel(1, storedCount);
    }
  }

  function updateLevel2Objectives() {
    const hungerPct = Math.round(player.hunger);
    const objAOk = hungerPct > 50;

    const storedFresh = storageUnits
      .flatMap((u) => u.items)
      .filter((item) => !item.spoiled && item.freshness > 0).length;
    const objBOk = storedFresh >= 5;

    if (ui.objL2A) {
      ui.objL2A.classList.toggle("done", objAOk);
      ui.objL2A.classList.toggle("active", objAOk);
      ui.objL2A.classList.toggle("warn", !objAOk);
    }
    if (ui.objL2ACheck) ui.objL2ACheck.textContent = objAOk ? "✓" : "!";
    if (ui.objL2AProgress) {
      ui.objL2AProgress.textContent = objAOk ? `${hungerPct}% SAFE` : `${hungerPct}% LOW`;
    }

    if (ui.objL2B) {
      ui.objL2B.classList.toggle("done", objBOk);
      ui.objL2B.classList.toggle("active", !objBOk);
      ui.objL2B.classList.toggle("warn", false);
    }
    if (ui.objL2BCheck) ui.objL2BCheck.textContent = objBOk ? "✓" : "○";
    if (ui.objL2BProgress) {
      ui.objL2BProgress.textContent = objBOk ? "DONE" : `${storedFresh}/5`;
    }

    // Complete Level 2 only when BOTH simultaneous objectives are met
    if (objAOk && objBOk && !state.levelCompleted) {
      state.score += 200;
      completeLevel(2, storedFresh);
    }
  }

  function unlockLevel2() {
    const lvl2 = LEVELS.find((l) => l.id === 2);
    if (lvl2) {
      lvl2.unlocked = true;
    }
    if (ui.btnLevel2) {
      ui.btnLevel2.disabled = false;
      ui.btnLevel2.removeAttribute("aria-disabled");
      ui.btnLevel2.classList.remove("locked");
      ui.btnLevel2.classList.add("unlocked");
      const status = ui.btnLevel2.querySelector(".level-status");
      if (status) {
        status.textContent = "UNLOCKED";
        status.classList.remove("locked-text");
        status.classList.add("unlocked-text");
      }
    }
  }

  function triggerGameOver(title, desc) {
    if (state.gameOver || state.levelCompleted) {
      return;
    }
    state.gameOver = true;
    closeStorageModal();
    setPaused(false);
    const floorItems = foodItems.filter((f) => !f.collected);
    const storedItems = storageUnits.flatMap((u) => u.items);
    const spoiledCount = [...floorItems, ...player.inventory, ...storedItems].filter(
      (f) => f.spoiled || f.freshness <= 0
    ).length;

    if (ui.gameOverTitle) ui.gameOverTitle.textContent = title;
    if (ui.gameOverDesc) ui.gameOverDesc.textContent = desc;
    if (ui.gameOverScore) ui.gameOverScore.textContent = String(state.score);
    if (ui.gameOverSpoiled) ui.gameOverSpoiled.textContent = String(spoiledCount);
    if (ui.gameOverModal) {
      ui.gameOverModal.hidden = false;
      ui.gameOverModal.classList.add("active");
    }
    audio.playGameOver();
  }

  function completeLevel(levelId, storedCount) {
    state.levelCompleted = true;
    closeStorageModal();
    audio.playComplete();
    // Reward completing objectives quickly
    const timeBonus = Math.round(state.remainingTime * 2);
    state.score += timeBonus;
    if (levelId === 1) {
      unlockLevel2();
    }
    if (ui.completeTitle) ui.completeTitle.textContent = `LEVEL ${levelId} COMPLETE`;
    if (ui.completeDesc) {
      ui.completeDesc.textContent = `Time bonus: +${timeBonus} pts (${formatTime(state.remainingTime)} remaining)`;
    }
    const maxTime = levelId === 1 ? 150 : 105;
    if (ui.completeTime) ui.completeTime.textContent = formatTime(maxTime - state.remainingTime);
    if (ui.completeObjectives) {
      ui.completeObjectives.textContent =
        levelId === 1
          ? "✓ Step 1: Hunger restored  •  ✓ Step 2: 3 items stored"
          : "✓ Obj A: Hunger > 50%  •  ✓ Obj B: 5 fresh items stored";
    }
    if (ui.completeScore) ui.completeScore.textContent = String(state.score);
    if (ui.completeStored) ui.completeStored.textContent = String(storedCount);
    if (ui.levelCompleteModal) {
      ui.levelCompleteModal.hidden = false;
      ui.levelCompleteModal.classList.add("active");
    }
  }

  function updateHungerHud() {
    updateHud();
  }

  function spawnConsumeEffect(x, y, text, color) {
    const particles = Array.from({ length: 10 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 10 + (Math.random() - 0.5) * 0.4;
      const speed = 55 + Math.random() * 55;
      return {
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        radius: 3 + Math.random() * 2.5,
        color,
      };
    });
    consumeEffects.push({
      x,
      y: y - 24,
      text,
      color: "#a9e067",
      timer: 1.0,
      maxTimer: 1.0,
      particles,
    });
  }

  function pickupNearestFood() {
    if (!activeInteraction) {
      return;
    }
    if (player.inventory.length >= player.maxInventory) {
      interactionToast = {
        text: `Inventory FULL (${player.inventory.length}/${player.maxInventory})!`,
        timer: 2.0,
      };
      return;
    }
    const item = activeInteraction;
    // Prevent duplicate entries
    if (player.inventory.some((i) => i.id === item.id)) {
      return;
    }
    item.collected = true;
    player.inventory.push(item);
    activeInteraction = null;
    spawnConsumeEffect(item.x, item.y, `PICKED UP`, "#8fb359");
    audio.playPickup();
    interactionToast = {
      text: `Picked up ${item.name} (${Math.ceil(item.freshness)}% fresh)`,
      timer: 2.0,
    };
    updateHud();
  }

  function dropFoodFromInventory(itemId) {
    const idx = player.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) {
      return;
    }
    const [item] = player.inventory.splice(idx, 1);
    item.x = player.x + player.facing * 42;
    item.y = player.y - 6;
    ensureFoodClearOfObstacles(item);
    item.collected = false;
    spawnConsumeEffect(item.x, item.y, `DROPPED`, "#d9c273");
    interactionToast = {
      text: `Dropped ${item.name} (${Math.ceil(item.freshness)}% fresh)`,
      timer: 2.0,
    };
    updateHud();
    if (openStorage) {
      renderStorageModal();
    }
  }

  function renderInventoryHud() {
    if (!ui.hudInvCap || !ui.hudInvSlots) {
      return;
    }
    ui.hudInvCap.textContent = `INV ${player.inventory.length}/${player.maxInventory}`;
    ui.hudInvSlots.innerHTML = "";

    for (let i = 0; i < player.maxInventory; i += 1) {
      const item = player.inventory[i];
      const slot = document.createElement("div");
      if (!item) {
        slot.className = "inv-slot empty";
        slot.textContent = "EMPTY";
      } else {
        slot.className = "inv-slot";
        const name = document.createElement("span");
        name.textContent = item.name.replace("Fresh ", "");
        const fresh = document.createElement("span");
        fresh.className = "inv-slot-fresh";
        fresh.style.color = getFreshnessColor(item.freshness);
        fresh.textContent = item.spoiled ? "0%" : `${Math.ceil(item.freshness)}%`;
        const dropBtn = document.createElement("button");
        dropBtn.type = "button";
        dropBtn.className = "inv-drop-btn";
        dropBtn.textContent = "Drop";
        dropBtn.addEventListener("click", () => dropFoodFromInventory(item.id));
        slot.appendChild(name);
        slot.appendChild(fresh);
        slot.appendChild(dropBtn);
      }
      ui.hudInvSlots.appendChild(slot);
    }
  }

  function interactWithNearestFood() {
    if (!activeInteraction) {
      return;
    }
    const item = activeInteraction;
    if (item.spoiled || item.freshness <= 0) {
      interactionToast = {
        text: `${item.name} is SPOILED — Cannot consume!`,
        timer: 2.6,
      };
      return;
    }

    const gain = item.hungerRestore;
    player.hunger = Math.min(player.maxHunger, player.hunger + gain);
    player.consumeAnimTimer = 0.35;
    item.collected = true;
    activeInteraction = null;
    state.score += Math.round(gain * (0.5 + item.freshness / 100));

    spawnConsumeEffect(item.x, item.y, `+${gain} HUNGER`, item.color || "#8fb359");
    audio.playConsume();
    updateHud();

    interactionToast = {
      text: `Consumed ${item.name} (+${gain} Hunger)`,
      timer: 2.4,
    };
  }

  function openStorageModal(unit) {
    openStorage = unit;
    audio.playStorage();
    keys.left = false;
    keys.right = false;
    keys.up = false;
    keys.down = false;
    if (ui.storageModal) {
      ui.storageModal.hidden = false;
      ui.storageModal.classList.add("active");
    }
    renderStorageModal();
  }

  function closeStorageModal() {
    openStorage = null;
    if (ui.storageModal) {
      ui.storageModal.hidden = true;
      ui.storageModal.classList.remove("active");
    }
  }

  function depositFoodToStorage(itemId) {
    if (!openStorage) {
      return;
    }
    const def = STORAGE_TYPES[openStorage.type];
    if (openStorage.items.length >= def.capacity) {
      interactionToast = { text: `${openStorage.name} is FULL!`, timer: 2.0 };
      return;
    }
    const item =
      player.inventory.find((f) => f.id === itemId) ||
      foodItems.find((f) => f.id === itemId && !f.collected);
    if (!item) {
      return;
    }
    // Prevent duplicate entries in storage
    if (openStorage.items.some((s) => s.id === item.id)) {
      return;
    }
    const invIdx = player.inventory.findIndex((f) => f.id === item.id);
    if (invIdx !== -1) {
      player.inventory.splice(invIdx, 1);
    }
    item.collected = true;
    openStorage.items.push(item);

    // Award points for storing fresh food + bonus for high freshness
    if (!item.spoiled && item.freshness > 0) {
      const bonus = item.freshness >= 70 ? 15 : 0;
      const pts = 25 + bonus;
      state.score += pts;
      interactionToast = {
        text: `Stored ${item.name} (+${pts} pts${bonus ? " Fresh Bonus!" : ""})`,
        timer: 2.2,
      };
    } else {
      interactionToast = {
        text: `Stored ${item.name} in ${openStorage.name}`,
        timer: 2.0,
      };
    }
    renderStorageModal();
    updateHud();
  }

  function retrieveFoodFromStorage(itemId) {
    if (!openStorage) {
      return;
    }
    const index = openStorage.items.findIndex((f) => f.id === itemId);
    if (index === -1) {
      return;
    }
    const [item] = openStorage.items.splice(index, 1);
    const offsetX = openStorage.x < GAME_CONFIG.width / 2 ? 95 : -95;
    item.x = openStorage.x + offsetX + (Math.random() - 0.5) * 32;
    item.y = openStorage.y + 40 + (Math.random() - 0.5) * 24;
    item.collected = false;
    interactionToast = {
      text: `Retrieved ${item.name} (${Math.ceil(item.freshness)}% fresh)`,
      timer: 2.0,
    };
    renderStorageModal();
  }

  function renderStorageModal() {
    if (!openStorage || !ui.storageStoredList || !ui.storageAvailableList) {
      return;
    }
    const def = STORAGE_TYPES[openStorage.type];
    const isFull = openStorage.items.length >= def.capacity;

    if (ui.storageTypeBadge) ui.storageTypeBadge.textContent = def.label;
    if (ui.storageTitle) ui.storageTitle.textContent = openStorage.name;
    if (ui.storageProtection) ui.storageProtection.textContent = def.protectionText;
    if (ui.storageUsageValue) {
      ui.storageUsageValue.textContent = `${openStorage.items.length} / ${def.capacity}`;
    }

    // Stored items list
    ui.storageStoredList.innerHTML = "";
    if (openStorage.items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "storage-empty";
      empty.textContent = "No food stored yet.";
      ui.storageStoredList.appendChild(empty);
    } else {
      openStorage.items.forEach((item) => {
        const row = document.createElement("div");
        row.className = "storage-item";

        const info = document.createElement("div");
        info.className = "storage-item-info";

        const name = document.createElement("span");
        name.className = "storage-item-name";
        name.textContent = item.name;

        const fresh = document.createElement("span");
        fresh.className = "storage-item-freshness";
        fresh.style.color = getFreshnessColor(item.freshness);
        fresh.textContent = item.spoiled
          ? "0% SPOILED"
          : `${Math.ceil(item.freshness)}% fresh`;

        info.appendChild(name);
        info.appendChild(fresh);

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "storage-action-btn retrieve";
        btn.textContent = "Retrieve";
        btn.addEventListener("click", () => retrieveFoodFromStorage(item.id));

        row.appendChild(info);
        row.appendChild(btn);
        ui.storageStoredList.appendChild(row);
      });
    }

    // Available floor items list
    const floorItems = foodItems.filter((f) => !f.collected);
    ui.storageAvailableList.innerHTML = "";
    if (floorItems.length === 0) {
      const empty = document.createElement("div");
      empty.className = "storage-empty";
      empty.textContent = "No food on the floor.";
      ui.storageAvailableList.appendChild(empty);
    } else {
      floorItems.forEach((item) => {
        const row = document.createElement("div");
        row.className = "storage-item";

        const info = document.createElement("div");
        info.className = "storage-item-info";

        const name = document.createElement("span");
        name.className = "storage-item-name";
        name.textContent = item.name;

        const fresh = document.createElement("span");
        fresh.className = "storage-item-freshness";
        fresh.style.color = getFreshnessColor(item.freshness);
        fresh.textContent = item.spoiled
          ? "0% SPOILED"
          : `${Math.ceil(item.freshness)}% fresh`;

        info.appendChild(name);
        info.appendChild(fresh);

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "storage-action-btn";
        btn.textContent = isFull ? "Full" : "Deposit";
        btn.disabled = isFull;
        btn.addEventListener("click", () => depositFoodToStorage(item.id));

        row.appendChild(info);
        row.appendChild(btn);
        ui.storageAvailableList.appendChild(row);
      });
    }
  }

  function updateFood(dt) {
    let nearest = null;
    let nearestDist = INTERACT_DISTANCE;
    const playerCenterY = player.y - 24;

    foodItems.forEach((item) => {
      if (item.collected) {
        return;
      }

      if (!item.spoiled) {
        item.spoilTimer += dt;
        item.freshness = Math.max(0, item.freshness - item.spoilRate * dt);
        if (item.freshness <= 0) {
          item.freshness = 0;
          item.spoiled = true;
          state.score = Math.max(0, state.score - 20);
          audio.playSpoilWarning();
          interactionToast = { text: `${item.name} spoiled! (-20 pts)`, timer: 2.2 };
        }
      }

      const dist = Math.hypot(player.x - item.x, playerCenterY - item.y);
      item.hovered = false;
      if (item.interactable && dist < nearestDist) {
        nearestDist = dist;
        nearest = item;
      }
    });

    if (nearest) {
      nearest.hovered = true;
    }
    activeInteraction = nearest;

    // Update player inventory items independently (normal spoilage rate)
    player.inventory.forEach((item) => {
      if (!item.spoiled) {
        item.spoilTimer += dt;
        item.freshness = Math.max(0, item.freshness - item.spoilRate * dt);
        if (item.freshness <= 0) {
          item.freshness = 0;
          item.spoiled = true;
          state.score = Math.max(0, state.score - 20);
          audio.playSpoilWarning();
          interactionToast = { text: `${item.name} spoiled! (-20 pts)`, timer: 2.2 };
        }
      }
    });

    // Update storage units: reduced spoilage for stored food & player proximity
    let nearestStorage = null;
    let nearestStorageDist = 110;
    storageUnits.forEach((unit) => {
      const def = STORAGE_TYPES[unit.type];
      unit.items.forEach((item) => {
        if (!item.spoiled) {
          item.spoilTimer += dt;
          item.freshness = Math.max(
            0,
            item.freshness - item.spoilRate * def.spoilMultiplier * dt
          );
          if (item.freshness <= 0) {
            item.freshness = 0;
            item.spoiled = true;
          }
        }
      });

      unit.hovered = false;
      const dist = Math.hypot(player.x - unit.x, playerCenterY - unit.y);
      if (dist < nearestStorageDist) {
        nearestStorageDist = dist;
        nearestStorage = unit;
      }
    });

    if (nearestStorage) {
      nearestStorage.hovered = true;
    }
    activeStorageTarget = nearestStorage;

    if (openStorage) {
      storageUiRefreshTimer += dt;
      if (storageUiRefreshTimer >= 0.25) {
        storageUiRefreshTimer = 0;
        renderStorageModal();
      }
    }

    if (interactionToast.timer > 0) {
      interactionToast.timer = Math.max(0, interactionToast.timer - dt);
    }

    if (player.consumeAnimTimer > 0) {
      player.consumeAnimTimer = Math.max(0, player.consumeAnimTimer - dt);
    }

    consumeEffects.forEach((effect) => {
      effect.timer -= dt;
      effect.y -= 36 * dt;
      effect.particles.forEach((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 180 * dt;
      });
    });
    consumeEffects = consumeEffects.filter((effect) => effect.timer > 0);
  }

  function updateDynamicHazards(dt) {
    if (hazardHitCooldown > 0) {
      hazardHitCooldown = Math.max(0, hazardHitCooldown - dt);
    }

    // 1. Update moving hazard objects on predictable sine patrol paths
    movingHazards.forEach((h) => {
      if (h.axis === "x") {
        h.x = h.origin + Math.sin(state.elapsedTime * h.speed + h.phase) * h.range;
      } else {
        h.y = h.origin + Math.sin(state.elapsedTime * h.speed + h.phase) * h.range;
      }

      const dist = Math.hypot(player.x - h.x, player.y - 24 - h.y);
      if (dist < h.radius + 18 && hazardHitCooldown <= 0) {
        player.health = Math.max(0, player.health - 12);
        hazardHitCooldown = 1.0;
        collisionFeedbackTimer = 0.25;
        interactionToast = { text: "Hit by hazard drone! -12 HP", timer: 1.6 };
      }
    });

    // 2. Update temporary blocked pathway gates
    tempGates.forEach((g) => {
      const t = (state.elapsedTime + g.phase) % g.cycle;
      if (t < 4.5) {
        g.state = "open";
      } else if (t < 6.0) {
        g.state = "warning";
      } else {
        g.state = "closed";
      }

      // Solid collision with player only while gate is closed
      if (g.state === "closed") {
        const pLeft = player.x + player.hitbox.offsetX;
        const pRight = pLeft + player.hitbox.width;
        const pTop = player.y + player.hitbox.offsetY;
        const pBottom = pTop + player.hitbox.height;
        if (
          pRight > g.x &&
          pLeft < g.x + g.width &&
          pBottom > g.y &&
          pTop < g.y + g.height
        ) {
          if (player.x < g.x + g.width / 2) {
            player.x = g.x - (player.hitbox.offsetX + player.hitbox.width);
          } else {
            player.x = g.x + g.width - player.hitbox.offsetX;
          }
          player.vx = 0;
          collisionFeedbackTimer = 0.18;
        }
      }
    });

    // 3. Spoilage zones accelerate deterioration for nearby floor food
    if (dangerZones.length > 0) {
      foodItems.forEach((item) => {
        if (item.collected || item.spoiled) return;
        for (let i = 0; i < dangerZones.length; i += 1) {
          const dz = dangerZones[i];
          if (Math.hypot(item.x - dz.x, item.y - dz.y) < dz.radius + 75) {
            item.freshness = Math.max(0, item.freshness - item.spoilRate * 1.2 * dt);
            if (item.freshness <= 0) {
              item.freshness = 0;
              item.spoiled = true;
            }
            break;
          }
        }
      });
    }
  }

  function update(dt) {
    state.elapsedTime += dt;
    if (audio.stepCooldown > 0) {
      audio.stepCooldown = Math.max(0, audio.stepCooldown - dt);
    }

    dustParticles.forEach((p) => {
      p.y += p.speedY * dt;
      if (p.y < -10) {
        p.y = GAME_CONFIG.height + 10;
      }
    });

    if (state.screen === "level" && !state.paused && !state.levelCompleted && !state.gameOver) {
      state.remainingTime = Math.max(0, state.remainingTime - dt);
      if (state.remainingTime <= 0) {
        updateHud();
        triggerGameOver("TIME EXPIRED", "You ran out of time before securing the food supply.");
        return;
      }

      player.hunger = Math.max(0, player.hunger - 1.2 * dt);
      if (player.hunger <= 0) {
        player.health = Math.max(0, player.health - 3.0 * dt);
      }

      // Danger zones slowly damage player health
      for (let i = 0; i < dangerZones.length; i += 1) {
        const dz = dangerZones[i];
        const dist = Math.hypot(player.x - dz.x, player.y - dz.y);
        if (dist < dz.radius) {
          player.health = Math.max(0, player.health - 10 * dt);
        }
      }

      if (player.health <= 0) {
        updateHud();
        triggerGameOver("SURVIVOR DOWN", "Your health reached zero. Try again!");
        return;
      }

      // Lose if required food storage objective becomes impossible
      const freshRemaining = [
        ...foodItems.filter((f) => !f.collected),
        ...player.inventory,
        ...storageUnits.flatMap((u) => u.items),
      ].filter((f) => !f.spoiled && f.freshness > 0).length;

      if (state.currentLevelId === 1 && !objectives.step2Done && freshRemaining < 3) {
        updateHud();
        triggerGameOver(
          "OBJECTIVE IMPOSSIBLE",
          "Too much food spoiled to store 3 fresh items."
        );
        return;
      }
      if (state.currentLevelId === 2 && freshRemaining < 5) {
        updateHud();
        triggerGameOver(
          "OBJECTIVE IMPOSSIBLE",
          "Too much food spoiled to store 5 fresh items."
        );
        return;
      }

      if (!openStorage) {
        updatePlayer(dt);
      }
      updateDynamicHazards(dt);
      updateFood(dt);
      updateHud();
    }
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

  function drawPlayer() {
    const px = player.x;
    const py = player.y;
    const facing = player.facing;
    const swing = player.isMoving ? Math.sin(player.walkCycle) : 0;
    const bob = player.isMoving ? Math.abs(Math.cos(player.walkCycle)) * 3.5 : Math.sin(state.elapsedTime * 3) * 1.1;

    ctx.save();
    ctx.translate(px, py);

    // Ground contact shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle collision feedback ring when bumping into an obstacle
    if (collisionFeedbackTimer > 0) {
      ctx.strokeStyle = `rgba(217, 155, 56, ${(collisionFeedbackTimer / 0.18 * 0.85).toFixed(2)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 27, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Flip horizontally based on facing direction
    ctx.scale(facing, 1);

    // Back leg
    ctx.save();
    ctx.translate(-5, -18 - bob * 0.4);
    ctx.rotate(-swing * 0.45);
    ctx.fillStyle = "#1b3140";
    ctx.fillRect(-5, 0, 10, 18);
    ctx.fillStyle = "#1f1d1a";
    ctx.fillRect(-6, 15, 13, 6);
    ctx.restore();

    // Backpack (behind torso)
    ctx.fillStyle = "#5b6d49";
    ctx.strokeStyle = "#141a12";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-21, -46 - bob, 13, 24, 4);
    ctx.fill();
    ctx.stroke();

    // Front leg
    ctx.save();
    ctx.translate(5, -18 - bob * 0.4);
    ctx.rotate(swing * 0.45);
    ctx.fillStyle = "#26485e";
    ctx.fillRect(-5, 0, 10, 18);
    ctx.fillStyle = "#2a2723";
    ctx.fillRect(-6, 15, 13, 6);
    ctx.restore();

    // Torso (distinct teal-blue survival jacket)
    ctx.fillStyle = "#2f7c99";
    ctx.strokeStyle = "#0e1d24";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-13, -48 - bob, 26, 32, 6);
    ctx.fill();
    ctx.stroke();

    // High-visibility chest strap
    ctx.fillStyle = "#d9c273";
    ctx.fillRect(-11, -38 - bob, 22, 4);
    ctx.fillRect(-4, -48 - bob, 4, 24);

    // Front arm
    ctx.save();
    ctx.translate(2, -43 - bob);
    ctx.rotate(swing * 0.5);
    ctx.fillStyle = "#3b92b2";
    ctx.strokeStyle = "#0e1d24";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-4, 0, 8, 20, 3);
    ctx.fill();
    ctx.stroke();
    // Gloved hand
    ctx.fillStyle = "#26231f";
    ctx.beginPath();
    ctx.arc(0, 20, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Head
    ctx.fillStyle = "#e2bfa0";
    ctx.strokeStyle = "#241911";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(1, -57 - bob, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = "#161a1d";
    ctx.beginPath();
    ctx.arc(5, -58 - bob, 2, 0, Math.PI * 2);
    ctx.fill();

    // Survival beanie / cap with headlamp
    ctx.fillStyle = "#224657";
    ctx.beginPath();
    ctx.arc(0, -60 - bob, 11.5, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#0e1d24";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Headlamp accent
    ctx.fillStyle = "#e8f2a2";
    ctx.beginPath();
    ctx.arc(10, -62 - bob, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawFoodItem(item) {
    const { x, y, type, freshness, spoiled, hovered } = item;
    const bob = Math.sin(state.elapsedTime * 2.5 + item.id * 1.1) * 1.8;

    ctx.save();
    ctx.translate(x, y + bob);

    // Ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
    ctx.beginPath();
    ctx.ellipse(0, 14 - bob, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Interactable highlight ring
    if (hovered) {
      ctx.strokeStyle = "rgba(143, 179, 89, 0.9)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 14 - bob, 27, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Visual dim/spoilage tint when low freshness
    if (spoiled) {
      ctx.globalAlpha = 0.65;
    }

    switch (type) {
      case "apple": {
        // Red apple body
        ctx.fillStyle = spoiled ? "#5c4a3e" : "#cc3f35";
        ctx.strokeStyle = "#260f0d";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 2, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Shine
        ctx.fillStyle = "rgba(255, 210, 200, 0.35)";
        ctx.beginPath();
        ctx.ellipse(-4, -3, 3.5, 5, -0.4, 0, Math.PI * 2);
        ctx.fill();
        // Stem
        ctx.strokeStyle = "#5c3b1f";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(2, -18);
        ctx.stroke();
        // Leaf
        ctx.fillStyle = spoiled ? "#6b663e" : "#6ab547";
        ctx.beginPath();
        ctx.ellipse(6, -13, 6, 3, -0.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case "bread": {
        // Loaf body
        ctx.fillStyle = spoiled ? "#6e6850" : "#c79148";
        ctx.strokeStyle = "#3b260f";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-20, -9, 40, 22, [12, 12, 5, 5]);
        ctx.fill();
        ctx.stroke();
        // Top score lines
        ctx.strokeStyle = spoiled ? "#51503c" : "#8f6025";
        ctx.lineWidth = 2;
        for (let sx = -10; sx <= 10; sx += 10) {
          ctx.beginPath();
          ctx.moveTo(sx - 3, -5);
          ctx.lineTo(sx + 3, 2);
          ctx.stroke();
        }
        break;
      }

      case "meat": {
        // Raw steak cut
        ctx.fillStyle = spoiled ? "#615153" : "#b8444e";
        ctx.strokeStyle = "#331418";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-20, -8, 40, 21, 9);
        ctx.fill();
        ctx.stroke();
        // Fat trim & bone
        ctx.strokeStyle = spoiled ? "#948c7e" : "#ebd8ce";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-12, -2);
        ctx.quadraticCurveTo(0, 6, 12, -2);
        ctx.stroke();
        ctx.fillStyle = spoiled ? "#a69e8d" : "#f0ebe1";
        ctx.beginPath();
        ctx.arc(-10, 4, 4.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case "milk": {
        // Milk carton
        ctx.fillStyle = spoiled ? "#9aa392" : "#e5ecef";
        ctx.strokeStyle = "#2b383d";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-12, -10, 24, 26, 2);
        ctx.fill();
        ctx.stroke();
        // Gable top
        ctx.fillStyle = spoiled ? "#78877c" : "#6ea5c2";
        ctx.beginPath();
        ctx.moveTo(-12, -10);
        ctx.lineTo(0, -19);
        ctx.lineTo(12, -10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Label stripe
        ctx.fillStyle = spoiled ? "#5a6658" : "#4b8cb0";
        ctx.fillRect(-10, 0, 20, 9);
        break;
      }

      case "vegetables": {
        // Leafy bundle & carrot
        ctx.fillStyle = spoiled ? "#5a613a" : "#4e9c46";
        ctx.strokeStyle = "#1f381b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-8, 2, 9, 0, Math.PI * 2);
        ctx.arc(6, 0, 10, 0, Math.PI * 2);
        ctx.arc(-1, -6, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Carrot accent
        ctx.fillStyle = spoiled ? "#7d603c" : "#e07e34";
        ctx.beginPath();
        ctx.moveTo(2, 11);
        ctx.lineTo(17, 1);
        ctx.lineTo(19, 8);
        ctx.closePath();
        ctx.fill();
        break;
      }
    }

    ctx.globalAlpha = 1;

    // Mold spots & visual decay appearance when freshness is <= 40%
    if (freshness <= 40) {
      ctx.fillStyle = spoiled ? "rgba(86, 102, 52, 0.9)" : "rgba(116, 138, 69, 0.85)";
      ctx.beginPath();
      ctx.arc(-6, -1, 2.8, 0, Math.PI * 2);
      ctx.arc(7, 4, 3.2, 0, Math.PI * 2);
      ctx.arc(1, -6, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Subtle rising odor wisps
      const wispOffset = (state.elapsedTime * 18 + item.id * 7) % 16;
      ctx.strokeStyle = spoiled ? "rgba(128, 152, 74, 0.65)" : "rgba(170, 184, 96, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-7, -14 - wispOffset * 0.6);
      ctx.quadraticCurveTo(-11, -20 - wispOffset * 0.6, -6, -24 - wispOffset * 0.6);
      ctx.moveTo(7, -12 - wispOffset * 0.5);
      ctx.quadraticCurveTo(11, -18 - wispOffset * 0.5, 6, -22 - wispOffset * 0.5);
      ctx.stroke();
    }

    // Freshness indicator bar above the food
    const barW = 54;
    const barH = 8;
    const barX = -barW / 2;
    const barY = -36;
    const pct = Math.max(0, Math.min(1, freshness / item.maxFreshness));
    const barColor = getFreshnessColor(freshness);

    ctx.fillStyle = "rgba(10, 14, 10, 0.9)";
    ctx.strokeStyle = freshness <= 70 && !spoiled ? barColor : "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = freshness <= 70 && !spoiled ? 1.5 : 1;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 3);
    ctx.fill();
    ctx.stroke();

    if (pct > 0) {
      ctx.fillStyle = barColor;
      ctx.beginPath();
      ctx.roundRect(barX + 1, barY + 1, Math.max(2, (barW - 2) * pct), barH - 2, 2);
      ctx.fill();
    }

    // Warning badge when freshness is <= 70% (and not yet spoiled)
    if (freshness <= 70 && !spoiled) {
      const pulse = 0.72 + Math.sin(state.elapsedTime * 7 + item.id) * 0.28;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = barColor;
      ctx.beginPath();
      ctx.arc(barX + barW + 8, barY + barH / 2, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = "center";
      ctx.font = "800 9px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "#141008";
      ctx.fillText("!", barX + barW + 8, barY + barH / 2 + 3);
      ctx.restore();
    }

    // Numeric freshness label
    ctx.textAlign = "center";
    ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = spoiled ? "#e06c65" : barColor;
    ctx.fillText(spoiled ? "0% SPOILED" : `${Math.ceil(freshness)}%`, 0, barY - 4);

    // Interaction prompt when player is nearby
    if (hovered) {
      const promptText = spoiled
        ? "SPOILED • [F] PICK UP"
        : `[E] EAT (+${item.hungerRestore}) • [F] TAKE`;
      const promptW = spoiled ? 128 : 138;
      ctx.fillStyle = "rgba(12, 18, 12, 0.92)";
      ctx.strokeStyle = spoiled ? "#c94c44" : "#8fb359";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-promptW / 2, barY - 34, promptW, 20, 4);
      ctx.fill();
      ctx.stroke();
      ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = spoiled ? "#f2a7a2" : "#e8f0df";
      ctx.fillText(promptText, 0, barY - 21);
    }

    ctx.restore();
  }

  function drawInteractionToast() {
    if (interactionToast.timer <= 0 || !interactionToast.text) {
      return;
    }
    const alpha = Math.min(1, interactionToast.timer * 2);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(12, 17, 12, 0.92)";
    ctx.strokeStyle = "#8fb359";
    ctx.lineWidth = 1.5;
    const w = 300;
    const h = 38;
    const x = (GAME_CONFIG.width - w) / 2;
    const y = GAME_CONFIG.height - 64;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 5);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.font = "600 14px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#edf2e6";
    ctx.fillText(interactionToast.text, GAME_CONFIG.width / 2, y + 24);
    ctx.restore();
  }

  function drawObstacle(obs) {
    const { x, y, width, height, type, label } = obs;

    ctx.save();
    // Ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
    ctx.fillRect(x + 6, y + height - 2, width - 4, 10);

    if (type === "table") {
      // Wooden prep table
      ctx.fillStyle = "#5c4228";
      ctx.strokeStyle = "#2b1d10";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, 4);
      ctx.fill();
      ctx.stroke();

      // Tabletop highlight
      ctx.fillStyle = "#735334";
      ctx.fillRect(x + 4, y + 4, width - 8, 12);

      // Table legs
      ctx.fillStyle = "#3a2817";
      ctx.fillRect(x + 8, y + height - 10, 10, 10);
      ctx.fillRect(x + width - 18, y + height - 10, 10, 10);
    } else if (type === "shelf") {
      // Metal storage shelf
      ctx.fillStyle = "#2d3830";
      ctx.strokeStyle = "#18201a";
      ctx.lineWidth = 2.5;
      ctx.fillRect(x, y, width, height);
      ctx.strokeRect(x, y, width, height);

      // Cans/jars on shelf
      ctx.fillStyle = "#5f705c";
      ctx.fillRect(x + 14, y + 6, 14, 18);
      ctx.fillStyle = "#8a6845";
      ctx.fillRect(x + 36, y + 4, 18, 20);
      ctx.fillStyle = "#4b6978";
      ctx.fillRect(x + width - 34, y + 6, 16, 18);
    } else {
      // Low concrete divider wall
      ctx.fillStyle = "#2a312b";
      ctx.strokeStyle = "#141815";
      ctx.lineWidth = 2.5;
      ctx.fillRect(x, y, width, height);
      ctx.strokeRect(x, y, width, height);

      ctx.fillStyle = "#3a443c";
      ctx.fillRect(x + 2, y + 2, width - 4, 8);
    }

    if (label) {
      ctx.textAlign = "center";
      ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "rgba(232, 240, 223, 0.7)";
      ctx.fillText(label, x + width / 2, y + height / 2 + 4);
    }

    ctx.restore();
  }

  function drawStorageUnit(unit) {
    const def = STORAGE_TYPES[unit.type];
    const { x, y, width, height, type, hovered, items } = unit;
    const left = x - width / 2;
    const top = y - height / 2;

    ctx.save();

    // Ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
    ctx.beginPath();
    ctx.ellipse(x, top + height + 2, width * 0.54, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Highlight outline when player is nearby
    if (hovered) {
      ctx.strokeStyle = type === "fridge" ? "#7ac7e0" : "#8fb359";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(left - 5, top - 5, width + 10, height + 10, 8);
      ctx.stroke();
    }

    if (type === "fridge") {
      // Refrigerator body
      ctx.fillStyle = "#b8cbd1";
      ctx.strokeStyle = "#26363d";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(left, top, width, height, 6);
      ctx.fill();
      ctx.stroke();

      // Freezer door divider
      ctx.strokeStyle = "#4d6670";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(left + 4, top + height * 0.34);
      ctx.lineTo(left + width - 4, top + height * 0.34);
      ctx.stroke();

      // Handles
      ctx.fillStyle = "#566a73";
      ctx.fillRect(left + width - 16, top + 12, 5, 18);
      ctx.fillRect(left + width - 16, top + height * 0.42, 5, 28);

      // Cold status LED
      ctx.fillStyle = "#62d4f0";
      ctx.beginPath();
      ctx.arc(left + 16, top + 14, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Regular storage crate
      ctx.fillStyle = "#6b4e2f";
      ctx.strokeStyle = "#2b1d10";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(left, top, width, height, 4);
      ctx.fill();
      ctx.stroke();

      // Slats & diagonal brace
      ctx.strokeStyle = "#4a331d";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(left + 4, top + height * 0.35);
      ctx.lineTo(left + width - 4, top + height * 0.35);
      ctx.moveTo(left + 4, top + height * 0.7);
      ctx.lineTo(left + width - 4, top + height * 0.7);
      ctx.moveTo(left + 8, top + height - 8);
      ctx.lineTo(left + width - 8, top + 8);
      ctx.stroke();
    }

    // Usage badge above unit
    const badgeY = top - 16;
    ctx.fillStyle = "rgba(12, 18, 12, 0.9)";
    ctx.strokeStyle = type === "fridge" ? "rgba(122, 199, 224, 0.7)" : "rgba(143, 179, 89, 0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 36, badgeY - 11, 72, 20, 4);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#edf2e6";
    ctx.fillText(`${type === "fridge" ? "FRIDGE" : "CRATE"} ${items.length}/${def.capacity}`, x, badgeY + 2);

    // Open prompt when close
    if (hovered && !openStorage) {
      ctx.fillStyle = "rgba(12, 18, 12, 0.94)";
      ctx.strokeStyle = type === "fridge" ? "#7ac7e0" : "#8fb359";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x - 56, badgeY - 36, 112, 20, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#e8f0df";
      ctx.fillText("[E] OPEN STORAGE", x, badgeY - 23);
    }

    ctx.restore();
  }

  function drawConsumeEffects() {
    consumeEffects.forEach((effect) => {
      const alpha = Math.max(0, effect.timer / effect.maxTimer);
      ctx.save();
      ctx.globalAlpha = alpha;

      effect.particles.forEach((p) => {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.textAlign = "center";
      ctx.font = "800 14px 'Segoe UI', system-ui, sans-serif";
      ctx.strokeStyle = "rgba(0, 0, 0, 0.75)";
      ctx.lineWidth = 3;
      ctx.strokeText(effect.text, effect.x, effect.y);
      ctx.fillStyle = effect.color;
      ctx.fillText(effect.text, effect.x, effect.y);
      ctx.restore();
    });
  }

  function render() {
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);
    drawEnvironment();

    if (state.screen === "level") {
      // Subtle floor boundary outline during active play
      ctx.save();
      ctx.strokeStyle = "rgba(143, 179, 89, 0.16)";
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.strokeRect(
        PLAY_BOUNDS.left,
        PLAY_BOUNDS.top,
        PLAY_BOUNDS.right - PLAY_BOUNDS.left,
        PLAY_BOUNDS.bottom - PLAY_BOUNDS.top
      );
      ctx.restore();

      // Level 2 food collection zones
      foodZones.forEach((z) => {
        ctx.save();
        ctx.fillStyle = "rgba(143, 179, 89, 0.06)";
        ctx.strokeStyle = "rgba(143, 179, 89, 0.28)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.roundRect(z.x, z.y, z.width, z.height, 8);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = "center";
        ctx.font = "700 11px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "rgba(185, 210, 148, 0.55)";
        ctx.fillText(z.label, z.x + z.width / 2, z.y + 18);
        ctx.restore();
      });

      // Level 2 environmental danger zones (heat / spoilage leaks)
      dangerZones.forEach((dz) => {
        const pulse = 0.72 + Math.sin(state.elapsedTime * 5 + dz.x) * 0.28;
        ctx.save();
        const grad = ctx.createRadialGradient(dz.x, dz.y, 6, dz.x, dz.y, dz.radius);
        grad.addColorStop(0, `rgba(220, 74, 48, ${(0.38 * pulse).toFixed(2)})`);
        grad.addColorStop(1, "rgba(220, 74, 48, 0.02)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(dz.x, dz.y, dz.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(235, 102, 72, ${(0.65 * pulse).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "#f2b2a5";
        ctx.fillText(dz.label, dz.x, dz.y + 4);
        ctx.restore();
      });

      // Temporary blocked pathway gates
      tempGates.forEach((g) => {
        ctx.save();
        if (g.state === "closed") {
          ctx.fillStyle = "#b84339";
          ctx.strokeStyle = "#330e0b";
          ctx.lineWidth = 2;
          ctx.fillRect(g.x, g.y, g.width, g.height);
          ctx.strokeRect(g.x, g.y, g.width, g.height);
          ctx.strokeStyle = "#f2c14e";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(g.x + 4, g.y + g.height / 2);
          ctx.lineTo(g.x + g.width - 4, g.y + g.height / 2);
          ctx.stroke();
        } else if (g.state === "warning") {
          const blink = 0.4 + Math.abs(Math.sin(state.elapsedTime * 10)) * 0.5;
          ctx.fillStyle = `rgba(227, 178, 60, ${blink.toFixed(2)})`;
          ctx.strokeStyle = "#e3b23c";
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.fillRect(g.x, g.y, g.width, g.height);
          ctx.strokeRect(g.x, g.y, g.width, g.height);
        } else {
          ctx.strokeStyle = "rgba(143, 179, 89, 0.25)";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(g.x, g.y, g.width, g.height);
        }
        ctx.restore();
      });

      // Moving hazard drones + patrol track warning line
      movingHazards.forEach((h) => {
        ctx.save();
        ctx.strokeStyle = "rgba(235, 102, 72, 0.28)";
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(h.origin - h.range, h.y);
        ctx.lineTo(h.origin + h.range, h.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
        ctx.beginPath();
        ctx.ellipse(h.x, h.y + 14, 16, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        const pulse = 0.78 + Math.sin(state.elapsedTime * 8 + h.phase) * 0.22;
        ctx.fillStyle = "#c9453e";
        ctx.strokeStyle = "#2b0d0b";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = `rgba(255, 224, 130, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // Depth-sort obstacles, storage units, food items, and player by vertical position
      const drawables = [];
      levelObstacles.forEach((obs) => {
        drawables.push({ sortY: obs.y + obs.height, draw: () => drawObstacle(obs) });
      });
      storageUnits.forEach((unit) => {
        drawables.push({ sortY: unit.y + unit.height / 2, draw: () => drawStorageUnit(unit) });
      });
      foodItems
        .filter((item) => !item.collected)
        .forEach((item) => {
          drawables.push({ sortY: item.y + 10, draw: () => drawFoodItem(item) });
        });
      drawables.push({ sortY: player.y, draw: drawPlayer });
      drawables.sort((a, b) => a.sortY - b.sortY);
      drawables.forEach((d) => d.draw());

      drawConsumeEffects();
      drawInteractionToast();

      // Critical hunger screen-edge red pulse feedback
      if (player.hunger <= 25) {
        const alpha = 0.14 + Math.abs(Math.sin(state.elapsedTime * 5)) * 0.22;
        const grad = ctx.createRadialGradient(
          GAME_CONFIG.width / 2,
          GAME_CONFIG.height / 2,
          GAME_CONFIG.height * 0.28,
          GAME_CONFIG.width / 2,
          GAME_CONFIG.height / 2,
          GAME_CONFIG.width * 0.65
        );
        grad.addColorStop(0, "rgba(0, 0, 0, 0)");
        grad.addColorStop(1, `rgba(210, 46, 38, ${alpha.toFixed(2)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);
      }
    }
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
