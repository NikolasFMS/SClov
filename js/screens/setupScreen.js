/**
 * Setup Screens Controller (Minimal Home Screen + 3 Sequential Wizard Steps)
 * Keeps every setup step cleanly fitted on a single mobile viewport, with
 * per-deck used-word progress bars and convenient one-tap per-deck resets.
 */
import { AVAILABLE_DECKS, getSelectedDecks } from "../decks.js";
import {
  getDeckUsageStats,
  getSelectedDecksUsageSummary,
  getEffectiveDistractorCount,
  MAX_DISTRACTOR_CARDS
} from "../gameLogic.js";
import { state, saveState, getT } from "../state.js";
import { escapeHtml } from "../components/cardRenderer.js";

let deckSearchQuery = "";
let editingPlayerIndex = null;

export function setDeckSearchQuery(query) {
  deckSearchQuery = String(query || "").trim().toLowerCase();
}

export function getEditingPlayerIndex() {
  return editingPlayerIndex;
}

export function startEditingPlayer(idx) {
  if (typeof idx !== "number" || idx < 0 || idx >= state.players.length) return;
  editingPlayerIndex = idx;
  renderSetupScreen();
  const input = document.querySelector(`.player-name-input[data-idx="${idx}"]`);
  if (input) {
    input.focus();
    try {
      input.select();
    } catch (_) {}
  }
}

export function commitEditingPlayer(idx, rawValue) {
  if (editingPlayerIndex !== idx) return false;
  const trimmed = String(rawValue || "").trim().slice(0, 20);
  editingPlayerIndex = null;
  if (trimmed && typeof idx === "number" && idx >= 0 && idx < state.players.length) {
    if (state.players[idx] !== trimmed) {
      state.players[idx] = trimmed;
      saveState();
    }
  }
  renderSetupScreen();
  return true;
}

export function cancelEditingPlayer() {
  if (editingPlayerIndex === null) return;
  editingPlayerIndex = null;
  renderSetupScreen();
}

function getModeTitle(mode, t) {
  if (mode === "hard") return t.gameModeHardTitle;
  if (mode === "blitz") return t.gameModeBlitzTitle;
  if (mode === "marathon") return t.gameModeMarathonTitle;
  return t.gameModeClassicTitle;
}

export function hasSavedMatch() {
  return Boolean(state.activeRound);
}

export function renderHomeHub() {
  const t = getT();
  const continueRow = document.getElementById("continueMatchRow");
  if (!continueRow) return;

  if (!hasSavedMatch()) {
    continueRow.style.display = "none";
    return;
  }

  const round = state.activeRound;
  const modeTitle = getModeTitle(round.gameMode || state.gameMode, t);
  const isMarathon = (round.gameMode || state.gameMode) === "marathon";
  const roundLabel = isMarathon
    ? t.summaryMarathonTitle(round.roundNum || 1)
    : t.roundXofY(round.roundNum || 1, round.totalRounds || Math.max(2, state.players.length));

  setText("txtContinueGameMeta", t.continueMatchMeta(modeTitle, roundLabel, state.totalScore || 0));
  continueRow.style.display = "flex";
}

export function renderSetupScreen() {
  const t = getT();
  const selectedDecks = getSelectedDecks(state);
  const hasAnyPredefined = selectedDecks.some((d) => d.hasPredefinedCards);

  if (!hasAnyPredefined && state.deckMode !== "random") {
    state.deckMode = "random";
    saveState();
  }

  const effectiveMode = !hasAnyPredefined ? "random" : state.deckMode;

  // Always keep minimal Home Screen Continue/Delete row synchronized
  renderHomeHub();

  // 1. Render Decks List (Step 3) with search filter, accurate word/card progress, and per-deck reset
  const decksContainer = document.getElementById("decksListContainer");
  if (decksContainer) {
    const filteredDecks = deckSearchQuery
      ? AVAILABLE_DECKS.filter((deck) => {
          const nameRu = typeof deck.name === "object" ? deck.name.ru || "" : String(deck.name || "");
          const nameEn = typeof deck.name === "object" ? deck.name.en || "" : String(deck.name || "");
          return (
            nameRu.toLowerCase().includes(deckSearchQuery) ||
            nameEn.toLowerCase().includes(deckSearchQuery) ||
            String(deck.id).toLowerCase().includes(deckSearchQuery)
          );
        })
      : AVAILABLE_DECKS;

    if (filteredDecks.length === 0) {
      decksContainer.innerHTML = `<div class="tray-empty-msg">${escapeHtml(t.deckSearchEmpty)}</div>`;
    } else {
      decksContainer.innerHTML = filteredDecks
        .map((deck) => {
          const isSelected = state.selectedDeckIds.includes(deck.id);
          const deckName =
            typeof deck.name === "object"
              ? deck.name[state.lang] || deck.name.ru || deck.id
              : deck.name;
          const stats = getDeckUsageStats(deck, state, effectiveMode);

          let label;
          if (deck.hasPredefinedCards && effectiveMode === "predefined") {
            label = stats.anyUsed
              ? t.deckWordsCardsProgress(stats.remainingWords, stats.totalWords, stats.remaining, stats.total)
              : t.deckWordsCardsFull(stats.total, stats.totalWords);
          } else {
            label = stats.anyUsed
              ? t.badgeWordsProgress(stats.remainingWords, stats.totalWords)
              : t.badgeWordsWord(stats.totalWords);
          }

          const usedPct =
            stats.totalWords > 0
              ? Math.min(100, Math.max(0, Math.round((stats.usedWords / stats.totalWords) * 100)))
              : 0;

          return `
            <div class="deck-choice-card ${isSelected ? "active" : ""}" data-deck-id="${escapeHtml(deck.id)}">
              <button type="button" class="deck-select-btn" data-action="toggle-deck" data-deck-id="${escapeHtml(deck.id)}">
                <div class="deck-choice-header">
                  <div class="deck-choice-title">
                    <span class="deck-checkbox">${isSelected ? "✓" : ""}</span>
                    <div class="deck-name-col">
                      <span class="deck-name-text">${escapeHtml(deckName)}</span>
                      <span class="deck-meta-count">${escapeHtml(label)}</span>
                    </div>
                  </div>
                </div>
                ${
                  stats.usedWords > 0
                    ? `<div class="deck-progress-track" aria-hidden="true"><div class="deck-progress-fill" style="width: ${usedPct}%;"></div></div>`
                    : ""
                }
              </button>
              ${
                stats.anyUsed
                  ? `<button
                      type="button"
                      class="btn-deck-single-reset"
                      data-action="reset-single-deck"
                      data-deck-id="${escapeHtml(deck.id)}"
                      title="${escapeHtml(t.deckResetSingleTooltip)}"
                      aria-label="${escapeHtml(t.deckResetSingleTooltip)}"
                    >↺</button>`
                  : ""
              }
            </div>
          `;
        })
        .join("");
    }
  }

  setText("badgeTotalDecks", t.totalDecksCount(selectedDecks.length, AVAILABLE_DECKS.length));

  const usageSummary = getSelectedDecksUsageSummary(state);
  setText("txtDeckRemainingInfo", t.deckRemainingWords(usageSummary.remainingWords, usageSummary.totalWords));

  const btnResetDeck = document.getElementById("btnResetDeckHistory");
  if (btnResetDeck) {
    btnResetDeck.disabled = !usageSummary.anyUsed;
    btnResetDeck.classList.toggle("has-used", usageSummary.anyUsed);
  }

  // 2. Deck usage mode toggle
  const btnPredefined = document.getElementById("btnModePredefined");
  const btnRandom = document.getElementById("btnModeRandom");
  const disabledNotice = document.getElementById("deckPredefinedDisabledNotice");

  const totalPredefinedCards = selectedDecks
    .filter((d) => d.hasPredefinedCards)
    .reduce((acc, d) => acc + d.cards.length, 0);
  const totalWords = selectedDecks.reduce((acc, d) => acc + d.wordsCount, 0);

  setText("badgeCardsCount", String(totalPredefinedCards > 0 ? totalPredefinedCards : Math.floor(totalWords / 4)));
  setText("badgeWordsCount", String(totalWords));

  if (!hasAnyPredefined) {
    if (btnPredefined) {
      btnPredefined.classList.add("disabled");
      btnPredefined.classList.remove("active");
      btnPredefined.disabled = true;
    }
    if (disabledNotice) disabledNotice.style.display = "block";
    if (btnRandom) {
      btnRandom.classList.add("active");
      btnRandom.disabled = false;
    }
  } else {
    if (btnPredefined) {
      btnPredefined.classList.remove("disabled");
      btnPredefined.disabled = false;
      btnPredefined.classList.toggle("active", state.deckMode === "predefined");
    }
    if (disabledNotice) disabledNotice.style.display = "none";
    if (btnRandom) {
      btnRandom.disabled = false;
      btnRandom.classList.toggle("active", state.deckMode === "random");
    }
  }

  // 3. Game Mode Selection (Step 2)
  document.querySelectorAll(".game-mode-card[data-game-mode]").forEach((btn) => {
    const mode = btn.getAttribute("data-game-mode");
    btn.classList.toggle("active", mode === state.gameMode);
  });

  const minTraps = state.gameMode === "hard" ? 2 : 0;
  const trapsCount = getEffectiveDistractorCount(state);
  if (state.distractorCount !== trapsCount) {
    state.distractorCount = trapsCount;
    saveState();
  }
  setText("txtExtraCardsCount", trapsCount > 0 ? `+${trapsCount}` : "0");
  setText("txtExtraCardsTotal", t.extraCardsTotal(4 + trapsCount));

  const btnDec = document.getElementById("btnExtraCardsDec");
  const btnInc = document.getElementById("btnExtraCardsInc");
  if (btnDec) btnDec.disabled = trapsCount <= minTraps;
  if (btnInc) btnInc.disabled = trapsCount >= MAX_DISTRACTOR_CARDS;

  const bestBadge = document.getElementById("badgeMarathonBest");
  if (bestBadge) {
    if (state.bestMarathonClovers > 0) {
      bestBadge.textContent = t.marathonRecordBadge(state.bestMarathonClovers);
      bestBadge.style.display = "inline-block";
    } else {
      bestBadge.style.display = "none";
    }
  }

  // 4. Timer options
  const isBlitz = state.gameMode === "blitz";
  const timerStdGrid = document.getElementById("timerStandardGrid");
  const timerBlitzGrid = document.getElementById("timerBlitzGrid");
  if (timerStdGrid) timerStdGrid.style.display = isBlitz ? "none" : "grid";
  if (timerBlitzGrid) timerBlitzGrid.style.display = isBlitz ? "grid" : "none";
  setText("txtTimerSelectHeader", isBlitz ? t.timerHeaderBlitz : t.timerHeader);

  document.querySelectorAll(".btn-timer-opt[data-timer]").forEach((btn) => {
    const val = parseInt(btn.getAttribute("data-timer"), 10);
    btn.classList.toggle("active", val === state.timerSetting);
  });

  document.querySelectorAll(".btn-blitz-opt[data-blitz]").forEach((btn) => {
    const val = parseInt(btn.getAttribute("data-blitz"), 10);
    btn.classList.toggle("active", val === state.blitzDuration);
  });

  // 4b. Card Style & Smart Text Fit inside Game Modes step (synced with Quick Settings)
  const btnModeClassic = document.getElementById("btnModeCardStyleClassic");
  const btnModeDigital = document.getElementById("btnModeCardStyleDigital");
  if (btnModeClassic) btnModeClassic.classList.toggle("active", state.cardStyle !== "digital");
  if (btnModeDigital) btnModeDigital.classList.toggle("active", state.cardStyle === "digital");

  const btnModeSmart = document.getElementById("btnModeToggleSmartText");
  if (btnModeSmart) {
    const smartOn = state.smartTextFit !== false;
    btnModeSmart.classList.toggle("active", smartOn);
    btnModeSmart.setAttribute("aria-checked", smartOn ? "true" : "false");
  }

  // 5. Rounds & Players (Step 1)
  const isMarathon = state.gameMode === "marathon";
  const roundsWrap = document.getElementById("roundsOptionsWrap");
  const marathonHint = document.getElementById("txtMarathonEndlessHint");
  if (roundsWrap) roundsWrap.style.display = isMarathon ? "none" : "inline-flex";
  if (marathonHint) {
    marathonHint.style.display = isMarathon ? "inline-flex" : "none";
    marathonHint.textContent = t.marathonEndlessHint;
  }

  document.querySelectorAll(".btn-round-opt[data-rounds]").forEach((btn) => {
    const val = parseInt(btn.getAttribute("data-rounds"), 10);
    btn.classList.toggle("active", val === state.roundsPerPlayer);
  });

  if (editingPlayerIndex !== null && (editingPlayerIndex < 0 || editingPlayerIndex >= state.players.length)) {
    editingPlayerIndex = null;
  }

  const container = document.getElementById("playersListContainer");
  if (container) {
    const firstLeaderIdx =
      typeof state.firstLeaderIndex === "number" &&
      state.firstLeaderIndex >= 0 &&
      state.firstLeaderIndex < state.players.length
        ? state.firstLeaderIndex
        : 0;

    container.innerHTML = state.players
      .map((name, idx) => {
        const isFirstLeader = idx === firstLeaderIdx;
        const isEditing = editingPlayerIndex === idx;
        return `
        <div class="player-row ${isFirstLeader ? "player-row--leader" : ""} ${isEditing ? "player-row--editing" : ""}" data-action="set-leader" data-idx="${idx}" title="${isFirstLeader ? escapeHtml(t.firstLeaderBadge) : escapeHtml(t.setFirstLeaderTooltip)}">
          <div class="player-info">
            <button type="button" class="player-num" data-action="set-leader" data-idx="${idx}" title="${isFirstLeader ? escapeHtml(t.firstLeaderBadge) : escapeHtml(t.setFirstLeaderTooltip)}" aria-label="${escapeHtml(t.setFirstLeaderTooltip)}">${idx + 1}</button>
            ${
              isEditing
                ? `<div class="player-name-edit-wrap">
                    <input
                      type="text"
                      class="player-name-input"
                      data-idx="${idx}"
                      value="${escapeHtml(name)}"
                      maxlength="20"
                      autocomplete="off"
                      enterkeyhint="done"
                      aria-label="${escapeHtml(t.editPlayerTooltip)}"
                    />
                    <button type="button" class="btn-save-player" data-action="save-player-name" data-idx="${idx}" title="${escapeHtml(t.savePlayerTooltip)}" aria-label="${escapeHtml(t.savePlayerTooltip)}">✓</button>
                  </div>`
                : `<button type="button" class="player-name-btn" data-action="edit-player" data-idx="${idx}" title="${escapeHtml(t.editPlayerTooltip)}" aria-label="${escapeHtml(t.editPlayerTooltip)}: ${escapeHtml(name)}">
                    <span class="player-name">${escapeHtml(name)}</span>
                    <svg class="player-edit-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 20h4.2l10-10a1.5 1.5 0 0 0 0-2.1l-2.1-2.1a1.5 1.5 0 0 0-2.1 0l-10 10V20z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" fill="none" />
                      <path d="M12.5 7.5l4 4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none" />
                    </svg>
                  </button>`
            }
            ${isFirstLeader && !isEditing ? `<span class="player-leader-tag">${escapeHtml(t.firstLeaderBadge)}</span>` : ""}
          </div>
          ${
            state.players.length > 2 && !isEditing
              ? `<button type="button" class="btn-del-player" data-action="delete-player" data-idx="${idx}" title="${escapeHtml(t.deletePlayerTooltip)}" aria-label="${escapeHtml(t.deletePlayerTooltip)}">✕</button>`
              : ""
          }
        </div>
      `;
      })
      .join("");
  }
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}
