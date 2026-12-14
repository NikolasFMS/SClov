/**
 * Setup Screens Controller (Home Hub + 3 Sequential Wizard Steps)
 * Keeps every setup step cleanly fitted on a single mobile viewport.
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

export function setDeckSearchQuery(query) {
  deckSearchQuery = String(query || "").trim().toLowerCase();
}

function getModeTitle(mode, t) {
  if (mode === "hard") return t.gameModeHardTitle;
  if (mode === "blitz") return t.gameModeBlitzTitle;
  if (mode === "marathon") return t.gameModeMarathonTitle;
  return t.gameModeClassicTitle;
}

export function renderHomeHub() {
  const t = getT();
  const selectedDecks = getSelectedDecks(state);
  const trapsCount = getEffectiveDistractorCount(state);
  const modeTitle = getModeTitle(state.gameMode, t);
  const firstLeaderIdx =
    typeof state.firstLeaderIndex === "number" &&
    state.firstLeaderIndex >= 0 &&
    state.firstLeaderIndex < state.players.length
      ? state.firstLeaderIndex
      : 0;
  const firstLeaderName = state.players[firstLeaderIdx] || state.players[0] || "";

  // Hero summary line
  setText(
    "txtHomeSummaryLine",
    `${modeTitle} · ${t.playersCountWord(state.players.length)} · ${t.decksCountShort(selectedDecks.length)}`
  );

  // Tile 1: Players
  setText("txtHomePlayersValue", t.playersCountWord(state.players.length));
  const roundsPart = state.gameMode === "marathon" ? t.gameModeMarathonTitle : t.cloversCountShort(state.roundsPerPlayer);
  setText("txtHomePlayersSub", `${roundsPart} · ${firstLeaderName}`);

  // Tile 2: Mode & Timer
  setText("txtHomeModeValue", modeTitle);
  let timerPart;
  if (state.gameMode === "blitz") {
    timerPart = t.timerMinShort(Math.round((state.blitzDuration || 480) / 60));
  } else if (!state.timerSetting || state.timerSetting <= 0) {
    timerPart = t.timerOffShort;
  } else {
    timerPart = t.timerMinShort(Math.round(state.timerSetting / 60));
  }
  setText("txtHomeModeSub", `${t.trapsShort(trapsCount)} · ${timerPart}`);

  // Tile 3: Decks
  const firstDeck = selectedDecks[0];
  const firstDeckName = firstDeck
    ? typeof firstDeck.name === "object"
      ? firstDeck.name[state.lang] || firstDeck.name.ru || firstDeck.id
      : firstDeck.name
    : "";
  const decksTitle =
    selectedDecks.length > 1
      ? `${firstDeckName} +${selectedDecks.length - 1}`
      : firstDeckName;
  setText("txtHomeDecksValue", decksTitle);

  const usageSummary = getSelectedDecksUsageSummary(state);
  const remText =
    usageSummary.unit === "cards"
      ? t.badgeCardsProgress(usageSummary.remaining, usageSummary.total)
      : t.badgeWordsProgress(usageSummary.remaining, usageSummary.total);
  setText("txtHomeDecksSub", remText);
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

  // Always keep Home Hub summary tiles synchronized
  renderHomeHub();

  // 1. Render Decks List (Step 3) with optional search filter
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

          const label = deck.hasPredefinedCards
            ? stats.unit === "cards"
              ? stats.used > 0
                ? t.badgeCardsProgress(stats.remaining, stats.total)
                : t.badgeCardsWord(deck.cardsCount)
              : stats.used > 0
                ? t.badgeWordsProgress(stats.remaining, stats.total)
                : t.badgeWordsWord(deck.wordsCount)
            : stats.used > 0
              ? t.badgeWordsProgress(stats.remaining, stats.total)
              : t.badgeWordsWord(deck.wordsCount);

          return `
            <button type="button" class="deck-choice-card ${isSelected ? "active" : ""}" data-deck-id="${escapeHtml(deck.id)}">
              <div class="deck-choice-header">
                <div class="deck-choice-title">
                  <span class="deck-checkbox">${isSelected ? "✓" : ""}</span>
                  <span class="deck-name-text">${escapeHtml(deckName)}</span>
                </div>
                <span class="deck-meta-count">${escapeHtml(label)}</span>
              </div>
            </button>
          `;
        })
        .join("");
    }
  }

  setText("badgeTotalDecks", t.totalDecksCount(selectedDecks.length, AVAILABLE_DECKS.length));

  const usageSummary = getSelectedDecksUsageSummary(state);
  const remainingText =
    usageSummary.unit === "cards"
      ? t.deckRemainingCards(usageSummary.remaining, usageSummary.total)
      : t.deckRemainingWords(usageSummary.remaining, usageSummary.total);
  setText("txtDeckRemainingInfo", remainingText);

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
        return `
        <div class="player-row ${isFirstLeader ? "player-row--leader" : ""}" data-action="set-leader" data-idx="${idx}" title="${isFirstLeader ? escapeHtml(t.firstLeaderBadge) : escapeHtml(t.setFirstLeaderTooltip)}">
          <div class="player-info">
            <div class="player-num">${idx + 1}</div>
            <span class="player-name">${escapeHtml(name)}</span>
            ${isFirstLeader ? `<span class="player-leader-tag">${escapeHtml(t.firstLeaderBadge)}</span>` : ""}
          </div>
          ${
            state.players.length > 2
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
