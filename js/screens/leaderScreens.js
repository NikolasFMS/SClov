/**
 * Leader Screens Controller
 * Handles leader privacy gate, interactive 4-leaf clover board,
 * quick clue progress chips, Focus Clue Editor sheet,
 * and Variant 3 Side-by-Side Focus Carousel ("sides" layout).
 */
import { state, saveState, getT } from "../state.js";
import { renderCloverBoard } from "../components/boardRenderer.js";
import {
  getBoardEdgePairs,
  generateRoundCards,
  commitRoundUsedWords,
  getEffectiveDistractorCount,
  shuffle
} from "../gameLogic.js";
import { scheduleSmartTextFit } from "../utils/textFit.js";
import { sounds } from "../audio.js";
import { haptics } from "../haptics.js";
import { sandTimer } from "../timer.js";

const EDGES = ["north", "east", "south", "west"];
const EDGE_SLOT_INDICES = {
  north: [0, 1],
  east: [1, 3],
  south: [2, 3],
  west: [0, 2]
};

let lastRotatedLeaderCardId = null;
let lastLeaderCardTap = { cardId: null, time: 0 };
let activeClueEdge = null;

// Variant 3 ("sides") Leader Focus Carousel state
let leaderFocusEdge = "north";
let leaderSidesOverviewMode = false;

function formatHearts(lives, maxLives) {
  const filled = Math.max(0, Math.min(maxLives, lives));
  return "❤️".repeat(filled) + "🖤".repeat(Math.max(0, maxLives - filled));
}

function getEdgeDirectionLabel(edge, t) {
  if (edge === "north") return t.lblNorth;
  if (edge === "east") return t.lblEast;
  if (edge === "south") return t.lblSouth;
  return t.lblWest;
}

export function resetLeaderViewSession() {
  leaderFocusEdge = "north";
  leaderSidesOverviewMode = false;
}

export function setLeaderFocusEdge(edge) {
  if (!EDGES.includes(edge)) return;
  leaderFocusEdge = edge;
  renderLeaderWritingScreen();
}

export function stepLeaderFocusEdge(delta = 1) {
  const idx = EDGES.indexOf(leaderFocusEdge);
  leaderFocusEdge = EDGES[(idx + (delta >= 0 ? 1 : 3)) % 4];
  renderLeaderWritingScreen();
}

export function toggleLeaderSidesOverview() {
  leaderSidesOverviewMode = !leaderSidesOverviewMode;
  renderLeaderWritingScreen();
}

export function handleLeaderSideClueInput(rawValue) {
  const round = state.activeRound;
  if (!round) return;
  round.clues[leaderFocusEdge] = String(rawValue || "").trim();
  saveState();
  syncLeaderSideTabsAndButtons();
  validateLeaderInputs(false);
}

export function rotateLeaderSideSlot(whichSlot) {
  const round = state.activeRound;
  if (!round) return;
  const pairSlots = EDGE_SLOT_INDICES[leaderFocusEdge] || [0, 1];
  const slotIdx = pairSlots[whichSlot === 2 ? 1 : 0];
  const item = round.secretBoard?.[slotIdx];
  if (item && item.card) {
    rotateLeaderCard(item.card.id);
  }
}

function syncLeaderSideTabsAndButtons() {
  const t = getT();
  const round = state.activeRound;
  if (!round) return;

  const tabMeta = [
    { edge: "north", id: "btnLeaderSideNorth", label: `↑ ${t.dirShortNorth}` },
    { edge: "east", id: "btnLeaderSideEast", label: `→ ${t.dirShortEast}` },
    { edge: "south", id: "btnLeaderSideSouth", label: `↓ ${t.dirShortSouth}` },
    { edge: "west", id: "btnLeaderSideWest", label: `← ${t.dirShortWest}` }
  ];

  tabMeta.forEach(({ edge, id, label }) => {
    const el = document.getElementById(id);
    if (!el) return;
    const filled = Boolean((round.clues[edge] || "").trim());
    el.textContent = filled ? `${label} ✓` : label;
    el.classList.toggle("active", edge === leaderFocusEdge);
    el.classList.toggle("filled", filled);
  });
}

function renderLeaderSidesStage() {
  const t = getT();
  const round = state.activeRound;
  if (!round) return;

  const pairs = getBoardEdgePairs(round.secretBoard, state.lang);
  const currentPair = pairs[leaderFocusEdge] || ["—", "—"];
  const pairSlots = EDGE_SLOT_INDICES[leaderFocusEdge] || [0, 1];

  setText("txtLeaderSideHeading", getEdgeDirectionLabel(leaderFocusEdge, t));
  setText("txtLeaderSidesOverview", t.sidesBtnOverview);
  setText("txtLeaderSideCard1Lbl", t.sidesLeaderCardHint(pairSlots[0] + 1));
  setText("txtLeaderSideCard2Lbl", t.sidesLeaderCardHint(pairSlots[1] + 1));
  setText("txtLeaderSideWord1", currentPair[0]);
  setText("txtLeaderSideWord2", currentPair[1]);
  setText("txtLeaderSideRot1", t.sidesRotateCard);
  setText("txtLeaderSideRot2", t.sidesRotateCard);

  const btnRot1 = document.getElementById("btnLeaderSideRotate1");
  const btnRot2 = document.getElementById("btnLeaderSideRotate2");
  if (btnRot1) btnRot1.setAttribute("data-side-slot", "1");
  if (btnRot2) btnRot2.setAttribute("data-side-slot", "2");

  const inputEl = document.getElementById("inputLeaderSideClue");
  if (inputEl) {
    inputEl.placeholder = t.clueInputPlaceholder;
    const currentVal = round.clues[leaderFocusEdge] || "";
    if (document.activeElement !== inputEl || inputEl.value !== currentVal) {
      inputEl.value = currentVal;
    }
  }

  syncLeaderSideTabsAndButtons();

  const stageEl = document.getElementById("leaderSidesStage");
  if (stageEl) {
    scheduleSmartTextFit(stageEl, state.smartTextFit !== false);
  }
}

export function renderLeaderIntroScreen() {
  const t = getT();
  const round = state.activeRound;
  if (!round) return;

  const isMarathon = round.gameMode === "marathon";
  setText(
    "txtLeaderRoundNumber",
    isMarathon ? t.roundMarathonNum(round.roundNum) : t.roundXofY(round.roundNum, round.totalRounds)
  );
  setText("txtLeaderScoreMeta", t.scoreShort(state.totalScore));
  setText("txtLeaderNameIntro", round.leaderName);

  const modeStatusEl = document.getElementById("txtLeaderModeStatus");
  if (modeStatusEl) {
    modeStatusEl.className = "mode-status-line";
    if (round.gameMode === "marathon") {
      modeStatusEl.textContent = `${t.marathonLivesLabel}: ${formatHearts(state.marathonLives, state.marathonMaxLives)}`;
      modeStatusEl.classList.add("mode-status-line--marathon");
      modeStatusEl.style.display = "inline-flex";
    } else if (round.gameMode === "blitz") {
      const rem = typeof state.blitzRemainingSeconds === "number" ? state.blitzRemainingSeconds : state.blitzDuration;
      modeStatusEl.textContent = `⚡ ${t.blitzBankLabel}: ${sandTimer.formatTime(rem)}`;
      modeStatusEl.classList.add("mode-status-line--blitz");
      modeStatusEl.style.display = "inline-flex";
    } else if (round.gameMode === "hard") {
      const traps = typeof round.distractorCount === "number" ? round.distractorCount : getEffectiveDistractorCount(state, "hard");
      modeStatusEl.textContent = `🔥 ${t.gameModeHardTitle} · +${traps}`;
      modeStatusEl.classList.add("mode-status-line--hard");
      modeStatusEl.style.display = "inline-flex";
    } else {
      modeStatusEl.style.display = "none";
    }
  }
}

export function renderLeaderWritingScreen() {
  const t = getT();
  const round = state.activeRound;
  if (!round) return;

  setText("txtLeaderNameBadge", round.leaderName);
  setText("txtLeaderHudScore", t.scoreShort(state.totalScore));

  const isSidesLayout = state.tableLayout === "sides";
  const showSidesFocus = isSidesLayout && !leaderSidesOverviewMode;

  const classicWrap = document.getElementById("leaderClassicWrap");
  const sidesStage = document.getElementById("leaderSidesStage");

  if (classicWrap) classicWrap.style.display = showSidesFocus ? "none" : "flex";
  if (sidesStage) sidesStage.style.display = showSidesFocus ? "flex" : "none";

  // Show a return-to-focus button inside classic overview when user toggled overview from "sides"
  let returnFocusBtn = document.getElementById("btnLeaderReturnSidesFocus");
  if (isSidesLayout && leaderSidesOverviewMode && classicWrap) {
    if (!returnFocusBtn) {
      returnFocusBtn = document.createElement("button");
      returnFocusBtn.type = "button";
      returnFocusBtn.id = "btnLeaderReturnSidesFocus";
      returnFocusBtn.className = "btn-sides-return-banner";
      returnFocusBtn.addEventListener("click", () => {
        sounds.tap();
        haptics.tap();
        leaderSidesOverviewMode = false;
        renderLeaderWritingScreen();
      });
      classicWrap.insertBefore(returnFocusBtn, classicWrap.firstChild);
    }
    returnFocusBtn.textContent = `← ${t.sidesBtnFocus}`;
    returnFocusBtn.style.display = "inline-flex";
  } else if (returnFocusBtn) {
    returnFocusBtn.style.display = "none";
  }

  if (showSidesFocus) {
    renderLeaderSidesStage();
  } else {
    // Render interactive clover board for leader (tappable leaves + rotatable cards)
    const boardEl = document.getElementById("boardContainerLeader");
    const rotatedId = lastRotatedLeaderCardId;
    lastRotatedLeaderCardId = null;

    renderCloverBoard(
      boardEl,
      {
        slots: round.secretBoard,
        clues: round.clues,
        showWordPreviews: true,
        canInteract: true,
        isLeaderMode: true,
        justRotatedCardId: rotatedId
      },
      state
    );

    // Sync 4 Quick-Tap Clue Progress Chips
    const chipConfigs = [
      { edge: "north", chipId: "chipClueNorth", valId: "chipValNorth", dirId: "chipDirNorth", shortLabel: t.dirShortNorth },
      { edge: "east", chipId: "chipClueEast", valId: "chipValEast", dirId: "chipDirEast", shortLabel: t.dirShortEast },
      { edge: "south", chipId: "chipClueSouth", valId: "chipValSouth", dirId: "chipDirSouth", shortLabel: t.dirShortSouth },
      { edge: "west", chipId: "chipClueWest", valId: "chipValWest", dirId: "chipDirWest", shortLabel: t.dirShortWest }
    ];

    chipConfigs.forEach(({ edge, chipId, valId, dirId, shortLabel }) => {
      const val = (round.clues[edge] || "").trim();
      const chipEl = document.getElementById(chipId);
      if (chipEl) {
        chipEl.classList.toggle("filled", Boolean(val));
        chipEl.classList.toggle("active", activeClueEdge === edge);
      }
      setText(dirId, shortLabel);
      setText(valId, val || "—");
    });

    // If the Focus Clue Editor sheet is currently open (e.g. after lang switch or card rotate), refresh it too
    if (isClueEditorOpen() && activeClueEdge) {
      renderClueEditorContent(false);
    }
  }

  validateLeaderInputs(false);
}

export function validateLeaderInputs(shouldSave = true) {
  const t = getT();
  const round = state.activeRound;
  if (!round) return;

  const clues = round.clues || { north: "", east: "", south: "", west: "" };
  const filledCount = EDGES.filter((edge) => Boolean((clues[edge] || "").trim())).length;
  setText("txtCluesCountBadge", `${filledCount} / 4`);

  const btnFinish = document.getElementById("btnFinishLeaderTurn");
  const txtReady = document.getElementById("txtCloverReadyBtn");

  if (filledCount === 4) {
    if (btnFinish) btnFinish.disabled = false;
    if (txtReady) txtReady.textContent = t.btnReadyPassTurn;
  } else {
    if (btnFinish) btnFinish.disabled = true;
    if (txtReady) txtReady.textContent = t.btnFillAllClues;
  }

  if (shouldSave) {
    saveState();
  }
}

// ============================================================================
// FOCUS CLUE EDITOR SHEET (Zero-Scroll Mobile Keyboard Input)
// ============================================================================
export function isClueEditorOpen() {
  const modal = document.getElementById("modalClueEditor");
  return Boolean(modal && modal.classList.contains("active"));
}

function renderClueEditorContent(focusInput = true) {
  const t = getT();
  const round = state.activeRound;
  if (!round || !activeClueEdge) return;

  const pairs = getBoardEdgePairs(round.secretBoard, state.lang);
  const currentPair = pairs[activeClueEdge] || ["", ""];
  const currentVal = round.clues[activeClueEdge] || "";

  setText("txtClueSheetDirection", getEdgeDirectionLabel(activeClueEdge, t));
  setText("txtClueSheetWord1", currentPair[0]);
  setText("txtClueSheetWord2", currentPair[1]);

  // Update 4 edge tabs inside the sheet
  const tabMap = {
    north: { id: "tabSheetNorth", label: t.dirShortNorth },
    east: { id: "tabSheetEast", label: t.dirShortEast },
    south: { id: "tabSheetSouth", label: t.dirShortSouth },
    west: { id: "tabSheetWest", label: t.dirShortWest }
  };

  EDGES.forEach((edge) => {
    const info = tabMap[edge];
    const tabEl = document.getElementById(info.id);
    if (tabEl) {
      tabEl.textContent = info.label;
      tabEl.classList.toggle("active", edge === activeClueEdge);
      tabEl.classList.toggle("filled", Boolean((round.clues[edge] || "").trim()));
    }
  });

  const inputEl = document.getElementById("inputClueSheet");
  if (inputEl) {
    inputEl.placeholder = t.clueInputPlaceholder;
    if (inputEl.value !== currentVal) {
      inputEl.value = currentVal;
    }
    const allOthersFilled = EDGES.filter((e) => e !== activeClueEdge).every((e) => Boolean((round.clues[e] || "").trim()));
    const isLastEdge = activeClueEdge === "west";
    const finishAction = allOthersFilled || isLastEdge;
    inputEl.setAttribute("enterkeyhint", finishAction ? "done" : "next");
    setText("txtClueNextBtn", finishAction ? t.btnClueSaveDone : t.btnClueNext);

    if (focusInput) {
      // Focus cleanly after sheet paint so mobile keyboard opens smoothly
      requestAnimationFrame(() => {
        inputEl.focus({ preventScroll: true });
        try {
          const len = inputEl.value.length;
          inputEl.setSelectionRange(len, len);
        } catch (_) {}
      });
    }
  }
}

export function openClueEditor(edge = "north") {
  const round = state.activeRound;
  if (!round) return;

  const safeEdge = EDGES.includes(edge) ? edge : "north";
  activeClueEdge = safeEdge;

  sounds.tap();
  haptics.tap();

  const modal = document.getElementById("modalClueEditor");
  if (modal) {
    modal.classList.add("active");
  }

  renderClueEditorContent(true);
}

export function closeClueEditor() {
  const modal = document.getElementById("modalClueEditor");
  const inputEl = document.getElementById("inputClueSheet");
  if (inputEl) {
    inputEl.blur();
  }
  if (modal) {
    modal.classList.remove("active");
  }
  activeClueEdge = null;
  renderLeaderWritingScreen();
}

export function handleClueSheetInput(rawValue) {
  const round = state.activeRound;
  if (!round || !activeClueEdge) return;

  const cleaned = String(rawValue || "").trim();
  round.clues[activeClueEdge] = cleaned;
  saveState();

  // Live-update chips, sheet tabs, and board leaf without stealing focus
  renderLeaderWritingScreen();
}

export function stepClueEditor(delta = 1) {
  const round = state.activeRound;
  if (!round || !activeClueEdge) return;

  sounds.tap();
  haptics.tap();

  const currentIdx = EDGES.indexOf(activeClueEdge);
  if (delta > 0) {
    // Check if all 4 clues are filled -> close sheet immediately when pressing Done/Next
    const allFilled = EDGES.every((e) => Boolean((round.clues[e] || "").trim()));
    if (allFilled) {
      closeClueEditor();
      return;
    }

    // Otherwise jump to next empty edge clockwise (wrapping around)
    for (let step = 1; step <= 4; step++) {
      const candidate = EDGES[(currentIdx + step) % 4];
      if (!(round.clues[candidate] || "").trim()) {
        activeClueEdge = candidate;
        renderClueEditorContent(true);
        return;
      }
    }

    // Fallback: move sequentially
    activeClueEdge = EDGES[(currentIdx + 1) % 4];
    renderClueEditorContent(true);
  } else {
    activeClueEdge = EDGES[(currentIdx + 3) % 4];
    renderClueEditorContent(true);
  }
}

export function rerollLeaderCards(onAutoReset) {
  const round = state.activeRound;
  if (!round) return;

  sounds.tap();
  haptics.tap();

  if (isClueEditorOpen()) {
    closeClueEditor();
  }

  // Avoid immediately showing the exact cards just rerolled (without marking them used!)
  const prevIds = [];
  if (Array.isArray(round.secretBoard)) {
    round.secretBoard.forEach((s) => {
      if (s && s.card && s.card.id) prevIds.push(s.card.id);
    });
  }
  if (Array.isArray(round.fakeCards)) {
    round.fakeCards.forEach((fc) => {
      if (fc && fc.id) prevIds.push(fc.id);
    });
  }

  const distractorCount =
    typeof round.distractorCount === "number"
      ? round.distractorCount
      : getEffectiveDistractorCount(state, round.gameMode);
  const { cloverSlots, fakeCards, fakeCard, didAutoResetDecks } = generateRoundCards(
    state,
    distractorCount,
    { excludeCardIds: prevIds }
  );

  round.secretBoard = cloverSlots;
  round.distractorCount = distractorCount;
  round.fakeCards = fakeCards;
  round.fakeCard = fakeCard;
  round.clues = { north: "", east: "", south: "", west: "" };
  round.wordsCommitted = false;
  leaderFocusEdge = "north";

  saveState();
  renderLeaderWritingScreen();

  if (didAutoResetDecks && typeof onAutoReset === "function") {
    onAutoReset();
  }
}

export function handleLeaderCardTap(cardId) {
  if (!cardId || state.tableLayout === "loupe") return;
  const now = Date.now();
  if (lastLeaderCardTap.cardId === cardId && now - lastLeaderCardTap.time < 320) {
    lastLeaderCardTap = { cardId: null, time: 0 };
    rotateLeaderCard(cardId);
  } else {
    lastLeaderCardTap = { cardId, time: now };
  }
}

export function rotateLeaderCard(cardId) {
  const round = state.activeRound;
  if (!round) return;

  sounds.rotate();
  haptics.rotate();
  for (let i = 0; i < 4; i++) {
    const item = round.secretBoard[i];
    if (item && item.card.id === cardId) {
      item.rotation = (item.rotation + 1) % 4;
      lastRotatedLeaderCardId = cardId;
      saveState();
      renderLeaderWritingScreen();
      return;
    }
  }
}

export function finishLeaderWriting(onComplete) {
  const round = state.activeRound;
  if (!round) return;

  if (isClueEditorOpen()) {
    closeClueEditor();
  }

  sounds.tap();
  haptics.tap();

  // Permanently record ONLY the 8 outer words actually used for clues on this clover!
  commitRoundUsedWords(state, round);

  // Prepare tray: 4 secret cards (random rotation) + 0..8 fake distractor cards
  const fakeList =
    Array.isArray(round.fakeCards) && round.fakeCards.length > 0
      ? round.fakeCards
      : round.fakeCard
        ? [round.fakeCard]
        : [];

  const allCards = [
    ...round.secretBoard.map((s) => ({
      card: s.card,
      rotation: Math.floor(Math.random() * 4)
    })),
    ...fakeList.map((fc) => ({
      card: fc,
      rotation: Math.floor(Math.random() * 4)
    }))
  ];

  round.trayCards = shuffle(allCards);
  round.teamBoard = [null, null, null, null];
  round.selectedTrayCardId = null;
  round.attempt = 1;
  round.timerExpiredModalShown = false;

  saveState();
  if (typeof onComplete === "function") {
    onComplete();
  }
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}
