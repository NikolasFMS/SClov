/**
 * Team Screens Controller
 * Handles team handoff, team guessing, sand timer integration + Timer Expired Modal,
 * all 5 table layout variants (Classic, Slide-Up Tray Drawer, Corner Side-Focus,
 * Loupe Carousel, Landscape Table), double-tap rotation, tray shuffling,
 * reload recovery, and solution evaluation.
 */
import { state, saveState, getT, isCardLoupeActive } from "../state.js";
import { renderCloverBoard } from "../components/boardRenderer.js";
import { renderCardHtml, escapeHtml, getSlotActiveEdges } from "../components/cardRenderer.js";
import { scheduleSmartTextFit } from "../utils/textFit.js";
import { shuffle } from "../gameLogic.js";
import { sounds } from "../audio.js";
import { haptics } from "../haptics.js";
import { sandTimer } from "../timer.js";

let timerUnsubscribe = null;
let lastRotatedTeamCardId = null;
let lastPlacedTeamCardId = null;
let justShuffledTray = false;
let registeredCallbacks = {};

// Double-tap state for card rotation without fighting single-tap actions
let pendingCardTap = null;
const DOUBLE_TAP_WINDOW_MS = 220;

// Variant 1 ("drawer") Slide-Up Tray Drawer state
let drawerTargetSlotIndex = null;

// Variant 3 ("sides") Team Corner Focus state
let teamFocusSlotIndex = 0;
let teamSidesOverviewMode = false;

export function setTeamScreenCallbacks(callbacks = {}) {
  registeredCallbacks = { ...registeredCallbacks, ...callbacks };
}

export function markCardJustPlaced(cardId) {
  lastPlacedTeamCardId = cardId || null;
}

export function resetTeamViewSession() {
  drawerTargetSlotIndex = null;
  teamFocusSlotIndex = 0;
  teamSidesOverviewMode = false;
  closeTrayDrawer();
  closeTimerExpiredModal();
}

function formatHearts(lives, maxLives) {
  const filled = Math.max(0, Math.min(maxLives, lives));
  return "❤️".repeat(filled) + "🖤".repeat(Math.max(0, maxLives - filled));
}

function isBlitzRound(round) {
  return Boolean(round && round.gameMode === "blitz");
}

function isTimerEnabledForRound(round) {
  if (isBlitzRound(round)) return true;
  return Boolean(state.timerSetting && state.timerSetting > 0);
}

export function cancelPendingCardTap() {
  if (pendingCardTap) {
    clearTimeout(pendingCardTap.timerId);
    pendingCardTap = null;
  }
}

// ============================================================================
// REQUIREMENT 3: SAND TIMER EXPIRED MODAL
// ============================================================================
export function isTimerExpiredModalOpen() {
  const modal = document.getElementById("modalTimerExpired");
  return Boolean(modal && modal.classList.contains("active"));
}

export function openTimerExpiredModal() {
  const t = getT();
  const round = state.activeRound;
  const modal = document.getElementById("modalTimerExpired");
  if (!modal || !round) return;

  setText("titleTimerExpiredModal", t.timerTimesUpTitle);
  setText("descTimerExpiredModal", t.timerTimesUpDesc);
  setText("txtTimerModalAdd30", t.timerAdd30s);
  setText("txtTimerModalAck", t.timerModalAck);
  setText("txtTimerModalCheck", t.timerModalCheck);

  const allFilled = round.teamBoard.every((s) => s && s.card);
  const btnCheck = document.getElementById("btnTimerModalCheck");
  const btnAck = document.getElementById("btnTimerModalAck");

  if (btnCheck) {
    btnCheck.style.display = allFilled ? "inline-flex" : "none";
  }
  if (btnAck) {
    btnAck.className = allFilled ? "btn-dock-secondary" : "btn-action-primary";
  }

  modal.classList.add("active");
}

export function closeTimerExpiredModal() {
  const modal = document.getElementById("modalTimerExpired");
  if (modal) modal.classList.remove("active");
}

export function handleTimerModalAdd30() {
  const round = state.activeRound;
  if (!round || isBlitzRound(round)) return;
  sounds.tap();
  haptics.tap();
  closeTimerExpiredModal();
  round.timerExpiredModalShown = false;
  sandTimer.addSeconds(30);
  persistTimerSnapshot();
}

export function handleTimerModalCheck() {
  sounds.tap();
  haptics.tap();
  closeTimerExpiredModal();
  checkTeamSolution(registeredCallbacks);
}

// ============================================================================
// VARIANT 1: SLIDE-UP TRAY DRAWER SHEET
// ============================================================================
export function isTrayDrawerOpen() {
  const modal = document.getElementById("modalTrayDrawer");
  return Boolean(modal && modal.classList.contains("active"));
}

export function openTrayDrawer(targetSlotIdx = null) {
  const round = state.activeRound;
  if (!round) return;
  drawerTargetSlotIndex =
    typeof targetSlotIdx === "number" && targetSlotIdx >= 0 && targetSlotIdx <= 3 ? targetSlotIdx : null;

  sounds.tap();
  haptics.tap();

  const modal = document.getElementById("modalTrayDrawer");
  if (modal) modal.classList.add("active");
  renderTrayDrawer();
}

export function closeTrayDrawer() {
  const modal = document.getElementById("modalTrayDrawer");
  if (modal) modal.classList.remove("active");
  drawerTargetSlotIndex = null;
}

export function renderTrayDrawer() {
  const t = getT();
  const round = state.activeRound;
  const modal = document.getElementById("modalTrayDrawer");
  const gridEl = document.getElementById("drawerTrayCardsContainer");
  const cluesEl = document.getElementById("txtTrayDrawerClues");
  const btnShuffle = document.getElementById("btnDrawerShuffle");
  if (!round || !gridEl) return;

  if (drawerTargetSlotIndex !== null) {
    setText("txtTrayDrawerTitle", t.drawerTitleForSlot(drawerTargetSlotIndex + 1));
    if (cluesEl) {
      const edges = getSlotActiveEdges(drawerTargetSlotIndex);
      const nsClue = (round.clues?.[edges.ns.edge] || "—").trim() || "—";
      const weClue = (round.clues?.[edges.we.edge] || "—").trim() || "—";
      cluesEl.textContent = `${edges.ns.arrow} ${nsClue}  ·  ${edges.we.arrow} ${weClue}`;
      cluesEl.style.display = "block";
    }
  } else {
    setText("txtTrayDrawerTitle", t.drawerTitleAll(round.trayCards.length));
    if (cluesEl) cluesEl.style.display = "none";
  }

  setText("txtDrawerShuffleBtn", t.btnShuffleTray);
  if (btnShuffle) {
    btnShuffle.disabled = round.trayCards.length <= 1;
  }

  const cardStyle = state.cardStyle === "digital" ? "digital" : "classic";
  const showLoupe = isCardLoupeActive(state);

  if (round.trayCards.length === 0) {
    gridEl.innerHTML = `<div class="tray-empty-msg">${escapeHtml(t.trayAllPlaced)}</div>`;
  } else {
    gridEl.innerHTML = round.trayCards
      .map((item) =>
        renderCardHtml(
          item.card,
          item.rotation,
          {
            isLocked: false,
            isSelected: round.selectedTrayCardId === item.card.id,
            canRotate: true,
            inTray: true,
            inDrawer: true,
            isDraggable: false,
            cardStyle,
            showLoupe,
            focusOuterOnly: false
          },
          state.lang
        )
      )
      .join("");
  }

  if (modal) {
    scheduleSmartTextFit(modal, state.smartTextFit !== false);
  }
}

export function handleDrawerCardClick(cardId) {
  const round = state.activeRound;
  if (!round || !cardId) return;

  if (drawerTargetSlotIndex !== null) {
    const slotIdx = drawerTargetSlotIndex;
    closeTrayDrawer();
    placeSpecificCardIntoSlot(cardId, slotIdx);
    return;
  }

  // No specific target slot: select card and close drawer so user taps target slot on big clover!
  sounds.tap();
  haptics.tap();
  round.selectedTrayCardId = cardId;
  closeTrayDrawer();
  saveState();
  renderTeamGuessingScreen();
}

// ============================================================================
// VARIANT 3: TEAM QUADRANT FOCUS STAGE ("sides" layout)
// ============================================================================
export function setTeamFocusSlot(slotIndex) {
  if (slotIndex < 0 || slotIndex > 3) return;
  sounds.tap();
  haptics.tap();
  teamFocusSlotIndex = slotIndex;
  teamSidesOverviewMode = false;
  renderTeamGuessingScreen();
}

export function stepTeamFocusSlot(delta = 1) {
  sounds.tap();
  haptics.tap();
  teamFocusSlotIndex = (teamFocusSlotIndex + (delta >= 0 ? 1 : 3)) % 4;
  renderTeamGuessingScreen();
}

export function toggleTeamSidesOverview() {
  sounds.tap();
  haptics.tap();
  teamSidesOverviewMode = !teamSidesOverviewMode;
  renderTeamGuessingScreen();
}

function getEdgeTagName(edge, t) {
  if (edge === "north") return t.leafNorthTag;
  if (edge === "east") return t.leafEastTag;
  if (edge === "south") return t.leafSouthTag;
  return t.leafWestTag;
}

function renderTeamSidesUI(trapsCount) {
  const t = getT();
  const round = state.activeRound;
  if (!round) return;

  const miniSlotsEl = document.getElementById("teamSidesMiniSlots");
  const cornerArrows = ["↖", "↗", "↙", "↘"];
  if (miniSlotsEl) {
    miniSlotsEl.innerHTML = [0, 1, 2, 3]
      .map((idx) => {
        const slot = round.teamBoard[idx];
        const locked = Boolean(slot && slot.isLocked);
        const filled = Boolean(slot && slot.card);
        const active = !teamSidesOverviewMode && teamFocusSlotIndex === idx;
        const cls = ["mini-slot-pill"];
        if (active) cls.push("active");
        if (locked) cls.push("locked");
        else if (filled) cls.push("filled");
        return `
          <button type="button" class="${cls.join(" ")}" data-focus-slot="${idx}">
            <span>${cornerArrows[idx]} ${idx + 1}</span>
            ${locked ? "✓" : filled ? "●" : ""}
          </button>
        `;
      })
      .join("");
  }

  setText("txtTeamSidesToggle", teamSidesOverviewMode ? t.sidesBtnFocus : t.sidesBtnOverview);
  if (teamSidesOverviewMode) return;

  const edges = getSlotActiveEdges(teamFocusSlotIndex);
  const nsClue = (round.clues?.[edges.ns.edge] || "—").trim() || "—";
  const weClue = (round.clues?.[edges.we.edge] || "—").trim() || "—";

  const cluesBox = document.getElementById("teamSidesCluesBox");
  if (cluesBox) {
    cluesBox.innerHTML = `
      <div class="sides-clue-card sides-clue-card--${edges.ns.edge}">
        <span class="sides-clue-dir">${edges.ns.arrow} ${escapeHtml(getEdgeTagName(edges.ns.edge, t))}</span>
        <strong class="sides-clue-val">${escapeHtml(nsClue)}</strong>
      </div>
      <div class="sides-clue-card sides-clue-card--${edges.we.edge}">
        <span class="sides-clue-dir">${edges.we.arrow} ${escapeHtml(getEdgeTagName(edges.we.edge, t))}</span>
        <strong class="sides-clue-val">${escapeHtml(weClue)}</strong>
      </div>
    `;
  }

  const cardStyle = state.cardStyle === "digital" ? "digital" : "classic";
  const showLoupe = isCardLoupeActive(state);
  const slotItem = round.teamBoard[teamFocusSlotIndex];
  const focusSlotEl = document.getElementById("teamSidesFocusSlot");
  const actionsEl = document.getElementById("teamSidesSlotActions");

  if (focusSlotEl) {
    if (slotItem && slotItem.card) {
      focusSlotEl.innerHTML = renderCardHtml(
        slotItem.card,
        slotItem.rotation,
        {
          isLocked: Boolean(slotItem.isLocked),
          canRotate: !slotItem.isLocked,
          slotIndex: teamFocusSlotIndex,
          isDraggable: false,
          justRotated: lastRotatedTeamCardId === slotItem.card.id,
          justPlaced: lastPlacedTeamCardId === slotItem.card.id,
          cardStyle,
          showLoupe,
          focusOuterOnly: true
        },
        state.lang
      );
    } else {
      focusSlotEl.innerHTML = `
        <div class="sides-empty-focus-card">
          <div class="slot-idx-circle">${teamFocusSlotIndex + 1}</div>
          <div class="sides-empty-title">${escapeHtml(t.sidesTeamSlotLabel(teamFocusSlotIndex + 1))}</div>
          <div class="sides-empty-sub">${escapeHtml(t.sidesTeamEmptyPrompt)}</div>
        </div>
      `;
    }
  }

  if (actionsEl) {
    if (slotItem && slotItem.card && !slotItem.isLocked) {
      actionsEl.innerHTML = `
        <button type="button" class="btn-tray-mini btn-sides-action" data-action="sides-rotate-focused" data-card-id="${escapeHtml(slotItem.card.id)}">
          ⟳ ${escapeHtml(t.sidesRotateCard)}
        </button>
        <button type="button" class="btn-tray-mini btn-sides-action" data-action="sides-return-focused" data-slot-index="${teamFocusSlotIndex}">
          ↓ ${escapeHtml(t.sidesTeamReturnTray)}
        </button>
      `;
    } else if (slotItem && slotItem.isLocked) {
      actionsEl.innerHTML = `<span class="sides-locked-caption">✓ ${escapeHtml(t.inspectorLockedNote)}</span>`;
    } else {
      actionsEl.innerHTML = "";
    }
  }

  // Tray strip inside side-focus stage
  setText("txtSidesTrayTitle", t.trayTitleDynamic(4 + trapsCount, trapsCount));
  setText("txtSidesShuffleBtn", t.btnShuffleTray);
  setText("txtSidesResetBtn", t.btnResetTray);
  const btnSidesShuf = document.getElementById("btnSidesShuffleTray");
  if (btnSidesShuf) btnSidesShuf.disabled = round.trayCards.length <= 1;

  const stripEl = document.getElementById("teamSidesTrayStrip");
  if (stripEl) {
    if (round.trayCards.length === 0) {
      stripEl.innerHTML = `<div class="tray-empty-msg">${escapeHtml(t.trayAllPlaced)}</div>`;
    } else {
      stripEl.innerHTML = round.trayCards
        .map((item) =>
          renderCardHtml(
            item.card,
            item.rotation,
            {
              isLocked: false,
              isSelected: false,
              canRotate: true,
              inTray: true,
              inDrawer: true,
              isDraggable: false,
              justRotated: lastRotatedTeamCardId === item.card.id,
              cardStyle: "digital",
              showLoupe,
              focusOuterOnly: false
            },
            state.lang
          )
        )
        .join("");
    }
  }

  const stageEl = document.getElementById("teamSidesStage");
  if (stageEl) {
    scheduleSmartTextFit(stageEl, state.smartTextFit !== false);
  }
}

export function handleSidesTrayCardTap(cardId) {
  const round = state.activeRound;
  if (!round || !cardId) return;
  const currentSlot = round.teamBoard[teamFocusSlotIndex];
  if (currentSlot && currentSlot.isLocked) {
    // Jump automatically to first unlocked slot if current slot is locked
    const freeIdx = round.teamBoard.findIndex((s) => !s || !s.isLocked);
    if (freeIdx === -1) return;
    teamFocusSlotIndex = freeIdx;
  }
  placeSpecificCardIntoSlot(cardId, teamFocusSlotIndex);
}

// ============================================================================
// CORE TEAM SCREENS RENDERING & TIMER LIFECYCLE
// ============================================================================
export function renderTeamHandoffScreen() {
  const t = getT();
  const round = state.activeRound;
  const noteEl = document.getElementById("txtBlitzHandoffNote");
  if (!noteEl) return;

  if (isBlitzRound(round)) {
    const rem = typeof state.blitzRemainingSeconds === "number" ? state.blitzRemainingSeconds : state.blitzDuration;
    noteEl.textContent = t.blitzHandoffNote(sandTimer.formatTime(rem));
    noteEl.style.display = "block";
  } else {
    noteEl.style.display = "none";
  }
}

export function persistTimerSnapshot() {
  const round = state.activeRound;
  if (!round || !isTimerEnabledForRound(round)) return;
  if (state.screen !== "screenTeamGuessing") return;

  if (isBlitzRound(round)) {
    if (!state.blitzTimedOut) {
      state.blitzRemainingSeconds = Math.max(0, sandTimer.remainingSeconds);
      state.blitzTotalSeconds = Math.max(state.blitzTotalSeconds || state.blitzDuration, sandTimer.totalSeconds);
    }
    round.timerPaused = !sandTimer.isRunning && !sandTimer.isExpired && sandTimer.remainingSeconds > 0;
    saveState();
    return;
  }

  round.timerRemaining = sandTimer.remainingSeconds;
  round.timerTotalSeconds = sandTimer.totalSeconds;
  round.timerPaused = !sandTimer.isRunning && !sandTimer.isExpired && sandTimer.remainingSeconds > 0;
  saveState();
}

export function startTeamGuessingPhase() {
  const round = state.activeRound;
  if (!round) {
    sandTimer.stop();
    return;
  }

  if (isBlitzRound(round)) {
    const remaining =
      typeof state.blitzRemainingSeconds === "number" ? Math.max(0, state.blitzRemainingSeconds) : state.blitzDuration;
    const total =
      typeof state.blitzTotalSeconds === "number" && state.blitzTotalSeconds > 0
        ? Math.max(state.blitzTotalSeconds, remaining)
        : Math.max(state.blitzDuration, remaining);

    state.blitzRemainingSeconds = remaining;
    state.blitzTotalSeconds = total;

    sandTimer.init(total);
    sandTimer.remainingSeconds = remaining;

    if (round.pendingModal || state.blitzTimedOut) {
      sandTimer.isExpired = remaining === 0;
      sandTimer.isRunning = false;
      sandTimer.notify();
      return;
    }

    if (remaining <= 0) {
      sandTimer.isExpired = true;
      sandTimer.isRunning = false;
      sandTimer.notify();
      handleBlitzTimeExpired();
      return;
    }

    if (round.timerPaused) {
      sandTimer.isExpired = false;
      sandTimer.isRunning = false;
      sandTimer.notify();
    } else {
      sandTimer.resume();
    }
    return;
  }

  if (state.timerSetting && state.timerSetting > 0) {
    if (round.pendingModal) {
      const savedTotal =
        typeof round.timerTotalSeconds === "number" && round.timerTotalSeconds > 0
          ? round.timerTotalSeconds
          : state.timerSetting;
      sandTimer.init(savedTotal);
      if (typeof round.timerRemaining === "number") {
        sandTimer.remainingSeconds = Math.max(0, round.timerRemaining);
        sandTimer.isExpired = round.timerRemaining === 0;
      }
      sandTimer.notify();
      return;
    }

    if (typeof round.timerRemaining === "number" && round.timerRemaining >= 0) {
      const savedTotal =
        typeof round.timerTotalSeconds === "number" && round.timerTotalSeconds > 0
          ? Math.max(round.timerTotalSeconds, round.timerRemaining)
          : Math.max(state.timerSetting, round.timerRemaining);

      sandTimer.init(savedTotal);
      sandTimer.remainingSeconds = round.timerRemaining;

      if (round.timerRemaining === 0) {
        sandTimer.isExpired = true;
        sandTimer.isRunning = false;
        sandTimer.notify();
      } else if (round.timerPaused) {
        sandTimer.isExpired = false;
        sandTimer.isRunning = false;
        sandTimer.notify();
      } else {
        sandTimer.resume();
      }
    } else {
      round.timerExpiredModalShown = false;
      sandTimer.start(state.timerSetting);
      round.timerTotalSeconds = state.timerSetting;
      round.timerRemaining = state.timerSetting;
      round.timerPaused = false;
    }
  } else {
    sandTimer.stop();
  }
}

export function stopTeamGuessingPhase() {
  cancelPendingCardTap();
  closeTimerExpiredModal();
  closeTrayDrawer();
  if (state.screen === "screenTeamGuessing" && state.activeRound && isTimerEnabledForRound(state.activeRound)) {
    persistTimerSnapshot();
  }
  sandTimer.stop();
  if (timerUnsubscribe) {
    timerUnsubscribe();
    timerUnsubscribe = null;
  }
}

export function renderTeamGuessingScreen() {
  const t = getT();
  const round = state.activeRound;
  if (!round) return;

  const trapsCount = Array.isArray(round.fakeCards)
    ? round.fakeCards.length
    : typeof round.distractorCount === "number"
      ? round.distractorCount
      : round.gameMode === "hard"
        ? 2
        : 1;

  setText("txtGuessingLeaderName", round.leaderName);
  setText("txtGuessingScore", t.scoreShort(state.totalScore));
  setText("badgeAttemptNum", round.attempt === 1 ? t.attempt1of2 : t.attempt2of2);
  setText("txtTrayTitle", t.trayTitleDynamic(4 + trapsCount, trapsCount));
  setText("txtLandscapeHint", t.landscapeHint);

  const hudEl = document.getElementById("badgeModeHud");
  if (hudEl) {
    hudEl.className = "mode-hud-text";
    if (round.gameMode === "marathon") {
      hudEl.textContent = formatHearts(state.marathonLives, state.marathonMaxLives);
      hudEl.classList.add("mode-hud-text--marathon");
      hudEl.style.display = "inline-flex";
    } else if (round.gameMode === "hard") {
      hudEl.textContent = t.hardHudBadge(trapsCount);
      hudEl.classList.add("mode-hud-text--hard");
      hudEl.style.display = "inline-flex";
    } else if (round.gameMode === "blitz") {
      hudEl.textContent = `⚡ ${t.gameModeBlitzTitle}`;
      hudEl.classList.add("mode-hud-text--blitz");
      hudEl.style.display = "inline-flex";
    } else {
      hudEl.style.display = "none";
    }
  }

  setupTimerUI();

  const layout = state.tableLayout || "classic";
  const isDrawerMode = layout === "drawer";
  const isSidesMode = layout === "sides";
  const showSidesFocus = isSidesMode && !teamSidesOverviewMode;

  const boardEl = document.getElementById("boardContainerTeam");
  const sidesModeBar = document.getElementById("teamSidesModeBar");
  const sidesStage = document.getElementById("teamSidesStage");
  const inlineTrayBox = document.getElementById("teamInlineTrayBox");
  const drawerTriggerBar = document.getElementById("trayDrawerTriggerBar");

  if (sidesModeBar) sidesModeBar.style.display = isSidesMode ? "flex" : "none";
  if (sidesStage) sidesStage.style.display = showSidesFocus ? "flex" : "none";
  if (boardEl) boardEl.style.display = showSidesFocus ? "none" : "flex";
  if (inlineTrayBox) inlineTrayBox.style.display = isDrawerMode || showSidesFocus ? "none" : "flex";
  if (drawerTriggerBar) drawerTriggerBar.style.display = isDrawerMode ? "flex" : "none";

  const rotatedId = lastRotatedTeamCardId;
  const placedId = lastPlacedTeamCardId;

  if (isSidesMode) {
    renderTeamSidesUI(trapsCount);
  }

  if (!showSidesFocus) {
    renderCloverBoard(
      boardEl,
      {
        slots: round.teamBoard,
        clues: round.clues,
        showWordPreviews: false,
        canInteract: true,
        isLeaderMode: false,
        justRotatedCardId: rotatedId,
        justPlacedCardId: placedId
      },
      state
    );
  }

  if (isDrawerMode) {
    // Update Slide-Up Tray Drawer trigger bar
    setText(
      "txtDrawerBarTitle",
      round.selectedTrayCardId ? t.drawerSelectedHint : t.drawerTitleAll(round.trayCards.length)
    );
    setText("txtDrawerBarCta", `${t.btnOpenTrayDrawer} ▲`);
    setText("txtDrawerBarReset", t.btnResetTray);
    const btnOpenDrawer = document.getElementById("btnOpenTrayDrawer");
    if (btnOpenDrawer) {
      btnOpenDrawer.classList.toggle("has-selection", Boolean(round.selectedTrayCardId));
    }
    if (isTrayDrawerOpen()) {
      renderTrayDrawer();
    }
  } else if (!showSidesFocus) {
    // Render inline card tray (Classic / Loupe Carousel / Landscape)
    const trayEl = document.getElementById("trayCardsContainer");
    const cardStyle = state.cardStyle === "digital" ? "digital" : "classic";
    const showLoupe = isCardLoupeActive(state);

    if (trayEl) {
      if (round.trayCards.length === 0) {
        trayEl.innerHTML = `<div class="tray-empty-msg">${escapeHtml(t.trayAllPlaced)}</div>`;
      } else {
        trayEl.innerHTML = round.trayCards
          .map((item) =>
            renderCardHtml(
              item.card,
              item.rotation,
              {
                isLocked: false,
                isSelected: round.selectedTrayCardId === item.card.id,
                canRotate: state.tableLayout !== "loupe",
                inTray: true,
                isDraggable: true,
                justRotated: rotatedId === item.card.id,
                cardStyle,
                showLoupe,
                focusOuterOnly: false
              },
              state.lang
            )
          )
          .join("");
      }

      if (justShuffledTray) {
        justShuffledTray = false;
        trayEl.classList.remove("just-shuffled");
        void trayEl.offsetWidth;
        trayEl.classList.add("just-shuffled");
      }

      scheduleSmartTextFit(trayEl, state.smartTextFit !== false);
    }
  }

  lastRotatedTeamCardId = null;
  lastPlacedTeamCardId = null;

  // Shuffle button state
  const btnShuffle = document.getElementById("btnShuffleTray");
  if (btnShuffle) {
    btnShuffle.disabled = round.trayCards.length <= 1;
  }

  // Check solution button state
  const filledSlots = round.teamBoard.filter((s) => s && s.card).length;
  const btnCheck = document.getElementById("btnCheckSolution");
  const txtCheck = document.getElementById("txtCheckSolutionBtn");

  if (filledSlots === 4) {
    if (btnCheck) btnCheck.disabled = false;
    if (txtCheck) txtCheck.textContent = t.btnCheckSolution;
  } else {
    if (btnCheck) btnCheck.disabled = true;
    if (txtCheck) txtCheck.textContent = t.btnFillAllSlots;
  }
}

function setupTimerUI() {
  const timerWidget = document.getElementById("timerWidget");
  if (!timerWidget) return;

  const round = state.activeRound;
  if (!isTimerEnabledForRound(round)) {
    timerWidget.style.display = "none";
    return;
  }

  const blitz = isBlitzRound(round);
  timerWidget.style.display = "flex";
  timerWidget.classList.toggle("timer-widget--blitz", blitz);

  const btnAdd30 = document.getElementById("btnTimerAdd30");
  if (btnAdd30) {
    btnAdd30.style.display = blitz ? "none" : "inline-flex";
  }

  const hourglassEl = document.getElementById("timerHourglass");
  if (hourglassEl) {
    hourglassEl.textContent = blitz ? "⚡" : "⏳";
  }

  if (!timerUnsubscribe) {
    timerUnsubscribe = sandTimer.subscribe((data) => {
      updateTimerDisplay(data);
    });
  } else {
    sandTimer.notify();
  }
}

function handleBlitzTimeExpired() {
  const round = state.activeRound;
  if (!round || !isBlitzRound(round) || round.pendingModal || state.blitzTimedOut) return;

  cancelPendingCardTap();
  closeTrayDrawer();
  sandTimer.stop();

  let correctCount = 0;
  for (let i = 0; i < 4; i++) {
    const teamSlot = round.teamBoard[i];
    const secretSlot = round.secretBoard[i];
    if (teamSlot && teamSlot.card && secretSlot && secretSlot.card) {
      if (teamSlot.card.id === secretSlot.card.id && teamSlot.rotation === secretSlot.rotation) {
        correctCount++;
      }
    }
  }

  const finalPoints = correctCount;
  round.lastRoundPoints = finalPoints;
  round.wasFirstAttemptSuccess = false;
  state.totalScore += finalPoints;
  state.blitzTimedOut = true;
  state.blitzRemainingSeconds = 0;
  round.pendingModal = { type: "blitz_timeout", correctCount, finalPoints };

  sounds.miss();
  haptics.miss();
  saveState();
  openPersistedAttemptModal(round.pendingModal, registeredCallbacks);
}

function updateTimerDisplay(data) {
  const t = getT();
  const round = state.activeRound;
  const blitz = isBlitzRound(round);
  const timerWidget = document.getElementById("timerWidget");
  const digitsEl = document.getElementById("timerDigits");
  const hourglassEl = document.getElementById("timerHourglass");
  const fillEl = document.getElementById("timerBarFill");
  const btnToggle = document.getElementById("btnTimerToggle");

  if (!timerWidget || !digitsEl) return;

  digitsEl.textContent = data.formattedTime;

  if (fillEl) {
    fillEl.style.width = `${Math.max(0, Math.min(100, data.percentage))}%`;
    fillEl.classList.toggle("warning", data.percentage <= 40 && data.percentage > 15);
    fillEl.classList.toggle("critical", data.percentage <= 15);
  }

  timerWidget.classList.toggle("warning", data.percentage <= 40 && data.percentage > 15);
  timerWidget.classList.toggle("critical", (data.percentage <= 15 && data.remainingSeconds > 0) || data.isExpired);

  if (hourglassEl) {
    hourglassEl.classList.toggle("running", data.isRunning && !blitz);
  }

  if (btnToggle) {
    btnToggle.textContent = data.isRunning ? "⏸" : "▶";
    btnToggle.title = data.isRunning ? t.timerPaused : t.timerRunning;
  }

  if (round && state.screen === "screenTeamGuessing") {
    if (blitz) {
      if (!state.blitzTimedOut) {
        state.blitzRemainingSeconds = Math.max(0, data.remainingSeconds);
        state.blitzTotalSeconds = Math.max(state.blitzTotalSeconds || state.blitzDuration, data.totalSeconds);
      }
      round.timerPaused = !data.isRunning && !data.isExpired && data.remainingSeconds > 0;
      if (data.remainingSeconds % 3 === 0 || !data.isRunning || data.isExpired) {
        saveState();
      }
      if (data.isExpired && !round.pendingModal && !state.blitzTimedOut) {
        handleBlitzTimeExpired();
      }
    } else {
      round.timerRemaining = data.remainingSeconds;
      round.timerTotalSeconds = data.totalSeconds;
      round.timerPaused = !data.isRunning && !data.isExpired && data.remainingSeconds > 0;
      if (data.remainingSeconds % 3 === 0 || !data.isRunning || data.isExpired) {
        saveState();
      }
      // Open Timer Expired Modal ONCE when the sand timer reaches 00:00
      if (data.isExpired && !round.pendingModal && !round.timerExpiredModalShown) {
        round.timerExpiredModalShown = true;
        saveState();
        openTimerExpiredModal();
      }
    }
  }
}

function executeSingleCardTap({ cardId, inTray, slotIndex }) {
  const round = state.activeRound;
  if (!round) return;

  if (!inTray && slotIndex !== null && !Number.isNaN(slotIndex)) {
    const item = round.teamBoard[slotIndex];
    if (item && item.card.id === cardId && !item.isLocked) {
      sounds.place();
      haptics.place();
      if (round.selectedTrayCardId) {
        const trayIdx = round.trayCards.findIndex((tc) => tc.card.id === round.selectedTrayCardId);
        if (trayIdx !== -1) {
          const [selectedTrayCard] = round.trayCards.splice(trayIdx, 1);
          round.trayCards.push({ card: item.card, rotation: item.rotation });
          round.teamBoard[slotIndex] = {
            card: selectedTrayCard.card,
            rotation: selectedTrayCard.rotation,
            isLocked: false
          };
          lastPlacedTeamCardId = selectedTrayCard.card.id;
          round.selectedTrayCardId = null;
          saveState();
          renderTeamGuessingScreen();
          return;
        }
      }
      round.trayCards.push({ card: item.card, rotation: item.rotation });
      round.teamBoard[slotIndex] = null;
      round.selectedTrayCardId = null;
      saveState();
      renderTeamGuessingScreen();
    }
    return;
  }

  if (inTray) {
    const existsInTray = round.trayCards.some((tc) => tc.card.id === cardId);
    if (!existsInTray) return;

    sounds.tap();
    haptics.tap();

    if (round.selectedTrayCardId === cardId) {
      round.selectedTrayCardId = null;
    } else {
      round.selectedTrayCardId = cardId;
    }
    saveState();
    renderTeamGuessingScreen();
  }
}

export function handleTeamCardPointerTap(cardEl, cardId) {
  const round = state.activeRound;
  if (!round || !cardEl || !cardId) return;

  const inTray = cardEl.getAttribute("data-in-tray") === "true";
  const slotIdxStr = cardEl.getAttribute("data-slot-index");
  const slotIndex = slotIdxStr !== null ? parseInt(slotIdxStr, 10) : null;

  // In Loupe layout, rotation happens exclusively inside the Card Inspector sheet
  if (state.tableLayout === "loupe") {
    cancelPendingCardTap();
    executeSingleCardTap({ cardId, inTray, slotIndex });
    return;
  }

  if (pendingCardTap && pendingCardTap.cardId === cardId) {
    cancelPendingCardTap();
    rotateCard(cardId);
    return;
  }

  if (pendingCardTap) {
    const prevAction = pendingCardTap.payload;
    cancelPendingCardTap();
    executeSingleCardTap(prevAction);
  }

  const payload = { cardId, inTray, slotIndex };
  const timerId = setTimeout(() => {
    pendingCardTap = null;
    executeSingleCardTap(payload);
  }, DOUBLE_TAP_WINDOW_MS);

  pendingCardTap = { cardId, timerId, payload };
}

export function handleSlotOrCardTap(target) {
  const round = state.activeRound;
  if (!round || !target) return;

  // Ignore clicks inside side-focus stage (handled by dedicated side-focus listeners)
  if (target.closest("#teamSidesStage")) return;

  // 1. Rotation button click (instant, 0ms delay)
  const rotateBtn = target.closest('[data-action="rotate"]');
  if (rotateBtn) {
    cancelPendingCardTap();
    const cardId = rotateBtn.getAttribute("data-card-id");
    if (cardId) rotateCard(cardId);
    return;
  }

  // 2. Empty slot click on board
  const emptySlotEl = target.closest('[data-action="empty-slot"]');
  if (emptySlotEl) {
    if (pendingCardTap) {
      const prevAction = pendingCardTap.payload;
      cancelPendingCardTap();
      executeSingleCardTap(prevAction);
    }
    const slotIdx = parseInt(emptySlotEl.getAttribute("data-slot-index"), 10);
    if (Number.isNaN(slotIdx)) return;

    if (round.selectedTrayCardId) {
      placeCardIntoSlot(slotIdx);
    } else if (state.tableLayout === "drawer") {
      // Variant 1: tapping an empty slot opens the slide-up drawer targeted to this exact slot!
      openTrayDrawer(slotIdx);
    }
  }
}

export function rotateCard(cardId) {
  const round = state.activeRound;
  if (!round) return;

  sounds.rotate();
  haptics.rotate();

  let found = false;
  for (let i = 0; i < 4; i++) {
    const item = round.teamBoard[i];
    if (item && item.card.id === cardId && !item.isLocked) {
      item.rotation = (item.rotation + 1) % 4;
      found = true;
      break;
    }
  }

  if (!found) {
    const trayItem = round.trayCards.find((tc) => tc.card.id === cardId);
    if (trayItem) {
      trayItem.rotation = (trayItem.rotation + 1) % 4;
    }
  }

  lastRotatedTeamCardId = cardId;
  saveState();
  renderTeamGuessingScreen();
}

export function shuffleTrayCards() {
  const round = state.activeRound;
  if (!round || round.trayCards.length <= 1) return;

  cancelPendingCardTap();
  sounds.tap();
  haptics.tap();

  const prevOrder = round.trayCards.map((tc) => tc.card.id).join(",");
  let nextCards = shuffle(round.trayCards);
  if (nextCards.map((tc) => tc.card.id).join(",") === prevOrder && nextCards.length >= 2) {
    nextCards = [...nextCards.slice(1), nextCards[0]];
  }

  round.trayCards = nextCards;
  justShuffledTray = true;
  saveState();
  renderTeamGuessingScreen();
}

export function placeCardIntoSlot(slotIndex) {
  const round = state.activeRound;
  if (!round || !round.selectedTrayCardId) return;
  placeSpecificCardIntoSlot(round.selectedTrayCardId, slotIndex);
}

/**
 * Places a specific tray card into a target slot (swapping out any unlocked card already there).
 * Used by Drawer, Card Inspector quick-place, and Side-Focus tray strip.
 */
export function placeSpecificCardIntoSlot(cardId, slotIndex) {
  const round = state.activeRound;
  if (!round || !cardId || slotIndex < 0 || slotIndex > 3) return;

  const existing = round.teamBoard[slotIndex];
  if (existing && existing.isLocked) return;

  const trayIndex = round.trayCards.findIndex((tc) => tc.card.id === cardId);
  if (trayIndex === -1) return;

  sounds.place();
  haptics.place();

  const [removed] = round.trayCards.splice(trayIndex, 1);
  if (existing && existing.card) {
    round.trayCards.push({ card: existing.card, rotation: existing.rotation });
  }

  round.teamBoard[slotIndex] = {
    card: removed.card,
    rotation: removed.rotation,
    isLocked: false
  };
  lastPlacedTeamCardId = removed.card.id;
  round.selectedTrayCardId = null;

  saveState();
  renderTeamGuessingScreen();
}

export function returnSlotCardToTray(slotIndex) {
  const round = state.activeRound;
  if (!round || slotIndex < 0 || slotIndex > 3) return;
  const item = round.teamBoard[slotIndex];
  if (!item || item.isLocked) return;

  sounds.place();
  haptics.place();
  round.trayCards.push({ card: item.card, rotation: item.rotation });
  round.teamBoard[slotIndex] = null;
  round.selectedTrayCardId = null;
  saveState();
  renderTeamGuessingScreen();
}

export function resetBoardToTray() {
  const round = state.activeRound;
  if (!round) return;

  cancelPendingCardTap();
  sounds.tap();
  haptics.tap();
  for (let i = 0; i < 4; i++) {
    const item = round.teamBoard[i];
    if (item && !item.isLocked) {
      round.trayCards.push({ card: item.card, rotation: item.rotation });
      round.teamBoard[i] = null;
    }
  }
  round.selectedTrayCardId = null;

  saveState();
  renderTeamGuessingScreen();
}

function openPersistedAttemptModal(modalState, callbacks = {}) {
  const merged = { ...registeredCallbacks, ...callbacks };
  const { showAttemptModal, onFinished, onBlitzGameOver } = merged;
  const round = state.activeRound;
  const t = getT();
  if (!round || !modalState || typeof showAttemptModal !== "function") return;

  if (modalState.type === "attempt1_success") {
    showAttemptModal({
      icon: "🌟",
      title: t.attemptModalTitleSuccess,
      desc: t.attemptModalDescSuccess,
      onContinue: () => {
        round.pendingModal = null;
        saveState();
        if (typeof onFinished === "function") onFinished();
      }
    });
  } else if (modalState.type === "attempt1_success_hard") {
    const pts = modalState.finalPoints || 7;
    const bonus = modalState.hardBonus || Math.max(1, pts - 6);
    const traps = modalState.distractorCount || bonus + 1;
    showAttemptModal({
      icon: "🔥",
      title: t.attemptModalTitleSuccessHard(pts),
      desc: t.attemptModalDescSuccessHard(bonus, traps),
      onContinue: () => {
        round.pendingModal = null;
        saveState();
        if (typeof onFinished === "function") onFinished();
      }
    });
  } else if (modalState.type === "attempt1_success_blitz") {
    showAttemptModal({
      icon: "⚡",
      title: t.attemptModalTitleSuccessBlitz,
      desc: t.attemptModalDescSuccessBlitz,
      onContinue: () => {
        round.pendingModal = null;
        saveState();
        if (typeof onFinished === "function") onFinished();
      }
    });
  } else if (modalState.type === "attempt1_miss") {
    showAttemptModal({
      icon: "⚠️",
      title: t.attemptModalTitleMiss(modalState.correctCount),
      desc: t.attemptModalDescMiss,
      onContinue: () => {
        round.pendingModal = null;
        round.timerPaused = false;
        round.timerExpiredModalShown = false;
        if (isBlitzRound(round)) {
          saveState();
          const rem = typeof state.blitzRemainingSeconds === "number" ? state.blitzRemainingSeconds : 0;
          if (rem > 0) {
            const total = Math.max(state.blitzTotalSeconds || state.blitzDuration, rem);
            sandTimer.init(total);
            sandTimer.remainingSeconds = rem;
            sandTimer.resume();
          } else {
            handleBlitzTimeExpired();
            return;
          }
        } else {
          round.timerRemaining = null;
          round.timerTotalSeconds = null;
          saveState();
          if (state.timerSetting > 0) {
            sandTimer.start(state.timerSetting);
          }
        }
        renderTeamGuessingScreen();
      }
    });
  } else if (modalState.type === "attempt2_final") {
    const pts = modalState.finalPoints;
    const lostLife = Boolean(modalState.lostLife);
    const livesLeft = typeof modalState.livesLeft === "number" ? modalState.livesLeft : state.marathonLives;
    showAttemptModal({
      icon: lostLife ? (livesLeft > 0 ? "💔" : "💀") : pts >= 3 ? "🎉" : "📋",
      title: t.attemptModalTitleFinal(pts),
      desc: lostLife ? t.attemptModalDescMarathonLoss(livesLeft) : t.attemptModalDescFinal,
      onContinue: () => {
        round.pendingModal = null;
        saveState();
        if (typeof onFinished === "function") onFinished();
      }
    });
  } else if (modalState.type === "blitz_timeout") {
    const pts = modalState.finalPoints || 0;
    showAttemptModal({
      icon: "⏰",
      title: t.blitzTimeUpModalTitle,
      desc: t.blitzTimeUpModalDesc(pts),
      onContinue: () => {
        round.pendingModal = null;
        saveState();
        if (typeof onBlitzGameOver === "function") {
          onBlitzGameOver();
        } else if (typeof onFinished === "function") {
          onFinished();
        }
      }
    });
  }
}

export function restorePendingAttemptModal(callbacks = {}) {
  setTeamScreenCallbacks(callbacks);
  const round = state.activeRound;
  if (state.screen === "screenTeamGuessing" && round && round.pendingModal) {
    openPersistedAttemptModal(round.pendingModal, callbacks);
  }
}

export function checkTeamSolution(callbacks = {}) {
  setTeamScreenCallbacks(callbacks);
  const round = state.activeRound;
  if (!round) return;

  closeTimerExpiredModal();
  closeTrayDrawer();

  if (round.pendingModal) {
    openPersistedAttemptModal(round.pendingModal, callbacks);
    return;
  }

  cancelPendingCardTap();

  if (round.teamBoard.some((s) => !s || !s.card)) return;

  if (isBlitzRound(round) && !state.blitzTimedOut) {
    state.blitzRemainingSeconds = Math.max(0, sandTimer.remainingSeconds);
  }

  let correctCount = 0;
  const matches = [false, false, false, false];

  for (let i = 0; i < 4; i++) {
    const teamSlot = round.teamBoard[i];
    const secretSlot = round.secretBoard[i];

    if (teamSlot.card.id === secretSlot.card.id && teamSlot.rotation === secretSlot.rotation) {
      correctCount++;
      matches[i] = true;
    }
  }

  sandTimer.stop();

  if (round.attempt === 1) {
    if (correctCount === 4) {
      sounds.success();
      haptics.success();
      round.wasFirstAttemptSuccess = true;

      if (round.gameMode === "hard") {
        const traps = Array.isArray(round.fakeCards)
          ? round.fakeCards.length
          : typeof round.distractorCount === "number"
            ? round.distractorCount
            : 2;
        const hardBonus = Math.max(1, traps - 1);
        const hardPoints = 6 + hardBonus;
        round.hardBonus = hardBonus;
        round.lastRoundPoints = hardPoints;
        state.totalScore += hardPoints;
        round.pendingModal = {
          type: "attempt1_success_hard",
          correctCount: 4,
          finalPoints: hardPoints,
          hardBonus,
          distractorCount: traps
        };
      } else if (round.gameMode === "blitz") {
        round.lastRoundPoints = 6;
        state.totalScore += 6;
        const baseRem = typeof state.blitzRemainingSeconds === "number" ? state.blitzRemainingSeconds : 0;
        state.blitzRemainingSeconds = baseRem + 30;
        state.blitzTotalSeconds = Math.max(state.blitzTotalSeconds || state.blitzDuration, state.blitzRemainingSeconds);
        round.blitzBonusAdded = 30;
        round.pendingModal = { type: "attempt1_success_blitz", correctCount: 4, finalPoints: 6 };
      } else {
        round.lastRoundPoints = 6;
        state.totalScore += 6;
        round.pendingModal = { type: "attempt1_success", correctCount: 4, finalPoints: 6 };
      }

      saveState();
      const mergedCelebrate = { ...registeredCallbacks, ...callbacks };
      if (typeof mergedCelebrate.onCelebrate === "function") {
        mergedCelebrate.onCelebrate();
      }
      openPersistedAttemptModal(round.pendingModal, callbacks);
    } else {
      sounds.miss();
      haptics.miss();
      for (let i = 0; i < 4; i++) {
        if (matches[i]) {
          round.teamBoard[i].isLocked = true;
        } else {
          round.trayCards.push({
            card: round.teamBoard[i].card,
            rotation: round.teamBoard[i].rotation
          });
          round.teamBoard[i] = null;
        }
      }
      round.attempt = 2;
      round.selectedTrayCardId = null;
      round.timerExpiredModalShown = false;
      if (!isBlitzRound(round)) {
        round.timerRemaining = null;
        round.timerTotalSeconds = null;
      }
      round.timerPaused = false;
      round.pendingModal = { type: "attempt1_miss", correctCount };
      saveState();
      openPersistedAttemptModal(round.pendingModal, callbacks);
    }
  } else {
    const finalPoints = correctCount;
    round.lastRoundPoints = finalPoints;
    round.wasFirstAttemptSuccess = false;
    state.totalScore += finalPoints;

    let lostLife = false;
    if (round.gameMode === "marathon" && finalPoints < 3) {
      state.marathonLives = Math.max(0, state.marathonLives - 1);
      round.lostLife = true;
      lostLife = true;
    } else {
      round.lostLife = false;
    }

    if (finalPoints >= 3) {
      sounds.success();
      haptics.success();
    } else {
      sounds.miss();
      haptics.miss();
    }

    round.pendingModal = {
      type: "attempt2_final",
      correctCount,
      finalPoints,
      lostLife,
      livesLeft: state.marathonLives
    };
    saveState();
    openPersistedAttemptModal(round.pendingModal, callbacks);
  }
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}
