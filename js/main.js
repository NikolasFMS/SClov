/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Удачные слова (So Clover!)
 * Mobile-first single-viewport travel board game web application.
 * Pure Vanilla HTML5, CSS and ES Modules (Zero external dependencies, ready for GitHub Pages).
 */

import { sounds } from "./audio.js";
import { haptics } from "./haptics.js";
import {
  state,
  saveState,
  syncSelectedDecksWithAvailable,
  getT,
  applyTheme,
  applyDisplaySettings,
  isCardLoupeActive,
  VALID_TABLE_LAYOUTS,
  VALID_CARD_STYLES
} from "./state.js";
import { AVAILABLE_DECKS, getSelectedDecks, discoverExtraDecks } from "./decks.js";
import {
  generateRoundCards,
  resetSingleDeckHistory,
  resetSelectedDecksHistory,
  getEffectiveDistractorCount,
  MAX_DISTRACTOR_CARDS
} from "./gameLogic.js";
import { sandTimer } from "./timer.js";
import { initDragAndDrop } from "./dragDrop.js";
import { bindSmartTextResizeListener, scheduleSmartTextFit } from "./utils/textFit.js";
import {
  openCardInspector,
  closeCardInspector,
  isCardInspectorOpen,
  renderCardInspector,
  bindCardInspectorEvents
} from "./components/cardInspector.js";

// Screen Controllers
import {
  renderSetupScreen,
  setDeckSearchQuery,
  hasSavedMatch,
  startEditingPlayer,
  commitEditingPlayer,
  cancelEditingPlayer,
  getEditingPlayerIndex
} from "./screens/setupScreen.js";
import {
  renderLeaderIntroScreen,
  renderLeaderWritingScreen,
  resetLeaderViewSession,
  setLeaderFocusEdge,
  stepLeaderFocusEdge,
  toggleLeaderSidesOverview,
  handleLeaderSideClueInput,
  rotateLeaderSideSlot,
  openClueEditor,
  closeClueEditor,
  handleClueSheetInput,
  stepClueEditor,
  isClueEditorOpen,
  rerollLeaderCards,
  rotateLeaderCard,
  handleLeaderCardTap,
  finishLeaderWriting
} from "./screens/leaderScreens.js";
import {
  renderTeamHandoffScreen,
  renderTeamGuessingScreen,
  resetTeamViewSession,
  startTeamGuessingPhase,
  stopTeamGuessingPhase,
  persistTimerSnapshot,
  setTeamScreenCallbacks,
  markCardJustPlaced,
  handleSlotOrCardTap,
  handleTeamCardPointerTap,
  cancelPendingCardTap,
  rotateCard,
  shuffleTrayCards,
  resetBoardToTray,
  placeSpecificCardIntoSlot,
  returnSlotCardToTray,
  checkTeamSolution,
  restorePendingAttemptModal,
  isTimerExpiredModalOpen,
  closeTimerExpiredModal,
  handleTimerModalAdd30,
  handleTimerModalCheck,
  isTrayDrawerOpen,
  openTrayDrawer,
  closeTrayDrawer,
  handleDrawerCardClick,
  setTeamFocusSlot,
  stepTeamFocusSlot,
  toggleTeamSidesOverview,
  handleSidesTrayCardTap
} from "./screens/teamScreens.js";
import {
  renderSummaryScreen,
  renderGameOverScreen,
  cancelGameOverScoreAnimation,
  renderRulesContent,
  recordActiveRoundToHistory,
  handleNextRoundOrFinish
} from "./screens/summaryScreen.js";

// ============================================================================
// 1. SCREEN SWITCHER, DIRECTIONAL TRANSITIONS & CELEBRATION
// ============================================================================
const SETUP_SCREENS = new Set(["screenSetup", "screenSetupPlayers", "screenSetupMode", "screenSetupDecks"]);
const MATCH_SCREENS = new Set([
  "screenLeaderIntro",
  "screenLeaderWriting",
  "screenTeamHandoff",
  "screenTeamGuessing",
  "screenSummary"
]);
const VALID_SCREENS = [
  "screenSetup",
  "screenSetupPlayers",
  "screenSetupMode",
  "screenSetupDecks",
  "screenLeaderIntro",
  "screenLeaderWriting",
  "screenTeamHandoff",
  "screenTeamGuessing",
  "screenSummary",
  "screenGameOver"
];

let isReinstallingApp = false;
let matchHistoryGuardActive = false;
let confirmModalAction = "exit_save"; // "exit_save" | "exit_idle" | "delete_saved"

function isMatchInProgress() {
  return MATCH_SCREENS.has(state.screen) && Boolean(state.activeRound);
}

function armMatchBackGuard() {
  if (matchHistoryGuardActive) return;
  try {
    window.history.pushState({ cloverMatchGuard: true }, "", window.location.href);
    matchHistoryGuardActive = true;
  } catch (_) {}
}

function clearSavedMatchState() {
  stopTeamGuessingPhase();
  state.currentRoundIndex = 0;
  state.totalScore = 0;
  state.roundHistory = [];
  state.matchUsedWords = [];
  state.activeRound = null;
  state.savedMatchScreen = null;
  state.blitzRemainingSeconds = null;
  state.blitzTotalSeconds = null;
  state.blitzTimedOut = false;
  state.marathonLives = state.marathonMaxLives || 3;
}

// ============================================================================
// CANVAS PHYSICS CONFETTI ENGINE (60fps, DPR-scaled, multi-wave finale)
// ============================================================================
const CONFETTI_COLORS = [
  "#34d399",
  "#10b981",
  "#fbbf24",
  "#fde047",
  "#60a5fa",
  "#f472b6",
  "#a78bfa",
  "#f8fafc"
];

let confettiParticles = [];
let confettiRafId = null;
let confettiWaveTimers = [];
let confettiLastTs = 0;
let resetLeaderHoldUnlock = () => {};

function resizeConfettiCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 375);
  const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 667);
  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  return { ctx, w, h };
}

function drawCloverShape(ctx, r) {
  const offset = r * 0.56;
  const leafR = r * 0.54;
  ctx.beginPath();
  ctx.arc(0, -offset, leafR, 0, Math.PI * 2);
  ctx.arc(offset, 0, leafR, 0, Math.PI * 2);
  ctx.arc(0, offset, leafR, 0, Math.PI * 2);
  ctx.arc(-offset, 0, leafR, 0, Math.PI * 2);
  ctx.fill();
}

function spawnConfettiBurst(originX, originY, count, config = {}) {
  const {
    angleMin = -Math.PI * 0.8,
    angleMax = -Math.PI * 0.2,
    speedMin = 380,
    speedMax = 780,
    spreadX = 0,
    spreadY = 0,
    gravity = 920,
    lifeMin = 1.9,
    lifeMax = 3.1
  } = config;

  const shapes = ["ribbon", "ribbon", "rect", "circle", "diamond", "clover"];

  for (let i = 0; i < count; i++) {
    const angle = angleMin + Math.random() * (angleMax - angleMin);
    const speed = speedMin + Math.random() * (speedMax - speedMin);
    const shape = shapes[Math.floor(Math.random() * shapes.length)];
    const size = shape === "clover" ? 6.5 + Math.random() * 3.5 : 6 + Math.random() * 6;

    confettiParticles.push({
      x: originX + (Math.random() - 0.5) * spreadX,
      y: originY + (Math.random() - 0.5) * spreadY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: gravity * (0.85 + Math.random() * 0.3),
      drag: 0.985 - Math.random() * 0.01,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleSpeed: 4 + Math.random() * 5,
      wobbleAmp: 22 + Math.random() * 36,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() > 0.5 ? 1 : -1) * (3 + Math.random() * 7),
      tiltPhase: Math.random() * Math.PI * 2,
      tiltSpeed: 5 + Math.random() * 7,
      size,
      aspect: shape === "ribbon" ? 0.42 + Math.random() * 0.2 : 0.72 + Math.random() * 0.28,
      shape,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      age: 0,
      life: lifeMin + Math.random() * (lifeMax - lifeMin)
    });
  }
}

function runConfettiLoop(ts) {
  const canvas = document.getElementById("confettiCanvas");
  if (!canvas) {
    confettiRafId = null;
    return;
  }

  const { ctx, w, h } = resizeConfettiCanvas(canvas);
  if (!ctx) {
    confettiRafId = null;
    return;
  }

  const dt = confettiLastTs ? Math.min(0.04, Math.max(0.004, (ts - confettiLastTs) / 1000)) : 0.016;
  confettiLastTs = ts;

  ctx.clearRect(0, 0, w, h);

  const nextAlive = [];
  for (let i = 0; i < confettiParticles.length; i++) {
    const p = confettiParticles[i];
    p.age += dt;
    if (p.age >= p.life || p.y > h + 40) continue;

    const dragPow = Math.pow(p.drag, dt * 60);
    p.vx *= dragPow;
    p.vy = p.vy * dragPow + p.gravity * dt;
    p.wobblePhase += p.wobbleSpeed * dt;
    p.tiltPhase += p.tiltSpeed * dt;
    p.rot += p.rotSpeed * dt;

    p.x += (p.vx + Math.sin(p.wobblePhase) * p.wobbleAmp) * dt;
    p.y += p.vy * dt;

    const lifeRatio = p.age / p.life;
    const alpha = lifeRatio < 0.72 ? 1 : Math.max(0, 1 - (lifeRatio - 0.72) / 0.28);
    const tiltScale = Math.max(0.18, Math.abs(Math.cos(p.tiltPhase)));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, tiltScale);
    ctx.fillStyle = p.color;

    if (p.shape === "circle") {
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 0.48, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.shape === "diamond") {
      const r = p.size * 0.56;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.75, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.75, 0);
      ctx.closePath();
      ctx.fill();
    } else if (p.shape === "clover") {
      drawCloverShape(ctx, p.size * 0.62);
    } else {
      const pw = p.size;
      const ph = p.size * p.aspect;
      ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);
    }

    ctx.restore();
    nextAlive.push(p);
  }

  confettiParticles = nextAlive;

  if (confettiParticles.length > 0) {
    confettiRafId = requestAnimationFrame(runConfettiLoop);
  } else {
    ctx.clearRect(0, 0, w, h);
    confettiRafId = null;
    confettiLastTs = 0;
  }
}

export function stopConfetti() {
  confettiWaveTimers.forEach((id) => clearTimeout(id));
  confettiWaveTimers = [];
  if (confettiRafId !== null) {
    cancelAnimationFrame(confettiRafId);
    confettiRafId = null;
  }
  confettiParticles = [];
  confettiLastTs = 0;

  const canvas = document.getElementById("confettiCanvas");
  if (canvas) {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
}

export function triggerConfetti(mode = "burst") {
  const canvas = document.getElementById("confettiCanvas");
  if (!canvas) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const { w, h } = resizeConfettiCanvas(canvas);
  const startLoop = () => {
    if (confettiRafId === null) {
      confettiLastTs = 0;
      confettiRafId = requestAnimationFrame(runConfettiLoop);
    }
  };

  if (mode === "finale") {
    // Clear any leftover timers before starting a fresh 2-wave finale celebration
    confettiWaveTimers.forEach((id) => clearTimeout(id));
    confettiWaveTimers = [];

    // Wave 1: Left & right upward side cannons + vibrant top shower
    spawnConfettiBurst(w * 0.08, h * 0.68, 26, {
      angleMin: -Math.PI * 0.44,
      angleMax: -Math.PI * 0.16,
      speedMin: 460,
      speedMax: 860,
      spreadY: 36,
      gravity: 860,
      lifeMin: 2.3,
      lifeMax: 3.4
    });
    spawnConfettiBurst(w * 0.92, h * 0.68, 26, {
      angleMin: -Math.PI * 0.84,
      angleMax: -Math.PI * 0.56,
      speedMin: 460,
      speedMax: 860,
      spreadY: 36,
      gravity: 860,
      lifeMin: 2.3,
      lifeMax: 3.4
    });
    spawnConfettiBurst(w * 0.5, -14, 24, {
      angleMin: Math.PI * 0.25,
      angleMax: Math.PI * 0.75,
      speedMin: 90,
      speedMax: 240,
      spreadX: w * 0.86,
      gravity: 560,
      lifeMin: 2.5,
      lifeMax: 3.7
    });
    startLoop();

    // Wave 2: Celebratory shimmer cascade right as the final score finishes counting up
    const wave2 = setTimeout(() => {
      if (state.screen !== "screenGameOver") return;
      const dims = resizeConfettiCanvas(canvas);
      spawnConfettiBurst(dims.w * 0.25, -12, 18, {
        angleMin: Math.PI * 0.3,
        angleMax: Math.PI * 0.7,
        speedMin: 110,
        speedMax: 260,
        spreadX: dims.w * 0.44,
        gravity: 520,
        lifeMin: 2.2,
        lifeMax: 3.3
      });
      spawnConfettiBurst(dims.w * 0.75, -12, 18, {
        angleMin: Math.PI * 0.3,
        angleMax: Math.PI * 0.7,
        speedMin: 110,
        speedMax: 260,
        spreadX: dims.w * 0.44,
        gravity: 520,
        lifeMin: 2.2,
        lifeMax: 3.3
      });
      startLoop();
    }, 520);
    confettiWaveTimers.push(wave2);
    return;
  }

  // Standard crisp celebratory burst (Attempt 1 triumph / Trophy tap)
  spawnConfettiBurst(w * 0.14, h * 0.62, 16, {
    angleMin: -Math.PI * 0.45,
    angleMax: -Math.PI * 0.18,
    speedMin: 420,
    speedMax: 760,
    gravity: 900,
    lifeMin: 1.8,
    lifeMax: 2.7
  });
  spawnConfettiBurst(w * 0.86, h * 0.62, 16, {
    angleMin: -Math.PI * 0.82,
    angleMax: -Math.PI * 0.55,
    speedMin: 420,
    speedMax: 760,
    gravity: 900,
    lifeMin: 1.8,
    lifeMax: 2.7
  });
  spawnConfettiBurst(w * 0.5, -12, 16, {
    angleMin: Math.PI * 0.28,
    angleMax: Math.PI * 0.72,
    speedMin: 80,
    speedMax: 220,
    spreadX: w * 0.76,
    gravity: 580,
    lifeMin: 1.9,
    lifeMax: 2.9
  });
  startLoop();
}

export function switchScreen(screenId, options = {}) {
  const { animate = true } = options;
  const prevScreenId = state.screen;

  // Cancel any active inline player editing or hold-to-unlock state before changing screens
  if (prevScreenId === "screenSetupPlayers" && screenId !== "screenSetupPlayers") {
    cancelEditingPlayer();
  }
  resetLeaderHoldUnlock();

  if (prevScreenId === "screenGameOver" && screenId !== "screenGameOver") {
    stopConfetti();
    cancelGameOverScoreAnimation();
  }

  // Close overlay sheets/modals before switching screens
  if (isClueEditorOpen()) closeClueEditor();
  if (isCardInspectorOpen()) closeCardInspector();
  if (isTrayDrawerOpen()) closeTrayDrawer();
  if (isTimerExpiredModalOpen()) closeTimerExpiredModal();

  // If leaving team guessing, snapshot & pause the sand timer
  if (prevScreenId === "screenTeamGuessing" && screenId !== "screenTeamGuessing") {
    stopTeamGuessingPhase();
  }

  const prevEl = document.getElementById(prevScreenId);
  const nextEl = document.getElementById(screenId);
  const prevOrder = prevEl ? parseInt(prevEl.getAttribute("data-screen-order") || "0", 10) : 0;
  const nextOrder = nextEl ? parseInt(nextEl.getAttribute("data-screen-order") || "0", 10) : 0;
  const directionClass = nextOrder < prevOrder ? "anim-backward" : "anim-forward";

  state.screen = screenId;

  // Track exact resumable match screen so "Continue Match" resumes cleanly
  if (MATCH_SCREENS.has(screenId) && state.activeRound) {
    state.savedMatchScreen = screenId;
  } else if (screenId === "screenGameOver") {
    // Match is finished -> clear unfinished-match resume slot
    state.activeRound = null;
    state.savedMatchScreen = null;
  }

  saveState();

  document.querySelectorAll(".screen-section").forEach((sec) => {
    sec.classList.remove("active", "anim-forward", "anim-backward");
  });

  if (nextEl) {
    nextEl.classList.add("active");
    if (animate && prevScreenId !== screenId) {
      nextEl.classList.add(directionClass);
    }
    nextEl.querySelectorAll(".scroll-area").forEach((area) => {
      area.scrollTop = 0;
    });
  }

  // Arm accidental back-swipe protection when entering an active match
  if (isMatchInProgress()) {
    armMatchBackGuard();
  } else {
    matchHistoryGuardActive = false;
  }

  // If entering team guessing, start/resume the sand timer
  if (screenId === "screenTeamGuessing") {
    startTeamGuessingPhase();
  }

  const shouldAnimateGameOver = screenId === "screenGameOver" && animate;
  renderCurrentScreen({ animateGameOver: shouldAnimateGameOver });

  if (shouldAnimateGameOver) {
    triggerConfetti("finale");
  }

  scheduleSmartTextFit(document, state.smartTextFit !== false);
}

export function renderCurrentScreen(options = {}) {
  const s = state.screen;

  if (SETUP_SCREENS.has(s)) {
    renderSetupScreen();
  } else if (s === "screenLeaderIntro") {
    renderLeaderIntroScreen();
  } else if (s === "screenLeaderWriting") {
    renderLeaderWritingScreen();
  } else if (s === "screenTeamHandoff") {
    renderTeamHandoffScreen();
  } else if (s === "screenTeamGuessing") {
    renderTeamGuessingScreen();
  } else if (s === "screenSummary") {
    renderSummaryScreen();
  } else if (s === "screenGameOver") {
    renderGameOverScreen({ animate: Boolean(options.animateGameOver) });
  }
}

// ============================================================================
// 2. MATCH & ROUND MANAGEMENT
// ============================================================================
export function startNewMatch() {
  const t = getT();
  if (state.players.length < 2) {
    showRestoreToast(t.alertMinPlayers);
    return;
  }

  sounds.init();
  sounds.tap();
  haptics.tap();

  state.currentRoundIndex = 0;
  state.totalScore = 0;
  state.roundHistory = [];
  state.matchUsedWords = [];
  state.blitzTimedOut = false;
  state.marathonLives = state.marathonMaxLives || 3;

  if (state.gameMode === "blitz") {
    state.blitzRemainingSeconds = state.blitzDuration;
    state.blitzTotalSeconds = state.blitzDuration;
  } else {
    state.blitzRemainingSeconds = null;
    state.blitzTotalSeconds = null;
  }

  setupRound(0);
  switchScreen("screenLeaderIntro");
}

export function resumeSavedMatch() {
  if (!hasSavedMatch()) return;
  sounds.init();
  sounds.tap();
  haptics.tap();

  const target =
    state.savedMatchScreen && MATCH_SCREENS.has(state.savedMatchScreen)
      ? state.savedMatchScreen
      : "screenLeaderIntro";

  switchScreen(target);
  restorePendingAttemptModal(getTeamCallbacks());
}

export function setupRound(roundIndex) {
  resetLeaderViewSession();
  resetTeamViewSession();
  state.currentRoundIndex = roundIndex;
  const isMarathon = state.gameMode === "marathon";
  const totalRounds = isMarathon ? null : state.players.length * state.roundsPerPlayer;
  const startLeaderIdx =
    typeof state.firstLeaderIndex === "number" &&
    state.firstLeaderIndex >= 0 &&
    state.firstLeaderIndex < state.players.length
      ? state.firstLeaderIndex
      : 0;
  const leaderName = state.players[(startLeaderIdx + roundIndex) % state.players.length];
  const selectedDecks = getSelectedDecks(state);
  const deckNames = selectedDecks
    .map((d) => (typeof d.name === "object" ? d.name[state.lang] || d.name.ru || d.id : d.name || d.id))
    .join(" + ");

  const distractorCount = getEffectiveDistractorCount(state);
  const { cloverSlots, fakeCards, fakeCard, didAutoResetDecks } = generateRoundCards(state, distractorCount);

  state.activeRound = {
    roundNum: roundIndex + 1,
    totalRounds,
    gameMode: state.gameMode,
    distractorCount,
    leaderName,
    deckId: state.selectedDeckIds.join(","),
    deckName: deckNames,
    deckMode: state.deckMode,
    secretBoard: cloverSlots,
    fakeCards,
    fakeCard,
    clues: { north: "", east: "", south: "", west: "" },
    wordsCommitted: false,
    attempt: 1,
    teamBoard: [null, null, null, null],
    trayCards: [],
    selectedTrayCardId: null,
    lastRoundPoints: 0,
    wasFirstAttemptSuccess: false,
    lostLife: false,
    blitzBonusAdded: 0,
    timerExpiredModalShown: false,
    summaryViewMode: "secret"
  };

  saveState();

  if (didAutoResetDecks) {
    showRestoreToast(getT().deckAutoResetToast);
  }
}

function getTeamCallbacks() {
  return {
    showAttemptModal,
    onCelebrate: () => triggerConfetti("burst"),
    onFinished: () => switchScreen("screenSummary"),
    onBlitzGameOver: () => {
      sounds.fanfare();
      haptics.fanfare();
      recordActiveRoundToHistory();
      switchScreen("screenGameOver");
    }
  };
}

function openConfirmModal(mode) {
  const t = getT();
  confirmModalAction = mode;

  const btnExec = document.getElementById("btnExecuteReset");
  if (mode === "delete_saved") {
    setText("txtConfirmResetTitle", t.confirmDeleteMatchTitle);
    setText("txtConfirmResetBody", t.confirmDeleteMatchBody);
    setText("btnExecuteReset", t.btnDeleteMatch);
    if (btnExec) {
      btnExec.className = "btn-danger-primary";
    }
  } else if (mode === "exit_save") {
    setText("txtConfirmResetTitle", t.confirmResetTitle);
    setText("txtConfirmResetBody", t.confirmResetBody);
    setText("btnExecuteReset", t.btnConfirmReset);
    if (btnExec) {
      btnExec.className = "btn-action-primary";
    }
  } else {
    setText("txtConfirmResetTitle", t.confirmResetIdleTitle);
    setText("txtConfirmResetBody", t.confirmResetIdleBody);
    setText("btnExecuteReset", t.btnConfirmReset);
    if (btnExec) {
      btnExec.className = "btn-action-primary";
    }
  }

  const modal = document.getElementById("modalConfirmReset");
  if (modal) modal.classList.add("active");
}

// ============================================================================
// 3. ATTEMPT MODAL
// ============================================================================
export function showAttemptModal({ icon, title, desc, onContinue }) {
  const modal = document.getElementById("modalAttemptResult");
  setText("iconAttemptModal", icon);
  setText("titleAttemptModal", title);
  setText("descAttemptModal", desc);

  const btnCont = document.getElementById("btnContinueAttempt");
  if (btnCont) {
    btnCont.onclick = () => {
      modal.classList.remove("active");
      if (typeof onContinue === "function") onContinue();
    };
  }

  if (modal) modal.classList.add("active");
}

// ============================================================================
// 4. LANGUAGE & SETTINGS UI SYNCHRONIZATION
// ============================================================================
let pwaUiController = null;

export function syncSettingsModalUI() {
  const t = getT();
  applyTheme(state.theme);
  applyDisplaySettings(state);

  const btnSettings = document.getElementById("btnOpenSettings");
  if (btnSettings) {
    btnSettings.title = t.settingsBtnTooltip;
    btnSettings.setAttribute("aria-label", t.settingsBtnTooltip);
  }

  const btnSound = document.getElementById("btnToggleSound");
  if (btnSound) {
    const soundOn = state.soundEnabled !== false;
    btnSound.classList.toggle("active", soundOn);
    btnSound.setAttribute("aria-checked", soundOn ? "true" : "false");
  }

  const btnVib = document.getElementById("btnToggleVibration");
  if (btnVib) {
    const vibOn = state.vibrationEnabled !== false;
    btnVib.classList.toggle("active", vibOn);
    btnVib.setAttribute("aria-checked", vibOn ? "true" : "false");
  }

  const btnDark = document.getElementById("btnThemeDark");
  const btnLight = document.getElementById("btnThemeLight");
  if (btnDark) btnDark.classList.toggle("active", state.theme !== "light");
  if (btnLight) btnLight.classList.toggle("active", state.theme === "light");

  const btnRu = document.getElementById("btnLangRu");
  const btnEn = document.getElementById("btnLangEn");
  if (btnRu) btnRu.classList.toggle("active", state.lang !== "en");
  if (btnEn) btnEn.classList.toggle("active", state.lang === "en");

  // Display, Card Style & Table Layout controls (Quick Settings + Game Modes Step 2)
  const smartOn = state.smartTextFit !== false;
  ["btnToggleSmartText", "btnModeToggleSmartText"].forEach((id) => {
    const btnSmart = document.getElementById(id);
    if (btnSmart) {
      btnSmart.classList.toggle("active", smartOn);
      btnSmart.setAttribute("aria-checked", smartOn ? "true" : "false");
    }
  });

  ["btnCardStyleClassic", "btnModeCardStyleClassic"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("active", state.cardStyle !== "digital");
  });
  ["btnCardStyleDigital", "btnModeCardStyleDigital"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("active", state.cardStyle === "digital");
  });

  const activeLayout = VALID_TABLE_LAYOUTS.includes(state.tableLayout) ? state.tableLayout : "classic";
  document.querySelectorAll(".layout-opt-card[data-table-layout]").forEach((btn) => {
    const isMatch = btn.getAttribute("data-table-layout") === activeLayout;
    btn.classList.toggle("active", isMatch);
    btn.setAttribute("aria-checked", isMatch ? "true" : "false");
  });

  const btnCardLoupe = document.getElementById("btnToggleCardLoupe");
  if (btnCardLoupe) {
    const loupeOn = isCardLoupeActive(state);
    const forcedByLayout = activeLayout === "loupe";
    btnCardLoupe.classList.toggle("active", loupeOn);
    btnCardLoupe.setAttribute("aria-checked", loupeOn ? "true" : "false");
    btnCardLoupe.disabled = forcedByLayout;
  }
}

export function updateLanguageUI() {
  const t = getT();
  document.documentElement.lang = state.lang;
  document.title = t.pageTitle;

  // Minimal Top Header (Logo, Lang, Settings ONLY)
  setText("txtHeaderTitle", t.appTitle);
  setText("lblCurrentLang", state.lang.toUpperCase());

  const btnLangHeader = document.getElementById("btnToggleLang");
  if (btnLangHeader) {
    btnLangHeader.title = t.langBtnTooltip;
    btnLangHeader.setAttribute("aria-label", t.langBtnTooltip);
  }

  const btnLogo = document.getElementById("btnHeaderLogo");
  if (btnLogo) {
    btnLogo.title = t.logoResetTooltip;
    btnLogo.setAttribute("aria-label", t.logoResetTooltip);
  }

  // Quick Settings Modal labels
  setText("txtSettingsModalTitle", t.settingsModalTitle);
  setText("txtSoundLabel", t.soundLabel);
  setText("txtVibrationLabel", t.vibrationLabel);
  setText("txtThemeLabel", t.themeLabel);
  setText("btnThemeDark", t.themeDark);
  setText("btnThemeLight", t.themeLight);
  setText("txtLangLabel", t.langLabel);

  // Display / Card Style / Table Layout Settings labels
  setText("txtDisplaySectionTitle", t.displaySectionTitle);
  setText("txtSmartTextFitLabel", t.smartTextFitLabel);
  setText("txtSmartTextFitDesc", t.smartTextFitDesc);
  setText("txtCardStyleLabel", t.cardStyleLabel);
  setText("txtCardStyleDesc", t.cardStyleDesc);
  setText("btnCardStyleClassic", t.cardStyleClassic);
  setText("btnCardStyleDigital", t.cardStyleDigital);
  setText("txtTableLayoutLabel", t.tableLayoutLabel);
  setText("txtLayoutClassicTitle", t.layoutClassicTitle);
  setText("txtLayoutClassicSub", t.layoutClassicSub);
  setText("txtLayoutDrawerTitle", t.layoutDrawerTitle);
  setText("txtLayoutDrawerSub", t.layoutDrawerSub);
  setText("txtLayoutSidesTitle", t.layoutSidesTitle);
  setText("txtLayoutSidesSub", t.layoutSidesSub);
  setText("txtLayoutLoupeTitle", t.layoutLoupeTitle);
  setText("txtLayoutLoupeSub", t.layoutLoupeSub);
  setText("txtLayoutLandscapeTitle", t.layoutLandscapeTitle);
  setText("txtLayoutLandscapeSub", t.layoutLandscapeSub);
  setText("txtCardLoupeLabel", t.cardLoupeToggleLabel);
  setText("txtCardLoupeDesc", t.cardLoupeToggleDesc);

  setText("txtSettingsRulesBtn", t.settingsRulesBtn);
  setText("txtInstallSectionTitle", t.installSectionTitle);
  setText("txtInstallSectionDesc", t.installSectionDesc);
  setText("txtPwaInstalledStatus", t.pwaInstalledStatus);
  setText("txtReinstallLabel", t.reinstallLabel);
  setText("txtReinstallDesc", t.reinstallDesc);
  setText("txtReinstallBtn", t.btnReinstallApp);
  setText("btnDoneSettings", t.btnDone);
  syncSettingsModalUI();

  if (pwaUiController && typeof pwaUiController.refreshLabels === "function") {
    pwaUiController.refreshLabels();
  }

  // Minimal Home Screen
  setText("txtHeroTitle", t.heroTitle);
  setText("txtHomeTagline", t.homeTagline);
  setText("txtNewGameBtn", t.btnNewGame);
  setText("txtContinueGameBtn", t.btnContinueGame);

  const btnDelSaved = document.getElementById("btnDeleteSavedMatch");
  if (btnDelSaved) {
    btnDelSaved.title = t.deleteSavedMatchTooltip;
    btnDelSaved.setAttribute("aria-label", t.deleteSavedMatchTooltip);
  }

  // Wizard Steps 1, 2, 3
  setText("txtWizardStep1", t.wizardStep(1, 3));
  setText("txtWizardStep2", t.wizardStep(2, 3));
  setText("txtWizardStep3", t.wizardStep(3, 3));
  setText("txtBackHome1", t.backHome);
  setText("txtBackToPlayers", t.backToPlayers);
  setText("txtBackToMode", t.backToMode);
  setText("txtNextToMode", t.nextToMode);
  setText("txtNextToDecks", t.nextToDecks);
  setText("txtStartGameWizardBtn", t.btnStartGame);

  // Step 1: Players
  setText("txtPlayersHeader", t.playersHeader);
  setText("txtLeaderTapHint", t.leaderTapHint);
  setText("btnAddPlayer", t.btnAddPlayer);
  setText("txtCloversPerPlayer", t.cloversPerPlayer);
  setText("txtMarathonEndlessHint", t.marathonEndlessHint);

  const inputNewPlayer = document.getElementById("inputNewPlayer");
  if (inputNewPlayer) inputNewPlayer.placeholder = t.inputPlayerPlaceholder;

  // Step 2: Mode, Traps & Timer
  setText("txtGameModeHeader", t.gameModeHeader);
  setText("txtGameModeClassicTitle", t.gameModeClassicTitle);
  setText("txtGameModeClassicBadge", t.gameModeClassicBadge);
  setText("txtGameModeHardTitle", t.gameModeHardTitle);
  setText("txtGameModeHardBadge", t.gameModeHardBadge);
  setText("txtGameModeBlitzTitle", t.gameModeBlitzTitle);
  setText("txtGameModeBlitzBadge", t.gameModeBlitzBadge);
  setText("txtGameModeMarathonTitle", t.gameModeMarathonTitle);
  setText("txtGameModeMarathonBadge", t.gameModeMarathonBadge);
  setText("txtExtraCardsLabel", t.extraCardsLabel);

  setText("txtTimerSelectHeader", state.gameMode === "blitz" ? t.timerHeaderBlitz : t.timerHeader);
  setText("btnTimer0", t.timerOptOff);
  setText("btnTimer60", t.timerOpt1m);
  setText("btnTimer120", t.timerOpt2m);
  setText("btnTimer180", t.timerOpt3m);
  setText("btnTimer300", t.timerOpt5m);
  setText("btnBlitz300", t.timerOpt5m);
  setText("btnBlitz480", t.timerOpt8m);
  setText("btnBlitz600", t.timerOpt10m);
  setText("btnBlitz900", t.timerOpt15m);

  // Step 2: Card Style & Smart Text Fit controls
  setText("txtModeCardStyleLabel", t.cardStyleLabel);
  setText("btnModeCardStyleClassic", t.cardStyleClassic);
  setText("btnModeCardStyleDigital", t.cardStyleDigital);
  setText("txtModeSmartTextLabel", t.smartTextFitLabel);
  setText("txtModeSmartTextSub", t.smartTextFitShort);

  // Step 3: Decks
  setText("txtDeckSelectHeader", t.deckSelectHeader);
  setText("txtResetDeckBtn", t.btnResetDeck);
  setText("txtModePredefinedTitle", t.modePredefinedTitle);
  setText("txtPredefinedDisabled", t.txtPredefinedDisabled);
  setText("txtModeRandomTitle", t.modeRandomTitle);

  const inputDeckSearch = document.getElementById("inputDeckSearch");
  if (inputDeckSearch) inputDeckSearch.placeholder = t.deckSearchPlaceholder;

  // Leader Intro
  setText("txtLeaderAttention", t.leaderAttention);
  setText("txtOpenMyClover", t.btnOpenMyClover);
  setText("txtHoldToOpenHint", t.holdToOpenHint);
  setText("txtLeaderPassTitle", t.passPhoneToLeader);

  // Leader Writing & Focus Clue Sheet
  setText("txtLeaderLabel", t.leaderLabel);
  setText("txtLeaderBoardTip", t.leaderBoardTip);
  setText("txtRerollBtn", t.btnReroll);
  setText("chipDirNorth", t.dirShortNorth);
  setText("chipDirEast", t.dirShortEast);
  setText("chipDirSouth", t.dirShortSouth);
  setText("chipDirWest", t.dirShortWest);

  const inputClueSheet = document.getElementById("inputClueSheet");
  if (inputClueSheet) inputClueSheet.placeholder = t.clueInputPlaceholder;

  // Team Handoff
  setText("txtTeamTurnTitle", t.teamTurnTitle);
  setText("txtTeamPassDesc", t.teamPassDesc);
  setText("txtLeaderSilentNotice", t.leaderSilentNotice);
  setText("txtTeamReadyBtn", t.btnStartTeamGuessing);

  // Team Guessing
  setText("txtCloverOfLabel", t.cloverOfLabel);
  setText("txtShuffleTrayBtn", t.btnShuffleTray);
  const btnShuffle = document.getElementById("btnShuffleTray");
  if (btnShuffle) btnShuffle.title = t.shuffleTrayTooltip;
  setText("txtResetTrayBtn", t.btnResetTray);
  setText("btnTimerAdd30", t.timerAdd30s);
  setText("txtLandscapeHint", t.landscapeHint);

  // Timer Expired Modal
  setText("titleTimerExpiredModal", t.timerTimesUpTitle);
  setText("descTimerExpiredModal", t.timerTimesUpDesc);
  setText("txtTimerModalAdd30", t.timerAdd30s);
  setText("txtTimerModalAck", t.timerModalAck);
  setText("txtTimerModalCheck", t.timerModalCheck);

  // Summary
  setText("txtSumRoundPtsLabel", t.sumRoundPtsLabel);
  setText("txtSumTotalLabel", t.sumTotalLabel);
  setText("txtOriginalLeader", t.btnOriginalLeader);
  setText("txtTeamGuess", t.btnTeamGuess);
  setText("txtFakeCardLabel", t.fakeCardLabel);
  setText("txtFakeCardDesc", t.fakeCardDesc);

  // Game Over
  setText("txtGameOverTitle", t.gameOverTitle);
  setText("txtFinalPointsWord", t.pointsWord);
  setText("txtChronologyTitle", t.chronologyTitle);
  setText("txtPlayAgainBtn", t.btnPlayAgain);

  // Modals
  setText("txtConfirmResetTitle", t.confirmResetTitle);
  setText("txtConfirmResetBody", t.confirmResetBody);
  setText("btnCancelReset", t.btnCancel);
  setText("btnExecuteReset", t.btnConfirmReset);
  setText("txtRulesModalTitle", t.rulesTitle);
  setText("btnAckRules", t.btnUnderstood);
  setText("txtContinueAttemptBtn", t.btnContinue);
  setText("txtOfflineBadge", t.offlineBadge);
  setText("txtIosInstallTitle", t.iosInstallTitle);
  setText("btnAckIosInstall", t.btnUnderstood);

  const iosBody = document.getElementById("txtIosInstallBody");
  if (iosBody) {
    iosBody.innerHTML = `
      <p style="margin-bottom: 10px;">${t.iosInstallIntro}</p>
      <ol style="padding-left: 20px; line-height: 1.7;">
        <li>${t.iosStep1}</li>
        <li>${t.iosStep2}</li>
        <li>${t.iosStep3}</li>
      </ol>
    `;
  }

  renderRulesContent();
  renderCurrentScreen();
  if (isCardInspectorOpen()) {
    renderCardInspector();
  }
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

// ============================================================================
// 5. EVENT LISTENERS
// ============================================================================
export function setupEventListeners() {
  // 1. Header Logo click -> opens Exit to Menu confirmation modal (preserving active match!)
  const btnLogo = document.getElementById("btnHeaderLogo");
  if (btnLogo) {
    btnLogo.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      openConfirmModal(isMatchInProgress() ? "exit_save" : "exit_idle");
    });
  }

  // Exit / Delete confirmation modal
  const modalReset = document.getElementById("modalConfirmReset");
  const btnCloseReset = document.getElementById("btnCloseConfirmReset");
  const btnCancelReset = document.getElementById("btnCancelReset");
  const btnExecReset = document.getElementById("btnExecuteReset");

  const closeResetModal = () => {
    sounds.tap();
    haptics.tap();
    if (modalReset) modalReset.classList.remove("active");
  };

  if (btnCloseReset) btnCloseReset.addEventListener("click", closeResetModal);
  if (btnCancelReset) btnCancelReset.addEventListener("click", closeResetModal);
  if (modalReset) {
    modalReset.addEventListener("click", (e) => {
      if (e.target === modalReset) closeResetModal();
    });
  }

  if (btnExecReset) {
    btnExecReset.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      closeResetModal();

      if (confirmModalAction === "delete_saved") {
        clearSavedMatchState();
        saveState();
        renderSetupScreen();
        showRestoreToast(getT().savedMatchDeletedToast);
        return;
      }

      if (confirmModalAction === "exit_save" && isMatchInProgress()) {
        // Preserve active match & timer so player can resume from Home Screen!
        state.savedMatchScreen = state.screen;
        stopTeamGuessingPhase();
        saveState();
        switchScreen("screenSetup");
        return;
      }

      // exit_idle: return cleanly to Home Screen (leaving any saved match untouched)
      switchScreen("screenSetup");
    });
  }

  // 1b. Header Language Toggle (RU <-> EN)
  const btnToggleLang = document.getElementById("btnToggleLang");
  if (btnToggleLang) {
    btnToggleLang.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      state.lang = state.lang === "ru" ? "en" : "ru";
      saveState();
      updateLanguageUI();
    });
  }

  // 2. Quick Settings Modal
  const modalSettings = document.getElementById("modalSettings");
  const btnOpenSettings = document.getElementById("btnOpenSettings");
  const btnCloseSettings = document.getElementById("btnCloseSettings");
  const btnDoneSettings = document.getElementById("btnDoneSettings");

  const closeSettingsModal = () => {
    sounds.tap();
    haptics.tap();
    if (modalSettings) modalSettings.classList.remove("active");
  };

  if (btnOpenSettings) {
    btnOpenSettings.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      syncSettingsModalUI();
      if (pwaUiController && typeof pwaUiController.refreshLabels === "function") {
        pwaUiController.refreshLabels();
      }
      const statusEl = document.getElementById("txtReinstallStatus");
      if (statusEl) {
        statusEl.textContent = "";
        statusEl.style.display = "none";
        statusEl.classList.remove("is-error");
      }
      if (modalSettings) modalSettings.classList.add("active");
    });
  }
  if (btnCloseSettings) btnCloseSettings.addEventListener("click", closeSettingsModal);
  if (btnDoneSettings) btnDoneSettings.addEventListener("click", closeSettingsModal);
  if (modalSettings) {
    modalSettings.addEventListener("click", (e) => {
      if (e.target === modalSettings) closeSettingsModal();
    });
  }

  // Rules shortcut inside Quick Settings
  const btnOpenRulesFromSettings = document.getElementById("btnOpenRulesFromSettings");
  if (btnOpenRulesFromSettings) {
    btnOpenRulesFromSettings.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      if (modalSettings) modalSettings.classList.remove("active");
      const modalRules = document.getElementById("modalRules");
      if (modalRules) modalRules.classList.add("active");
    });
  }

  // Safe App Reinstall / Update inside Quick Settings (preserves all saves & sibling apps)
  const btnReinstallApp = document.getElementById("btnReinstallApp");
  if (btnReinstallApp) {
    btnReinstallApp.addEventListener("click", () => {
      reinstallAppPreservingSaves();
    });
  }

  // Sound toggle
  const btnToggleSound = document.getElementById("btnToggleSound");
  if (btnToggleSound) {
    btnToggleSound.addEventListener("click", () => {
      state.soundEnabled = state.soundEnabled === false;
      haptics.tap();
      if (state.soundEnabled) {
        sounds.init();
        sounds.tap();
      }
      saveState();
      syncSettingsModalUI();
    });
  }

  // Vibration toggle
  const btnToggleVibration = document.getElementById("btnToggleVibration");
  if (btnToggleVibration) {
    btnToggleVibration.addEventListener("click", () => {
      sounds.tap();
      state.vibrationEnabled = state.vibrationEnabled === false;
      if (state.vibrationEnabled) {
        haptics.place();
      }
      saveState();
      syncSettingsModalUI();
    });
  }

  // Theme selector
  const btnThemeDark = document.getElementById("btnThemeDark");
  const btnThemeLight = document.getElementById("btnThemeLight");
  if (btnThemeDark) {
    btnThemeDark.addEventListener("click", () => {
      if (state.theme === "dark") return;
      sounds.tap();
      haptics.tap();
      state.theme = "dark";
      saveState();
      syncSettingsModalUI();
    });
  }
  if (btnThemeLight) {
    btnThemeLight.addEventListener("click", () => {
      if (state.theme === "light") return;
      sounds.tap();
      haptics.tap();
      state.theme = "light";
      saveState();
      syncSettingsModalUI();
    });
  }

  // Language selector inside Quick Settings
  const btnLangRu = document.getElementById("btnLangRu");
  const btnLangEn = document.getElementById("btnLangEn");
  if (btnLangRu) {
    btnLangRu.addEventListener("click", () => {
      if (state.lang === "ru") return;
      sounds.tap();
      haptics.tap();
      state.lang = "ru";
      saveState();
      updateLanguageUI();
    });
  }
  if (btnLangEn) {
    btnLangEn.addEventListener("click", () => {
      if (state.lang === "en") return;
      sounds.tap();
      haptics.tap();
      state.lang = "en";
      saveState();
      updateLanguageUI();
    });
  }

  // Display, Card Style & Table Layout Settings
  const applyDisplayChange = () => {
    saveState();
    syncSettingsModalUI();
    renderCurrentScreen();
    if (isCardInspectorOpen()) {
      renderCardInspector();
    }
    scheduleSmartTextFit(document, state.smartTextFit !== false);
  };

  const bindSmartTextBtn = (btnId) => {
    const el = document.getElementById(btnId);
    if (!el) return;
    el.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      state.smartTextFit = state.smartTextFit === false;
      applyDisplayChange();
    });
  };
  bindSmartTextBtn("btnToggleSmartText");
  bindSmartTextBtn("btnModeToggleSmartText");

  const bindCardStyleBtn = (btnId, styleName) => {
    const el = document.getElementById(btnId);
    if (!el) return;
    el.addEventListener("click", () => {
      if (!VALID_CARD_STYLES.includes(styleName) || state.cardStyle === styleName) return;
      sounds.tap();
      haptics.tap();
      state.cardStyle = styleName;
      applyDisplayChange();
    });
  };
  bindCardStyleBtn("btnCardStyleClassic", "classic");
  bindCardStyleBtn("btnCardStyleDigital", "digital");
  bindCardStyleBtn("btnModeCardStyleClassic", "classic");
  bindCardStyleBtn("btnModeCardStyleDigital", "digital");

  document.querySelectorAll(".layout-opt-card[data-table-layout]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextLayout = btn.getAttribute("data-table-layout");
      if (!VALID_TABLE_LAYOUTS.includes(nextLayout) || state.tableLayout === nextLayout) return;
      sounds.tap();
      haptics.tap();
      if (state.tableLayout === "drawer" && nextLayout !== "drawer") {
        closeTrayDrawer();
      }
      state.tableLayout = nextLayout;
      applyDisplayChange();
    });
  });

  const btnToggleCardLoupe = document.getElementById("btnToggleCardLoupe");
  if (btnToggleCardLoupe) {
    btnToggleCardLoupe.addEventListener("click", () => {
      if (state.tableLayout === "loupe") return;
      sounds.tap();
      haptics.tap();
      state.cardLoupeEnabled = !state.cardLoupeEnabled;
      applyDisplayChange();
    });
  }

  // 3. Rules Modal
  const modalRules = document.getElementById("modalRules");
  const btnCloseRules = document.getElementById("btnCloseRules");
  const btnAckRules = document.getElementById("btnAckRules");

  const closeRulesModal = () => {
    sounds.tap();
    haptics.tap();
    if (modalRules) modalRules.classList.remove("active");
  };

  if (btnCloseRules) btnCloseRules.addEventListener("click", closeRulesModal);
  if (btnAckRules) btnAckRules.addEventListener("click", closeRulesModal);
  if (modalRules) {
    modalRules.addEventListener("click", (e) => {
      if (e.target === modalRules) closeRulesModal();
    });
  }

  // 4. Minimal Home Screen + Sequential Setup Wizard Navigation
  const bindNav = (btnId, targetScreen) => {
    const el = document.getElementById(btnId);
    if (!el) return;
    el.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      switchScreen(targetScreen);
    });
  };

  // New Game launches Step 1 of the sequential setup wizard!
  bindNav("btnNewGame", "screenSetupPlayers");
  bindNav("btnPlayersBack", "screenSetup");
  bindNav("btnPlayersNext", "screenSetupMode");
  bindNav("btnModeBack", "screenSetupPlayers");
  bindNav("btnModeNext", "screenSetupDecks");
  bindNav("btnDecksBack", "screenSetupMode");

  // Continue Saved Match & Delete Saved Match on Home Screen
  const btnContinueGame = document.getElementById("btnContinueGame");
  if (btnContinueGame) {
    btnContinueGame.addEventListener("click", resumeSavedMatch);
  }

  const btnDeleteSavedMatch = document.getElementById("btnDeleteSavedMatch");
  if (btnDeleteSavedMatch) {
    btnDeleteSavedMatch.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      openConfirmModal("delete_saved");
    });
  }

  const btnStartGameFromWizard = document.getElementById("btnStartGameFromWizard");
  if (btnStartGameFromWizard) {
    btnStartGameFromWizard.addEventListener("click", startNewMatch);
  }

  // Deck search filter (Step 3)
  const inputDeckSearch = document.getElementById("inputDeckSearch");
  if (inputDeckSearch) {
    inputDeckSearch.addEventListener("input", (e) => {
      setDeckSearchQuery(e.target.value);
      renderSetupScreen();
    });
  }

  // Multi-deck selection & one-tap per-deck reset
  const decksContainer = document.getElementById("decksListContainer");
  if (decksContainer) {
    decksContainer.addEventListener("click", (e) => {
      // Individual per-deck reset button
      const resetBtn = e.target.closest('[data-action="reset-single-deck"]');
      if (resetBtn) {
        e.stopPropagation();
        const deckId = resetBtn.getAttribute("data-deck-id");
        if (deckId) {
          sounds.tap();
          haptics.tap();
          resetSingleDeckHistory(state, deckId);
          saveState();
          renderSetupScreen();
          const deck = AVAILABLE_DECKS.find((d) => d.id === deckId);
          const deckName = deck
            ? typeof deck.name === "object"
              ? deck.name[state.lang] || deck.name.ru || deck.id
              : deck.name
            : deckId;
          showRestoreToast(getT().singleDeckResetToast(deckName));
        }
        return;
      }

      // Deck selection toggle
      const selectBtn = e.target.closest('[data-action="toggle-deck"]');
      if (selectBtn) {
        const deckId = selectBtn.getAttribute("data-deck-id");
        if (!Array.isArray(state.selectedDeckIds)) {
          state.selectedDeckIds = ["original"];
        }
        const isCurrentlySelected = state.selectedDeckIds.includes(deckId);
        if (isCurrentlySelected) {
          if (state.selectedDeckIds.length > 1) {
            sounds.tap();
            haptics.tap();
            state.selectedDeckIds = state.selectedDeckIds.filter((id) => id !== deckId);
          }
        } else {
          sounds.tap();
          haptics.tap();
          state.selectedDeckIds.push(deckId);
        }

        const selected = getSelectedDecks(state);
        const hasAnyCardDeck = selected.some((d) => d.hasPredefinedCards);
        if (!hasAnyCardDeck) {
          state.deckMode = "random";
        }

        saveState();
        renderSetupScreen();
      }
    });
  }

  // Reset used cards/words history for all selected decks at once
  const btnResetDeck = document.getElementById("btnResetDeckHistory");
  if (btnResetDeck) {
    btnResetDeck.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      resetSelectedDecksHistory(state);
      saveState();
      renderSetupScreen();
      showRestoreToast(getT().deckResetToast);
    });
  }

  // Deck mode buttons
  const btnModePred = document.getElementById("btnModePredefined");
  const btnModeRnd = document.getElementById("btnModeRandom");

  if (btnModePred) {
    btnModePred.addEventListener("click", () => {
      const selected = getSelectedDecks(state);
      const hasAnyCardDeck = selected.some((d) => d.hasPredefinedCards);
      if (!hasAnyCardDeck) return;
      sounds.tap();
      haptics.tap();
      state.deckMode = "predefined";
      saveState();
      renderSetupScreen();
    });
  }

  if (btnModeRnd) {
    btnModeRnd.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      state.deckMode = "random";
      saveState();
      renderSetupScreen();
    });
  }

  // Game mode selection
  document.querySelectorAll(".game-mode-card[data-game-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-game-mode");
      if (!["classic", "hard", "blitz", "marathon"].includes(mode)) return;
      const prevMode = state.gameMode;
      sounds.tap();
      haptics.tap();
      state.gameMode = mode;
      if (mode === "hard" && state.distractorCount < 2) {
        state.distractorCount = 2;
      } else if (prevMode === "hard" && mode !== "hard" && state.distractorCount === 2) {
        state.distractorCount = 1;
      }
      saveState();
      renderSetupScreen();
    });
  });

  // Extra distractor cards stepper (- / +)
  const btnExtraDec = document.getElementById("btnExtraCardsDec");
  const btnExtraInc = document.getElementById("btnExtraCardsInc");
  if (btnExtraDec) {
    btnExtraDec.addEventListener("click", () => {
      const minTraps = state.gameMode === "hard" ? 2 : 0;
      const current = getEffectiveDistractorCount(state);
      if (current <= minTraps) return;
      sounds.tap();
      haptics.tap();
      state.distractorCount = current - 1;
      saveState();
      renderSetupScreen();
    });
  }
  if (btnExtraInc) {
    btnExtraInc.addEventListener("click", () => {
      const current = getEffectiveDistractorCount(state);
      if (current >= MAX_DISTRACTOR_CARDS) return;
      sounds.tap();
      haptics.tap();
      state.distractorCount = current + 1;
      saveState();
      renderSetupScreen();
    });
  }

  // Timer options
  document.querySelectorAll(".btn-timer-opt[data-timer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      state.timerSetting = parseInt(btn.getAttribute("data-timer"), 10) || 0;
      saveState();
      renderSetupScreen();
    });
  });

  // Blitz shared time bank options
  document.querySelectorAll(".btn-blitz-opt[data-blitz]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      state.blitzDuration = parseInt(btn.getAttribute("data-blitz"), 10) || 480;
      saveState();
      renderSetupScreen();
    });
  });

  // Rounds per player
  document.querySelectorAll(".btn-round-opt[data-rounds]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      state.roundsPerPlayer = parseInt(btn.getAttribute("data-rounds"), 10) || 1;
      saveState();
      renderSetupScreen();
    });
  });

  // Add player form
  const formAddPlayer = document.getElementById("formAddPlayer");
  const inputNewPlayer = document.getElementById("inputNewPlayer");

  if (formAddPlayer) {
    formAddPlayer.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = inputNewPlayer ? inputNewPlayer.value.trim() : "";
      if (val) {
        sounds.tap();
        haptics.tap();
        state.players.push(val);
        if (inputNewPlayer) inputNewPlayer.value = "";
        saveState();
        renderSetupScreen();
      }
    });
  }

  // Click-to-edit player name, delete player, or select 1st leader
  const playersList = document.getElementById("playersListContainer");
  if (playersList) {
    // Prevent blur race when tapping the inline confirm button (✓)
    playersList.addEventListener("pointerdown", (e) => {
      if (e.target.closest('[data-action="save-player-name"]')) {
        e.preventDefault();
      }
    });

    playersList.addEventListener("click", (e) => {
      const btnSave = e.target.closest('[data-action="save-player-name"]');
      if (btnSave) {
        e.stopPropagation();
        const idx = parseInt(btnSave.getAttribute("data-idx"), 10);
        const input = playersList.querySelector(`.player-name-input[data-idx="${idx}"]`);
        if (!Number.isNaN(idx) && input) {
          sounds.tap();
          haptics.tap();
          commitEditingPlayer(idx, input.value);
        }
        return;
      }

      if (e.target.closest(".player-name-input")) {
        e.stopPropagation();
        return;
      }

      const btnEdit = e.target.closest('[data-action="edit-player"]');
      if (btnEdit) {
        e.stopPropagation();
        const idx = parseInt(btnEdit.getAttribute("data-idx"), 10);
        if (!Number.isNaN(idx)) {
          const prevIdx = getEditingPlayerIndex();
          if (prevIdx !== null && prevIdx !== idx) {
            const prevInput = playersList.querySelector(`.player-name-input[data-idx="${prevIdx}"]`);
            commitEditingPlayer(prevIdx, prevInput ? prevInput.value : state.players[prevIdx]);
          }
          sounds.tap();
          haptics.tap();
          startEditingPlayer(idx);
        }
        return;
      }

      const btnDel = e.target.closest('[data-action="delete-player"]');
      if (btnDel) {
        e.stopPropagation();
        const idx = parseInt(btnDel.getAttribute("data-idx"), 10);
        if (state.players.length > 2 && !Number.isNaN(idx)) {
          cancelEditingPlayer();
          sounds.tap();
          haptics.tap();
          state.players.splice(idx, 1);
          const curLeader = typeof state.firstLeaderIndex === "number" ? state.firstLeaderIndex : 0;
          if (idx < curLeader) {
            state.firstLeaderIndex = Math.max(0, curLeader - 1);
          } else if (curLeader >= state.players.length) {
            state.firstLeaderIndex = 0;
          }
          saveState();
          renderSetupScreen();
        }
        return;
      }

      const playerRow = e.target.closest('[data-action="set-leader"]');
      if (playerRow) {
        const idx = parseInt(playerRow.getAttribute("data-idx"), 10);
        if (getEditingPlayerIndex() === idx) return;
        if (!Number.isNaN(idx) && idx >= 0 && idx < state.players.length && state.firstLeaderIndex !== idx) {
          sounds.tap();
          haptics.tap();
          state.firstLeaderIndex = idx;
          saveState();
          renderSetupScreen();
        }
      }
    });

    playersList.addEventListener("keydown", (e) => {
      const input = e.target.closest(".player-name-input");
      if (!input) return;
      const idx = parseInt(input.getAttribute("data-idx"), 10);
      if (e.key === "Enter") {
        e.preventDefault();
        sounds.tap();
        haptics.tap();
        commitEditingPlayer(idx, input.value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        sounds.tap();
        cancelEditingPlayer();
      }
    });

    playersList.addEventListener("focusout", (e) => {
      const input = e.target.closest(".player-name-input");
      if (!input) return;
      const idx = parseInt(input.getAttribute("data-idx"), 10);
      if (!Number.isNaN(idx) && getEditingPlayerIndex() === idx) {
        commitEditingPlayer(idx, input.value);
      }
    });
  }

  // Leader Intro: Press-and-Hold to Unlock Clover (prevents accidental peeks when passing phone)
  const btnUnlock = document.getElementById("btnUnlockLeader");
  if (btnUnlock) {
    const HOLD_DURATION_MS = 780;
    const RING_CIRCUMFERENCE = 2 * Math.PI * 11;
    const ringProgressEl = btnUnlock.querySelector(".hold-ring-progress");
    const hintEl = document.getElementById("txtHoldToOpenHint");

    let holdRafId = null;
    let holdStartTs = 0;
    let activePointerId = null;
    let activeKeyHold = false;
    let isUnlocked = false;
    let midTickFired = false;
    let nudgeTimer = null;
    let unlockTimeout = null;

    const setHoldVisual = (ratio) => {
      const clamped = Math.max(0, Math.min(1, ratio));
      btnUnlock.style.setProperty("--hold-progress", clamped.toFixed(4));
      if (ringProgressEl) {
        ringProgressEl.style.strokeDasharray = `${RING_CIRCUMFERENCE.toFixed(2)}`;
        ringProgressEl.style.strokeDashoffset = `${(RING_CIRCUMFERENCE * (1 - clamped)).toFixed(2)}`;
      }
    };

    const clearNudge = () => {
      clearTimeout(nudgeTimer);
      nudgeTimer = null;
      btnUnlock.classList.remove("is-nudged");
      if (hintEl) {
        hintEl.classList.remove("is-nudge");
        hintEl.textContent = getT().holdToOpenHint;
      }
    };

    const showShortTapNudge = () => {
      clearTimeout(nudgeTimer);
      btnUnlock.classList.remove("is-nudged");
      void btnUnlock.offsetWidth;
      btnUnlock.classList.add("is-nudged");
      if (hintEl) {
        hintEl.textContent = getT().holdToOpenNudge;
        hintEl.classList.add("is-nudge");
      }
      nudgeTimer = setTimeout(clearNudge, 1600);
    };

    const stopHold = (withNudge = false) => {
      if (holdRafId !== null) {
        cancelAnimationFrame(holdRafId);
        holdRafId = null;
      }
      clearTimeout(unlockTimeout);
      unlockTimeout = null;

      const elapsed = holdStartTs ? performance.now() - holdStartTs : 0;
      activePointerId = null;
      activeKeyHold = false;
      holdStartTs = 0;
      midTickFired = false;
      btnUnlock.classList.remove("is-holding", "is-complete");
      setHoldVisual(0);

      if (withNudge && !isUnlocked && elapsed > 0 && elapsed < HOLD_DURATION_MS) {
        showShortTapNudge();
      }
    };

    resetLeaderHoldUnlock = () => {
      isUnlocked = false;
      stopHold(false);
      clearNudge();
    };

    const completeHoldUnlock = () => {
      if (isUnlocked) return;
      isUnlocked = true;
      if (holdRafId !== null) {
        cancelAnimationFrame(holdRafId);
        holdRafId = null;
      }
      setHoldVisual(1);
      btnUnlock.classList.remove("is-holding");
      btnUnlock.classList.add("is-complete");
      sounds.place();
      haptics.place();

      unlockTimeout = setTimeout(() => {
        btnUnlock.classList.remove("is-complete");
        setHoldVisual(0);
        isUnlocked = false;
        switchScreen("screenLeaderWriting");
      }, 95);
    };

    const tickHold = (now) => {
      if (!holdStartTs || isUnlocked) return;
      const elapsed = now - holdStartTs;
      const progress = Math.min(1, elapsed / HOLD_DURATION_MS);
      setHoldVisual(progress);

      if (!midTickFired && progress >= 0.5) {
        midTickFired = true;
        haptics.tap();
      }

      if (progress >= 1) {
        completeHoldUnlock();
        return;
      }
      holdRafId = requestAnimationFrame(tickHold);
    };

    const beginHold = () => {
      if (isUnlocked || holdStartTs) return;
      clearNudge();
      sounds.init();
      sounds.tap();
      haptics.tap();
      holdStartTs = performance.now();
      midTickFired = false;
      btnUnlock.classList.add("is-holding");
      setHoldVisual(0.02);
      holdRafId = requestAnimationFrame(tickHold);
    };

    setHoldVisual(0);

    btnUnlock.addEventListener("contextmenu", (e) => {
      e.preventDefault();
    });

    btnUnlock.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (activePointerId !== null || activeKeyHold) return;
      activePointerId = e.pointerId;
      try {
        btnUnlock.setPointerCapture(e.pointerId);
      } catch (_) {}
      beginHold();
    });

    btnUnlock.addEventListener("pointermove", (e) => {
      if (activePointerId === null || e.pointerId !== activePointerId || isUnlocked) return;
      const rect = btnUnlock.getBoundingClientRect();
      const pad = 44;
      const outside =
        e.clientX < rect.left - pad ||
        e.clientX > rect.right + pad ||
        e.clientY < rect.top - pad ||
        e.clientY > rect.bottom + pad;
      if (outside) {
        stopHold(false);
      }
    });

    const onPointerRelease = (e) => {
      if (activePointerId === null || e.pointerId !== activePointerId) return;
      try {
        btnUnlock.releasePointerCapture(e.pointerId);
      } catch (_) {}
      if (!isUnlocked) {
        stopHold(e.type === "pointerup");
      }
    };
    btnUnlock.addEventListener("pointerup", onPointerRelease);
    btnUnlock.addEventListener("pointercancel", onPointerRelease);

    btnUnlock.addEventListener("keydown", (e) => {
      if ((e.key === " " || e.key === "Enter") && !e.repeat) {
        e.preventDefault();
        if (activePointerId !== null || activeKeyHold) return;
        activeKeyHold = true;
        beginHold();
      }
    });

    btnUnlock.addEventListener("keyup", (e) => {
      if (activeKeyHold && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        if (!isUnlocked) stopHold(true);
      }
    });

    btnUnlock.addEventListener("blur", () => {
      if (!isUnlocked && (activePointerId !== null || activeKeyHold)) {
        stopHold(false);
      }
    });
  }

  // Leader Writing: Reroll & Finish
  const btnReroll = document.getElementById("btnRerollLeaderCards");
  if (btnReroll) {
    btnReroll.addEventListener("click", () => {
      rerollLeaderCards(() => showRestoreToast(getT().deckAutoResetToast));
    });
  }

  const btnFinishLeader = document.getElementById("btnFinishLeaderTurn");
  if (btnFinishLeader) {
    btnFinishLeader.addEventListener("click", () => {
      finishLeaderWriting(() => switchScreen("screenTeamHandoff"));
    });
  }

  // Leader Writing: Loupe, Tappable Leaves, Quick Clue Chips, Side-Focus Carousel, and Card Rotation
  const leaderScreen = document.getElementById("screenLeaderWriting");
  if (leaderScreen) {
    leaderScreen.addEventListener("click", (e) => {
      const inspectBtn = e.target.closest('[data-action="inspect-card"]');
      if (inspectBtn) {
        e.stopPropagation();
        const cardId = inspectBtn.getAttribute("data-card-id");
        if (cardId) {
          openCardInspector({
            cardId,
            context: "leader",
            onRotate: rotateLeaderCard
          });
        }
        return;
      }

      const sideTab = e.target.closest(".sides-edge-tab[data-side-edge]");
      if (sideTab) {
        const edge = sideTab.getAttribute("data-side-edge");
        if (edge) {
          sounds.tap();
          haptics.tap();
          setLeaderFocusEdge(edge);
        }
        return;
      }

      const sideRotBtn = e.target.closest('[data-action="rotate-side-slot"]');
      if (sideRotBtn) {
        const which = parseInt(sideRotBtn.getAttribute("data-side-slot"), 10);
        rotateLeaderSideSlot(which === 2 ? 2 : 1);
        return;
      }

      const leafBtn = e.target.closest('[data-action="edit-clue"]');
      if (leafBtn) {
        const edge = leafBtn.getAttribute("data-edge");
        if (edge) openClueEditor(edge);
        return;
      }

      const chipBtn = e.target.closest(".clue-chip[data-clue-edge]");
      if (chipBtn) {
        const edge = chipBtn.getAttribute("data-clue-edge");
        if (edge) openClueEditor(edge);
        return;
      }

      const rotateBtn = e.target.closest('[data-action="rotate"]');
      if (rotateBtn) {
        const cardId = rotateBtn.getAttribute("data-card-id");
        if (cardId) rotateLeaderCard(cardId);
        return;
      }

      const cardEl = e.target.closest(".game-card");
      if (cardEl) {
        const cardId = cardEl.getAttribute("data-card-id");
        if (cardId) handleLeaderCardTap(cardId);
      }
    });

    leaderScreen.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        const leafBtn = e.target.closest('[data-action="edit-clue"]');
        if (leafBtn) {
          e.preventDefault();
          const edge = leafBtn.getAttribute("data-edge");
          if (edge) openClueEditor(edge);
        }
      }
    });
  }

  // Variant 3: Leader Side-by-Side Focus Carousel controls
  const btnLeaderSidesOverview = document.getElementById("btnLeaderSidesToggleOverview");
  if (btnLeaderSidesOverview) {
    btnLeaderSidesOverview.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      toggleLeaderSidesOverview();
    });
  }

  const btnLeaderSidePrev = document.getElementById("btnLeaderSidePrev");
  if (btnLeaderSidePrev) {
    btnLeaderSidePrev.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      stepLeaderFocusEdge(-1);
    });
  }

  const btnLeaderSideNext = document.getElementById("btnLeaderSideNext");
  if (btnLeaderSideNext) {
    btnLeaderSideNext.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      stepLeaderFocusEdge(1);
    });
  }

  const inputLeaderSideClue = document.getElementById("inputLeaderSideClue");
  if (inputLeaderSideClue) {
    inputLeaderSideClue.addEventListener("input", (e) => {
      handleLeaderSideClueInput(e.target.value);
    });
    inputLeaderSideClue.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        sounds.tap();
        haptics.tap();
        stepLeaderFocusEdge(1);
      }
    });
  }

  // Focus Clue Editor Sheet events
  const modalClueEditor = document.getElementById("modalClueEditor");
  const btnCloseClueEditor = document.getElementById("btnCloseClueEditor");
  const inputClueSheet = document.getElementById("inputClueSheet");
  const btnCluePrev = document.getElementById("btnCluePrev");
  const btnClueNext = document.getElementById("btnClueNext");

  if (btnCloseClueEditor) {
    btnCloseClueEditor.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      closeClueEditor();
    });
  }

  if (modalClueEditor) {
    modalClueEditor.addEventListener("click", (e) => {
      if (e.target === modalClueEditor) {
        closeClueEditor();
        return;
      }
      const tab = e.target.closest("[data-sheet-edge]");
      if (tab) {
        const edge = tab.getAttribute("data-sheet-edge");
        if (edge) openClueEditor(edge);
      }
    });
  }

  if (inputClueSheet) {
    inputClueSheet.addEventListener("input", (e) => {
      handleClueSheetInput(e.target.value);
    });
    inputClueSheet.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        stepClueEditor(1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeClueEditor();
      }
    });
  }

  if (btnCluePrev) {
    btnCluePrev.addEventListener("click", () => stepClueEditor(-1));
  }
  if (btnClueNext) {
    btnClueNext.addEventListener("click", () => stepClueEditor(1));
  }

  // Team Handoff: Ready to guess
  const btnStartTeam = document.getElementById("btnStartTeamGuessing");
  if (btnStartTeam) {
    btnStartTeam.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      switchScreen("screenTeamGuessing");
    });
  }

  const openTeamInspector = (cardId) => {
    if (!cardId) return;
    openCardInspector({
      cardId,
      context: "team",
      onRotate: rotateCard,
      onPlaceIntoSlot: (id, slotIdx) => {
        closeTrayDrawer();
        placeSpecificCardIntoSlot(id, slotIdx);
      },
      onReturnToTray: (slotIdx) => returnSlotCardToTray(slotIdx)
    });
  };

  // Team Guessing: Click handling on loupe buttons, rotate buttons, and empty slots
  const teamScreen = document.getElementById("screenTeamGuessing");
  if (teamScreen) {
    teamScreen.addEventListener("click", (e) => {
      const inspectBtn = e.target.closest('[data-action="inspect-card"]');
      if (inspectBtn) {
        e.stopPropagation();
        cancelPendingCardTap();
        const cardId = inspectBtn.getAttribute("data-card-id");
        if (cardId) openTeamInspector(cardId);
        return;
      }
      handleSlotOrCardTap(e.target);
    });
  }

  // Initialize unified Pointer/Touch Drag and Drop + Card Single/Double Tap + Center Rotate Drag
  initDragAndDrop({
    getRound: () => state.activeRound,
    onStateChange: (placedCardId) => {
      if (placedCardId) {
        markCardJustPlaced(placedCardId);
      }
      saveState();
      renderTeamGuessingScreen();
    },
    onCardClick: (cardEl, cardId) => {
      handleTeamCardPointerTap(cardEl, cardId);
    },
    onRotateClick: (cardId) => {
      cancelPendingCardTap();
      rotateCard(cardId);
    },
    onDragStart: () => {
      cancelPendingCardTap();
    }
  });

  // Team Guessing: Sand timer controls
  const btnTimerToggle = document.getElementById("btnTimerToggle");
  if (btnTimerToggle) {
    btnTimerToggle.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      sandTimer.toggle();
      persistTimerSnapshot();
    });
  }

  const btnTimerAdd30 = document.getElementById("btnTimerAdd30");
  if (btnTimerAdd30) {
    btnTimerAdd30.addEventListener("click", () => {
      if (state.activeRound && state.activeRound.gameMode === "blitz") return;
      sounds.tap();
      haptics.tap();
      if (state.activeRound) {
        state.activeRound.timerExpiredModalShown = false;
      }
      sandTimer.addSeconds(30);
      persistTimerSnapshot();
    });
  }

  // Sand Timer Expired Modal actions
  const modalTimerExpired = document.getElementById("modalTimerExpired");
  const btnTimerModalAdd30 = document.getElementById("btnTimerModalAdd30");
  const btnTimerModalCheck = document.getElementById("btnTimerModalCheck");
  const btnTimerModalAck = document.getElementById("btnTimerModalAck");

  if (btnTimerModalAdd30) btnTimerModalAdd30.addEventListener("click", handleTimerModalAdd30);
  if (btnTimerModalCheck) btnTimerModalCheck.addEventListener("click", handleTimerModalCheck);
  if (btnTimerModalAck) {
    btnTimerModalAck.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      closeTimerExpiredModal();
    });
  }
  if (modalTimerExpired) {
    modalTimerExpired.addEventListener("click", (e) => {
      if (e.target === modalTimerExpired) {
        sounds.tap();
        haptics.tap();
        closeTimerExpiredModal();
      }
    });
  }

  // Variant 1: Slide-Up Tray Drawer controls
  const btnOpenTrayDrawer = document.getElementById("btnOpenTrayDrawer");
  if (btnOpenTrayDrawer) {
    btnOpenTrayDrawer.addEventListener("click", () => openTrayDrawer(null));
  }
  const btnDrawerBarReset = document.getElementById("btnDrawerBarReset");
  if (btnDrawerBarReset) {
    btnDrawerBarReset.addEventListener("click", resetBoardToTray);
  }
  const btnDrawerShuffle = document.getElementById("btnDrawerShuffle");
  if (btnDrawerShuffle) {
    btnDrawerShuffle.addEventListener("click", shuffleTrayCards);
  }
  const btnCloseTrayDrawer = document.getElementById("btnCloseTrayDrawer");
  if (btnCloseTrayDrawer) {
    btnCloseTrayDrawer.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      closeTrayDrawer();
    });
  }
  const modalTrayDrawer = document.getElementById("modalTrayDrawer");
  if (modalTrayDrawer) {
    modalTrayDrawer.addEventListener("click", (e) => {
      if (e.target === modalTrayDrawer) {
        sounds.tap();
        haptics.tap();
        closeTrayDrawer();
      }
    });
  }
  const drawerCardsContainer = document.getElementById("drawerTrayCardsContainer");
  if (drawerCardsContainer) {
    drawerCardsContainer.addEventListener("click", (e) => {
      const inspectBtn = e.target.closest('[data-action="inspect-card"]');
      if (inspectBtn) {
        e.stopPropagation();
        const cardId = inspectBtn.getAttribute("data-card-id");
        if (cardId) openTeamInspector(cardId);
        return;
      }
      const rotBtn = e.target.closest('[data-action="rotate"]');
      if (rotBtn) {
        e.stopPropagation();
        const cardId = rotBtn.getAttribute("data-card-id");
        if (cardId) rotateCard(cardId);
        return;
      }
      const cardEl = e.target.closest(".game-card[data-card-id]");
      if (cardEl) {
        const cardId = cardEl.getAttribute("data-card-id");
        if (cardId) handleDrawerCardClick(cardId);
      }
    });
  }

  // Variant 3: Team Quadrant Side-Focus controls
  const btnTeamSidesOverview = document.getElementById("btnTeamSidesToggleOverview");
  if (btnTeamSidesOverview) {
    btnTeamSidesOverview.addEventListener("click", toggleTeamSidesOverview);
  }
  const teamSidesMiniSlots = document.getElementById("teamSidesMiniSlots");
  if (teamSidesMiniSlots) {
    teamSidesMiniSlots.addEventListener("click", (e) => {
      const pill = e.target.closest("[data-focus-slot]");
      if (!pill) return;
      const idx = parseInt(pill.getAttribute("data-focus-slot"), 10);
      if (!Number.isNaN(idx)) setTeamFocusSlot(idx);
    });
  }
  const btnTeamSidePrevSlot = document.getElementById("btnTeamSidePrevSlot");
  if (btnTeamSidePrevSlot) {
    btnTeamSidePrevSlot.addEventListener("click", () => stepTeamFocusSlot(-1));
  }
  const btnTeamSideNextSlot = document.getElementById("btnTeamSideNextSlot");
  if (btnTeamSideNextSlot) {
    btnTeamSideNextSlot.addEventListener("click", () => stepTeamFocusSlot(1));
  }
  const teamSidesSlotActions = document.getElementById("teamSidesSlotActions");
  if (teamSidesSlotActions) {
    teamSidesSlotActions.addEventListener("click", (e) => {
      const rotBtn = e.target.closest('[data-action="sides-rotate-focused"]');
      if (rotBtn) {
        const cardId = rotBtn.getAttribute("data-card-id");
        if (cardId) rotateCard(cardId);
        return;
      }
      const retBtn = e.target.closest('[data-action="sides-return-focused"]');
      if (retBtn) {
        const slotIdx = parseInt(retBtn.getAttribute("data-slot-index"), 10);
        if (!Number.isNaN(slotIdx)) returnSlotCardToTray(slotIdx);
      }
    });
  }
  const teamSidesFocusSlot = document.getElementById("teamSidesFocusSlot");
  if (teamSidesFocusSlot) {
    teamSidesFocusSlot.addEventListener("click", (e) => {
      const inspectBtn = e.target.closest('[data-action="inspect-card"]');
      if (inspectBtn) {
        e.stopPropagation();
        const cardId = inspectBtn.getAttribute("data-card-id");
        if (cardId) openTeamInspector(cardId);
        return;
      }
      const rotBtn = e.target.closest('[data-action="rotate"]');
      if (rotBtn) {
        e.stopPropagation();
        const cardId = rotBtn.getAttribute("data-card-id");
        if (cardId) rotateCard(cardId);
      }
    });
  }
  const teamSidesTrayStrip = document.getElementById("teamSidesTrayStrip");
  if (teamSidesTrayStrip) {
    teamSidesTrayStrip.addEventListener("click", (e) => {
      const inspectBtn = e.target.closest('[data-action="inspect-card"]');
      if (inspectBtn) {
        e.stopPropagation();
        const cardId = inspectBtn.getAttribute("data-card-id");
        if (cardId) openTeamInspector(cardId);
        return;
      }
      const rotBtn = e.target.closest('[data-action="rotate"]');
      if (rotBtn) {
        e.stopPropagation();
        const cardId = rotBtn.getAttribute("data-card-id");
        if (cardId) rotateCard(cardId);
        return;
      }
      const cardEl = e.target.closest(".game-card[data-card-id]");
      if (cardEl) {
        const cardId = cardEl.getAttribute("data-card-id");
        if (cardId) handleSidesTrayCardTap(cardId);
      }
    });
  }
  const btnSidesShuffleTray = document.getElementById("btnSidesShuffleTray");
  if (btnSidesShuffleTray) btnSidesShuffleTray.addEventListener("click", shuffleTrayCards);
  const btnSidesResetTray = document.getElementById("btnSidesResetTray");
  if (btnSidesResetTray) btnSidesResetTray.addEventListener("click", resetBoardToTray);

  const btnShuffleTray = document.getElementById("btnShuffleTray");
  if (btnShuffleTray) {
    btnShuffleTray.addEventListener("click", shuffleTrayCards);
  }

  const btnResetTray = document.getElementById("btnClearBoardToTray");
  if (btnResetTray) {
    btnResetTray.addEventListener("click", resetBoardToTray);
  }

  const btnCheckSol = document.getElementById("btnCheckSolution");
  if (btnCheckSol) {
    btnCheckSol.addEventListener("click", () => {
      checkTeamSolution(getTeamCallbacks());
    });
  }

  // Summary Screen: 3-Tab Switch (Original / Team Guess / Traps)
  const bindSummaryTab = (btnId, viewMode) => {
    const el = document.getElementById(btnId);
    if (!el) return;
    el.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      if (state.activeRound) {
        state.activeRound.summaryViewMode = viewMode;
        saveState();
        renderSummaryScreen();
      }
    });
  };
  bindSummaryTab("btnToggleSecretView", "secret");
  bindSummaryTab("btnToggleTeamView", "team");
  bindSummaryTab("btnToggleTrapsView", "traps");

  // Summary Screen: Card Loupe Inspector trigger
  const summaryScreen = document.getElementById("screenSummary");
  if (summaryScreen) {
    summaryScreen.addEventListener("click", (e) => {
      const inspectBtn = e.target.closest('[data-action="inspect-card"]');
      if (!inspectBtn) return;
      e.stopPropagation();
      const cardId = inspectBtn.getAttribute("data-card-id");
      if (cardId) {
        openCardInspector({ cardId, context: "summary" });
      }
    });
  }

  const btnNextRound = document.getElementById("btnNextRoundOrFinish");
  if (btnNextRound) {
    btnNextRound.addEventListener("click", () => {
      handleNextRoundOrFinish(
        (nextIdx) => {
          setupRound(nextIdx);
          switchScreen("screenLeaderIntro");
        },
        () => {
          switchScreen("screenGameOver");
        }
      );
    });
  }

  // Summary Screen: Voluntary Finish Marathon button
  const btnStopMarathon = document.getElementById("btnStopMarathon");
  if (btnStopMarathon) {
    btnStopMarathon.addEventListener("click", () => {
      sounds.fanfare();
      haptics.fanfare();
      recordActiveRoundToHistory();
      saveState();
      switchScreen("screenGameOver");
    });
  }

  // Game Over: Play Again -> launches Step-by-Step Setup Wizard
  const btnPlayAgain = document.getElementById("btnPlayAgain");
  if (btnPlayAgain) {
    btnPlayAgain.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      clearSavedMatchState();
      saveState();
      switchScreen("screenSetupPlayers");
    });
  }

  // Game Over: Tapping trophy icon fires a celebratory confetti replay
  const iconGameOver = document.getElementById("iconGameOver");
  if (iconGameOver) {
    iconGameOver.addEventListener("click", () => {
      sounds.tap();
      haptics.tap();
      triggerConfetti("burst");
    });
  }

  // PWA Install Prompt (in Quick Settings + iOS Safari guide)
  pwaUiController = setupPwaInstallUI();

  // Offline / Online Connectivity Indicator
  setupOfflineIndicator();

  // Save state safely before page reload/suspension & guard active matches against accidental reload or back-swipe
  const flushMatchState = () => {
    persistTimerSnapshot();
    saveState();
  };

  window.addEventListener("beforeunload", (e) => {
    flushMatchState();
    if (isReinstallingApp) return;
    if (isMatchInProgress()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  window.addEventListener("popstate", () => {
    if (isCardInspectorOpen()) {
      closeCardInspector();
      if (isMatchInProgress()) armMatchBackGuard();
      return;
    }
    if (isTrayDrawerOpen()) {
      closeTrayDrawer();
      if (isMatchInProgress()) armMatchBackGuard();
      return;
    }
    if (isTimerExpiredModalOpen()) {
      closeTimerExpiredModal();
      if (isMatchInProgress()) armMatchBackGuard();
      return;
    }
    if (isClueEditorOpen()) {
      closeClueEditor();
      if (isMatchInProgress()) {
        armMatchBackGuard();
      }
      return;
    }

    if (isMatchInProgress()) {
      matchHistoryGuardActive = false;
      armMatchBackGuard();
      openConfirmModal("exit_save");
    }
  });

  window.addEventListener("pagehide", flushMatchState);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushMatchState();
    }
  });
}

// ============================================================================
// 6. SAFE SCOPED REINSTALL (PRESERVES ALL SAVES & SIBLING GITHUB PAGES APPS)
// ============================================================================
async function reinstallAppPreservingSaves() {
  const t = getT();
  const btn = document.getElementById("btnReinstallApp");
  const statusEl = document.getElementById("txtReinstallStatus");

  const showError = (msg) => {
    sounds.miss();
    haptics.miss();
    if (btn) btn.disabled = false;
    if (statusEl) {
      statusEl.textContent = msg;
      statusEl.classList.add("is-error");
      statusEl.style.display = "block";
    }
  };

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    showError(t.reinstallOfflineError);
    return;
  }

  sounds.tap();
  haptics.tap();

  if (btn) btn.disabled = true;
  if (statusEl) {
    statusEl.textContent = t.reinstallWorking;
    statusEl.classList.remove("is-error");
    statusEl.style.display = "block";
  }

  // 1. Real network probe BEFORE deleting any cached files
  try {
    const probeUrl = new URL("./index.html", window.location.href);
    probeUrl.searchParams.set("_probe", Date.now().toString(36));
    const probeResp = await fetch(probeUrl.href, { cache: "no-store" });
    if (!probeResp || !probeResp.ok) {
      showError(t.reinstallOfflineError);
      return;
    }
  } catch (_) {
    showError(t.reinstallOfflineError);
    return;
  }

  // 2. Flush current state & timer to localStorage/sessionStorage (NEVER touch saved data!)
  persistTimerSnapshot();
  saveState();
  isReinstallingApp = true;

  const scopeUrl = new URL("./", window.location.href).href;
  const scopeSlug =
    new URL(scopeUrl).pathname
      .replace(/[^a-z0-9]/gi, "_")
      .replace(/^_+|_+$/g, "") || "root";
  const cachePrefix = `udachnye-slova-so-clover-${scopeSlug}-`;

  try {
    // 3. Delete ONLY caches belonging to THIS exact app scope
    if (typeof caches !== "undefined" && typeof caches.keys === "function") {
      const keys = await caches.keys();
      await Promise.allSettled(
        keys
          .filter((key) => key.startsWith(cachePrefix))
          .map((key) => caches.delete(key))
      );
    }

    // 4. Unregister ONLY THIS app's exact scoped Service Worker
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration("./");
      if (reg && reg.scope === scopeUrl) {
        await reg.unregister();
      } else if (typeof navigator.serviceWorker.getRegistrations === "function") {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.allSettled(
          regs.filter((r) => r.scope === scopeUrl).map((r) => r.unregister())
        );
      }
    }
  } catch (_) {}

  // 5. Reload with temporary cache-busting query param
  const reloadUrl = new URL(window.location.href);
  reloadUrl.searchParams.set("_reinstall", Date.now().toString(36));
  window.location.replace(reloadUrl.href);
}

function showRestoreToast(message) {
  const toast = document.getElementById("restoreToast");
  if (!toast || !message) return;
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => {
    toast.classList.remove("visible");
  }, 3600);
}

// ============================================================================
// 7. PWA INSTALL EXPERIENCE (SETTINGS MODAL + iOS SAFARI GUIDE)
// ============================================================================
function setupPwaInstallUI() {
  const btnSettingsInstall = document.getElementById("btnPwaInstall");
  const txtSettingsInstall = document.getElementById("txtInstallBtn");
  const txtInstalledStatus = document.getElementById("txtPwaInstalledStatus");
  const modalIos = document.getElementById("modalIosInstall");
  const btnCloseIos = document.getElementById("btnCloseIosInstall");
  const btnAckIos = document.getElementById("btnAckIosInstall");

  const closeIosModal = () => {
    sounds.tap();
    haptics.tap();
    if (modalIos) modalIos.classList.remove("active");
  };
  if (btnCloseIos) btnCloseIos.addEventListener("click", closeIosModal);
  if (btnAckIos) btnAckIos.addEventListener("click", closeIosModal);
  if (modalIos) {
    modalIos.addEventListener("click", (e) => {
      if (e.target === modalIos) closeIosModal();
    });
  }

  const ua = (window.navigator.userAgent || "").toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let deferredPrompt = null;
  let installed =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  const refreshLabels = () => {
    const t = getT();
    if (installed) {
      if (btnSettingsInstall) btnSettingsInstall.style.display = "none";
      if (txtInstalledStatus) {
        txtInstalledStatus.textContent = t.pwaInstalledStatus;
        txtInstalledStatus.style.display = "block";
      }
      return;
    }

    if (txtInstalledStatus) txtInstalledStatus.style.display = "none";
    if (btnSettingsInstall) btnSettingsInstall.style.display = "inline-flex";

    if (deferredPrompt) {
      if (txtSettingsInstall) txtSettingsInstall.textContent = t.installBtn;
    } else if (isIOS) {
      if (txtSettingsInstall) txtSettingsInstall.textContent = t.installBtnIos;
    } else {
      if (txtSettingsInstall) txtSettingsInstall.textContent = t.installBtnManual;
    }
  };

  const triggerInstallFlow = async () => {
    const t = getT();
    sounds.tap();
    haptics.tap();

    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === "accepted") {
          installed = true;
        }
      } catch (_) {}
      deferredPrompt = null;
      refreshLabels();
    } else if (isIOS && modalIos) {
      const modalSettings = document.getElementById("modalSettings");
      if (modalSettings) modalSettings.classList.remove("active");
      modalIos.classList.add("active");
    } else {
      showRestoreToast(t.manualInstallToast);
    }
  };

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    refreshLabels();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installed = true;
    refreshLabels();
  });

  if (btnSettingsInstall) {
    btnSettingsInstall.addEventListener("click", triggerInstallFlow);
  }

  refreshLabels();
  return { refreshLabels };
}

function setupOfflineIndicator() {
  const indicator = document.getElementById("offlineIndicator");
  if (!indicator) return;

  const updateOnlineState = () => {
    indicator.classList.toggle("visible", !navigator.onLine);
  };

  window.addEventListener("online", () => {
    updateOnlineState();
    discoverExtraDecks(() => {
      syncSelectedDecksWithAvailable();
      if (SETUP_SCREENS.has(state.screen)) renderSetupScreen();
    });
  });
  window.addEventListener("offline", updateOnlineState);
  updateOnlineState();
}

function registerScopedServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

  navigator.serviceWorker
    .register("./sw.js", { scope: "./", updateViaCache: "none" })
    .then(async (registration) => {
      const extraUrls = AVAILABLE_DECKS.filter((d) => d.fileName).map(
        (d) => new URL(`./decks/${encodeURIComponent(d.fileName)}`, window.location.href).href
      );
      if (extraUrls.length === 0) return;

      const worker = registration.active || (await navigator.serviceWorker.ready)?.active;
      if (worker) {
        worker.postMessage({ type: "CACHE_URLS", urls: extraUrls });
      }
    })
    .catch(() => {});
}

function setupScreenWakeLock() {
  if (typeof navigator === "undefined" || !("wakeLock" in navigator) || !navigator.wakeLock) return;

  let wakeLockSentinel = null;
  let isRequesting = false;

  const acquireWakeLock = async () => {
    if (wakeLockSentinel || isRequesting) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;

    isRequesting = true;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      wakeLockSentinel = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null;
        }
      });
    } catch (_) {
    } finally {
      isRequesting = false;
    }
  };

  acquireWakeLock();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      acquireWakeLock();
    }
  });
  window.addEventListener("focus", acquireWakeLock);
  window.addEventListener("pageshow", acquireWakeLock);

  const onUserGesture = () => {
    if (!wakeLockSentinel) {
      acquireWakeLock();
    }
  };
  window.addEventListener("pointerdown", onUserGesture, { passive: true });
  window.addEventListener("touchstart", onUserGesture, { passive: true });
  window.addEventListener("keydown", onUserGesture, { passive: true });
}

// ============================================================================
// 8. INITIALIZATION ON DOM READY
// ============================================================================
document.addEventListener("DOMContentLoaded", () => {
  applyTheme(state.theme);
  applyDisplaySettings(state);
  bindCardInspectorEvents();
  bindSmartTextResizeListener(() => state.smartTextFit !== false);
  registerScopedServiceWorker();
  setupScreenWakeLock();
  setupEventListeners();
  updateLanguageUI();

  const isGameOverRecoverable =
    state.screen === "screenGameOver" && Array.isArray(state.roundHistory) && state.roundHistory.length > 0;
  const isActiveRoundRecoverable =
    MATCH_SCREENS.has(state.screen) && Boolean(state.activeRound);

  if (
    !VALID_SCREENS.includes(state.screen) ||
    (!isActiveRoundRecoverable && !isGameOverRecoverable && !SETUP_SCREENS.has(state.screen))
  ) {
    state.screen = "screenSetup";
  }

  setTeamScreenCallbacks(getTeamCallbacks());
  switchScreen(state.screen, { animate: false });

  // Restore any pending attempt result modal if reloaded mid-evaluation
  restorePendingAttemptModal(getTeamCallbacks());

  // Check if page was just safely reinstalled/updated via Quick Settings
  const bootUrl = new URL(window.location.href);
  const wasReinstalled = bootUrl.searchParams.has("_reinstall");
  if (wasReinstalled) {
    bootUrl.searchParams.delete("_reinstall");
    try {
      window.history.replaceState({}, "", bootUrl.pathname + bootUrl.search + bootUrl.hash);
    } catch (_) {}
  }

  const t = getT();
  if (wasReinstalled) {
    showRestoreToast(t.reinstallSuccessToast);
  } else if (isActiveRoundRecoverable && state.activeRound) {
    showRestoreToast(t.gameRestoredToast(state.activeRound.roundNum, state.activeRound.totalRounds));
  } else if (isGameOverRecoverable) {
    showRestoreToast(t.gameOverRestoredToast);
  }

  // Auto-discover any extra .js deck files placed in decks/
  discoverExtraDecks(() => {
    syncSelectedDecksWithAvailable();
    if (SETUP_SCREENS.has(state.screen)) {
      renderSetupScreen();
    }
  });
});
