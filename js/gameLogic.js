/**
 * Mathematical Game Logic, Card Geometry & True Played-Word Memory
 *
 * Tracks ONLY words that players actually used for clues (the 8 outer words on
 * the 4 clover cards when the leader commits a turn — never inner unused words,
 * never rerolled boards, and never distractor trap cards).
 *
 * On future rounds & matches:
 * - Predefined 4-word cards with remaining unused words are AUTOMATICALLY rotated
 *   so their unused words face the outer perimeter of their assigned clover slot.
 * - Predefined cards whose 4 words have ALL been used are skipped completely until
 *   the selected deck(s) are exhausted.
 * - Word-only dictionaries draw only unused words until exhausted.
 * - Once all selected decks are exhausted, their word memory resets automatically
 *   so every word and card becomes available again.
 */
import { AVAILABLE_DECKS, getSelectedDecks } from "./decks.js";

export const MAX_DISTRACTOR_CARDS = 8;

// Outer physical edges exposed for clues on each of the 4 clover slots:
// Slot 0 (TL): North(0), West(3)
// Slot 1 (TR): North(0), East(1)
// Slot 2 (BL): South(2), West(3)
// Slot 3 (BR): East(1), South(2)
export const SLOT_OUTER_EDGES = [
  [0, 3],
  [0, 1],
  [2, 3],
  [1, 2]
];

export function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Computes the effective extra distractor cards count for the given mode.
 */
export function getEffectiveDistractorCount(state, mode = state?.gameMode) {
  const minCount = mode === "hard" ? 2 : 0;
  const raw =
    typeof state?.distractorCount === "number" && Number.isInteger(state.distractorCount)
      ? state.distractorCount
      : mode === "hard"
        ? 2
        : 1;
  return Math.max(minCount, Math.min(MAX_DISTRACTOR_CARDS, raw));
}

/**
 * Returns the word index (0..3) visible at physical edge (0=N, 1=E, 2=S, 3=W)
 * when a card is rotated clockwise by `rotation` quarters (0..3).
 */
export function getCardWordIndexAt(physicalEdge, rotation) {
  return (physicalEdge - rotation + 4) % 4;
}

/**
 * Returns the 2 word indices (0..3) exposed on the outer perimeter for a card
 * placed in `slotIndex` (0..3) with clockwise `rotation` (0..3).
 */
export function getSlotOuterWordIndices(slotIndex, rotation) {
  const edges = SLOT_OUTER_EDGES[slotIndex] || [0, 3];
  return [
    getCardWordIndexAt(edges[0], rotation),
    getCardWordIndexAt(edges[1], rotation)
  ];
}

/**
 * Returns the word visible at physical edge (0=North, 1=East, 2=South, 3=West)
 * when card is rotated clockwise by `rotation` quarters (0, 1, 2, 3).
 */
export function getCardWordAt(card, physicalEdge, rotation, lang = "ru") {
  if (!card) return "—";
  const wordIndex = getCardWordIndexAt(physicalEdge, rotation);
  const wordList = card[lang] || card.ru || card.en || [];
  return wordList[wordIndex] || "—";
}

/**
 * Computes the 4 outer perimeter word pairs for a 2x2 clover board:
 * [ Slot 0 (TL) ] [ Slot 1 (TR) ]
 * [ Slot 2 (BL) ] [ Slot 3 (BR) ]
 */
export function getBoardEdgePairs(slots, lang = "ru") {
  if (!slots || slots.length < 4 || !slots[0] || !slots[1] || !slots[2] || !slots[3]) {
    return { north: ["—", "—"], east: ["—", "—"], south: ["—", "—"], west: ["—", "—"] };
  }

  const s0 = slots[0];
  const s1 = slots[1];
  const s2 = slots[2];
  const s3 = slots[3];

  return {
    north: [
      getCardWordAt(s0.card, 0, s0.rotation, lang),
      getCardWordAt(s1.card, 0, s1.rotation, lang)
    ],
    east: [
      getCardWordAt(s1.card, 1, s1.rotation, lang),
      getCardWordAt(s3.card, 1, s3.rotation, lang)
    ],
    south: [
      getCardWordAt(s2.card, 2, s2.rotation, lang),
      getCardWordAt(s3.card, 2, s3.rotation, lang)
    ],
    west: [
      getCardWordAt(s0.card, 3, s0.rotation, lang),
      getCardWordAt(s2.card, 3, s2.rotation, lang)
    ]
  };
}

function ensureDeckMemory(state) {
  if (!state.usedCardIdsByDeck || typeof state.usedCardIdsByDeck !== "object" || Array.isArray(state.usedCardIdsByDeck)) {
    state.usedCardIdsByDeck = {};
  }
  if (!state.usedWordsByDeck || typeof state.usedWordsByDeck !== "object" || Array.isArray(state.usedWordsByDeck)) {
    state.usedWordsByDeck = {};
  }
  if (!Array.isArray(state.matchUsedWords)) {
    state.matchUsedWords = [];
  }
}

function getValidUsedWordSet(deck, state) {
  const used = new Set();
  const max = deck.wordPairs.length;

  const rawWords = state?.usedWordsByDeck?.[deck.id];
  if (Array.isArray(rawWords)) {
    for (const idx of rawWords) {
      if (Number.isInteger(idx) && idx >= 0 && idx < max) {
        used.add(idx);
      }
    }
  }

  // Backward compatibility: if legacy usedCardIdsByDeck marked a card as fully used,
  // treat all 4 of its word indices as used too.
  if (deck.hasPredefinedCards) {
    const rawCardIds = state?.usedCardIdsByDeck?.[deck.id];
    if (Array.isArray(rawCardIds) && rawCardIds.length > 0) {
      const legacySet = new Set(rawCardIds);
      deck.cards.forEach((card, cardIdx) => {
        if (legacySet.has(card.id)) {
          const base = cardIdx * 4;
          for (let k = 0; k < 4; k++) {
            if (base + k < max) used.add(base + k);
          }
        }
      });
    }
  }

  return used;
}

/**
 * Returns the set of word positions (0..3) on a predefined card that have ALREADY been used.
 */
function getUsedPositionsOnCard(deck, cardIdx, usedWordSet) {
  const base = cardIdx * 4;
  const usedPositions = new Set();
  for (let k = 0; k < 4; k++) {
    if (usedWordSet.has(base + k)) {
      usedPositions.add(k);
    }
  }
  return usedPositions;
}

/**
 * Returns how many cards in a predefined deck have ALL 4 of their words used.
 */
function getFullyUsedCardSet(deck, state) {
  if (!deck.hasPredefinedCards) return new Set();
  const usedWords = getValidUsedWordSet(deck, state);
  const fullCards = new Set();

  deck.cards.forEach((card, cardIdx) => {
    const base = cardIdx * 4;
    let usedCount = 0;
    for (let k = 0; k < 4; k++) {
      if (usedWords.has(base + k)) usedCount++;
    }
    if (usedCount >= 4) {
      fullCards.add(card.id);
    }
  });

  return fullCards;
}

/**
 * Computes the best clockwise rotation (0..3) for placing a card in `slotIndex` (0..3)
 * so that the 2 exposed outer words maximize the number of UNUSED words
 * (2 fresh words > 1 fresh word > 0 fresh words), breaking ties randomly.
 */
export function chooseBestRotationForSlot(slotIndex, usedPositionsSet) {
  const rotations = shuffle([0, 1, 2, 3]);
  let bestRot = rotations[0];
  let bestFreshScore = -1;

  for (const rot of rotations) {
    const [w0, w1] = getSlotOuterWordIndices(slotIndex, rot);
    const freshScore = (usedPositionsSet.has(w0) ? 0 : 1) + (usedPositionsSet.has(w1) ? 0 : 1);
    if (freshScore > bestFreshScore) {
      bestFreshScore = freshScore;
      bestRot = rot;
    }
  }

  return { rotation: bestRot, freshCount: bestFreshScore };
}

/**
 * Checks whether a card has at least one rotation where BOTH adjacent outer edges are unused.
 */
function maxAdjacentUnusedOnCard(usedPositionsSet) {
  let maxFresh = 0;
  for (let pos = 0; pos < 4; pos++) {
    const next = (pos + 1) % 4;
    const score = (usedPositionsSet.has(pos) ? 0 : 1) + (usedPositionsSet.has(next) ? 0 : 1);
    if (score > maxFresh) maxFresh = score;
  }
  return maxFresh;
}

function normalizeWord(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ");
}

function getPairKeys(pair) {
  const keys = [];
  const ru = normalizeWord(pair?.ru);
  const en = normalizeWord(pair?.en);
  if (ru) keys.push(`ru:${ru}`);
  if (en) keys.push(`en:${en}`);
  return keys;
}

function getPairPrimaryKey(pair, lang = "ru") {
  const primary = normalizeWord(lang === "en" ? pair?.en || pair?.ru : pair?.ru || pair?.en);
  return primary ? `${lang}:${primary}` : "";
}

function getCardWordKeysAtPosition(card, pos, bothLangs = true, lang = "ru") {
  const keys = [];
  const ru = normalizeWord(card?.ru?.[pos]);
  const en = normalizeWord(card?.en?.[pos]);
  if (bothLangs) {
    if (ru) keys.push(`ru:${ru}`);
    if (en) keys.push(`en:${en}`);
  } else {
    const p = lang === "en" ? en || ru : ru || en;
    if (p) keys.push(`${lang}:${p}`);
  }
  return keys;
}

function getCardAllWordKeys(card, bothLangs = true, lang = "ru") {
  const keys = [];
  for (let i = 0; i < 4; i++) {
    keys.push(...getCardWordKeysAtPosition(card, i, bothLangs, lang));
  }
  return keys;
}

/**
 * Collects normalized keys of words already used across any of the selected decks
 * so duplicate words from different packs are automatically skipped.
 */
function buildCrossDeckUsedWordKeySet(decks, state) {
  const usedKeys = new Set();
  for (const deck of decks) {
    const usedIndices = getValidUsedWordSet(deck, state);
    for (const idx of usedIndices) {
      const pair = deck.wordPairs[idx];
      if (!pair) continue;
      for (const k of getPairKeys(pair)) {
        usedKeys.add(k);
      }
    }
  }
  return usedKeys;
}

/**
 * Synchronizes `usedCardIdsByDeck[deck.id]` from `usedWordsByDeck[deck.id]`
 * so only cards whose 4 words are ALL used are stored in `usedCardIdsByDeck`.
 */
function syncFullyUsedCardsForDeck(deck, state) {
  if (!deck || !deck.hasPredefinedCards) return;
  const fullIds = Array.from(getFullyUsedCardSet(deck, state));
  if (fullIds.length > 0) {
    state.usedCardIdsByDeck[deck.id] = fullIds;
  } else {
    delete state.usedCardIdsByDeck[deck.id];
  }
}

/**
 * Records ONLY the 8 outer words actually used for clues on `round.secretBoard`
 * when the leader commits their clover turn!
 * - Unused inner words on the 4 clover cards are NOT marked used.
 * - Distractor trap cards are NOT marked used.
 * - Rerolled cards that were never committed are NOT marked used.
 */
export function commitRoundUsedWords(state, round) {
  if (!state || !round || !Array.isArray(round.secretBoard) || round.wordsCommitted) return;
  ensureDeckMemory(state);

  const deckById = new Map(AVAILABLE_DECKS.map((d) => [d.id, d]));
  const matchKeys = new Set(state.matchUsedWords);
  const touchedDecks = new Set();

  for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
    const slot = round.secretBoard[slotIdx];
    if (!slot || !slot.card) continue;

    const card = slot.card;
    const outerWordPositions = getSlotOuterWordIndices(slotIdx, slot.rotation || 0);

    // Record into current match memory (outer played words only)
    for (const pos of outerWordPositions) {
      for (const k of getCardWordKeysAtPosition(card, pos, true)) {
        matchKeys.add(k);
      }
    }

    const meta = card._meta;
    if (meta && meta.type === "predefined" && meta.deckId && Number.isInteger(meta.cardIdx)) {
      const deck = deckById.get(meta.deckId);
      if (deck) {
        const usedSet = getValidUsedWordSet(deck, state);
        const base = meta.cardIdx * 4;
        for (const pos of outerWordPositions) {
          if (base + pos >= 0 && base + pos < deck.wordPairs.length) {
            usedSet.add(base + pos);
          }
        }
        state.usedWordsByDeck[deck.id] = Array.from(usedSet);
        touchedDecks.add(deck);
      }
    } else if (meta && meta.type === "dynamic" && Array.isArray(meta.words)) {
      for (const pos of outerWordPositions) {
        const entry = meta.words[pos];
        if (!entry || !entry.deckId || !Number.isInteger(entry.wordIdx)) continue;
        const deck = deckById.get(entry.deckId);
        if (!deck) continue;
        const usedSet = getValidUsedWordSet(deck, state);
        if (entry.wordIdx >= 0 && entry.wordIdx < deck.wordPairs.length) {
          usedSet.add(entry.wordIdx);
        }
        state.usedWordsByDeck[deck.id] = Array.from(usedSet);
        touchedDecks.add(deck);
      }
    } else {
      // Fallback for older saved rounds without `_meta`: match predefined card by ID
      for (const deck of AVAILABLE_DECKS) {
        if (!deck.hasPredefinedCards) continue;
        const cardIdx = deck.cards.findIndex((c) => c.id === card.id);
        if (cardIdx !== -1) {
          const usedSet = getValidUsedWordSet(deck, state);
          const base = cardIdx * 4;
          for (const pos of outerWordPositions) {
            if (base + pos < deck.wordPairs.length) usedSet.add(base + pos);
          }
          state.usedWordsByDeck[deck.id] = Array.from(usedSet);
          touchedDecks.add(deck);
          break;
        }
      }
    }
  }

  for (const deck of touchedDecks) {
    syncFullyUsedCardsForDeck(deck, state);
  }

  state.matchUsedWords = Array.from(matchKeys);
  round.wordsCommitted = true;
}

/**
 * Returns detailed word & card usage counts for a single deck.
 */
export function getDeckUsageStats(deck, state, mode = state?.deckMode) {
  const totalWords = deck.wordPairs.length;
  const usedWords = getValidUsedWordSet(deck, state).size;
  const remainingWords = Math.max(0, totalWords - usedWords);

  const totalCards = deck.hasPredefinedCards ? deck.cards.length : Math.floor(totalWords / 4);
  const fullyUsedCards = deck.hasPredefinedCards ? getFullyUsedCardSet(deck, state).size : Math.floor(usedWords / 4);
  const remainingCards = Math.max(0, totalCards - fullyUsedCards);

  if (mode === "predefined" && deck.hasPredefinedCards) {
    return {
      used: fullyUsedCards,
      remaining: remainingCards,
      total: totalCards,
      usedWords,
      remainingWords,
      totalWords,
      anyUsed: usedWords > 0 || fullyUsedCards > 0,
      unit: "cards"
    };
  }

  return {
    used: usedWords,
    remaining: remainingWords,
    total: totalWords,
    usedWords,
    remainingWords,
    totalWords,
    anyUsed: usedWords > 0 || fullyUsedCards > 0,
    unit: "words"
  };
}

/**
 * Summarizes remaining and used counts across all currently selected decks.
 */
export function getSelectedDecksUsageSummary(state) {
  const selectedDecks = getSelectedDecks(state);
  const hasAnyPredefined = selectedDecks.some((d) => d.hasPredefinedCards);
  const effectiveMode = !hasAnyPredefined ? "random" : state.deckMode;
  const allPredefined = effectiveMode === "predefined" && selectedDecks.every((d) => d.hasPredefinedCards);

  let usedWords = 0;
  let totalWords = 0;
  let usedCards = 0;
  let totalCards = 0;

  for (const d of selectedDecks) {
    const s = getDeckUsageStats(d, state, allPredefined ? "predefined" : "random");
    usedWords += s.usedWords;
    totalWords += s.totalWords;
    if (d.hasPredefinedCards) {
      usedCards += s.used;
      totalCards += s.total;
    }
  }

  return {
    used: allPredefined ? usedCards : usedWords,
    remaining: allPredefined ? Math.max(0, totalCards - usedCards) : Math.max(0, totalWords - usedWords),
    total: allPredefined ? totalCards : totalWords,
    usedWords,
    remainingWords: Math.max(0, totalWords - usedWords),
    totalWords,
    usedCards,
    remainingCards: Math.max(0, totalCards - usedCards),
    totalCards,
    unit: allPredefined ? "cards" : "words",
    anyUsed: usedWords > 0 || usedCards > 0
  };
}

/**
 * Resets used word & card memory for ONE specific deck by ID.
 */
export function resetSingleDeckHistory(state, deckId) {
  if (!state || !deckId) return;
  ensureDeckMemory(state);
  delete state.usedCardIdsByDeck[deckId];
  delete state.usedWordsByDeck[deckId];
  if (!state.activeRound) {
    state.matchUsedWords = [];
  }
}

/**
 * Resets used card & word memory for all currently selected decks.
 */
export function resetSelectedDecksHistory(state) {
  ensureDeckMemory(state);
  const selectedDecks = getSelectedDecks(state);
  for (const deck of selectedDecks) {
    delete state.usedCardIdsByDeck[deck.id];
    delete state.usedWordsByDeck[deck.id];
  }
  if (!state.activeRound) {
    state.matchUsedWords = [];
  }
}

/**
 * Draws `count` unique word entries `{ deckId, wordIdx, pair }` from `decks`.
 * Does NOT mark them as used immediately — words are committed only when actually played!
 * Automatically resets exhausted decks ONLY if not enough unused words remain.
 */
function drawUniqueWordsFromDecks(decks, state, count, excludeWordKeys = new Set()) {
  ensureDeckMemory(state);
  const lang = state.lang === "en" ? "en" : "ru";

  const picked = [];
  const pickedByDeck = new Map(decks.map((d) => [d.id, new Set()]));
  const roundKeysBoth = new Set();
  const roundKeysPrimary = new Set();
  const matchKeys = new Set(state.matchUsedWords);
  const crossDeckUsedKeys = buildCrossDeckUsedWordKeySet(decks, state);
  let didAutoResetDecks = false;

  const collectEntries = (respectDeckHistory) => {
    const entries = [];
    for (const deck of decks) {
      const usedSet = respectDeckHistory ? getValidUsedWordSet(deck, state) : new Set();
      const pickedHere = pickedByDeck.get(deck.id);
      for (let i = 0; i < deck.wordPairs.length; i++) {
        if (pickedHere.has(i)) continue;
        if (respectDeckHistory && usedSet.has(i)) continue;
        entries.push({ deckId: deck.id, wordIdx: i, pair: deck.wordPairs[i] });
      }
    }
    return shuffle(entries);
  };

  const pullFromEntries = (
    entries,
    { blockExcluded, blockMatchBoth, blockMatchPrimary, blockCrossDeck, blockRoundBoth, blockRoundPrimary }
  ) => {
    for (const entry of entries) {
      if (picked.length >= count) break;
      const keysBoth = getPairKeys(entry.pair);
      const primaryKey = getPairPrimaryKey(entry.pair, lang);

      if (blockExcluded && keysBoth.some((k) => excludeWordKeys.has(k))) continue;
      if (blockRoundBoth && keysBoth.some((k) => roundKeysBoth.has(k))) continue;
      if (blockRoundPrimary && primaryKey && roundKeysPrimary.has(primaryKey)) continue;
      if (blockMatchBoth && keysBoth.some((k) => matchKeys.has(k))) continue;
      if (blockMatchPrimary && primaryKey && matchKeys.has(primaryKey)) continue;
      if (blockCrossDeck && keysBoth.some((k) => crossDeckUsedKeys.has(k))) continue;

      picked.push(entry);
      pickedByDeck.get(entry.deckId).add(entry.wordIdx);
      keysBoth.forEach((k) => roundKeysBoth.add(k));
      if (primaryKey) roundKeysPrimary.add(primaryKey);
    }
  };

  // Pass 1A: Unused in deck + not seen in match + not used in sibling selected deck + not just rerolled
  pullFromEntries(collectEntries(true), {
    blockExcluded: true,
    blockMatchBoth: true,
    blockMatchPrimary: true,
    blockCrossDeck: true,
    blockRoundBoth: true,
    blockRoundPrimary: true
  });

  // Pass 1B: Still strictly unused in deck (allow reroll-excluded if deck is getting low)
  if (picked.length < count) {
    pullFromEntries(collectEntries(true), {
      blockExcluded: false,
      blockMatchBoth: true,
      blockMatchPrimary: true,
      blockCrossDeck: false,
      blockRoundBoth: true,
      blockRoundPrimary: true
    });
  }

  // Pass 1C: Still strictly unused in deck (even if translation collided in match)
  if (picked.length < count) {
    pullFromEntries(collectEntries(true), {
      blockExcluded: false,
      blockMatchBoth: false,
      blockMatchPrimary: false,
      blockCrossDeck: false,
      blockRoundBoth: false,
      blockRoundPrimary: true
    });
  }

  // Pass 2: Selected deck(s) are completely exhausted -> auto-reset their word memory so all words return!
  if (picked.length < count) {
    for (const deck of decks) {
      delete state.usedWordsByDeck[deck.id];
      delete state.usedCardIdsByDeck[deck.id];
    }
    didAutoResetDecks = true;

    pullFromEntries(collectEntries(false), {
      blockExcluded: true,
      blockMatchBoth: true,
      blockMatchPrimary: true,
      blockCrossDeck: false,
      blockRoundBoth: true,
      blockRoundPrimary: true
    });
  }

  // Pass 3: Relax match memory to active language only
  if (picked.length < count) {
    pullFromEntries(collectEntries(false), {
      blockExcluded: false,
      blockMatchBoth: false,
      blockMatchPrimary: true,
      blockCrossDeck: false,
      blockRoundBoth: false,
      blockRoundPrimary: true
    });
  }

  // Pass 4: Reset match memory too if one giant match exhausted 100% of all words
  if (picked.length < count) {
    state.matchUsedWords = [];
    pullFromEntries(collectEntries(false), {
      blockExcluded: false,
      blockMatchBoth: false,
      blockMatchPrimary: false,
      blockCrossDeck: false,
      blockRoundBoth: false,
      blockRoundPrimary: true
    });
  }

  // Pass 5: Final safety fallback if total words in selected decks < count
  if (picked.length < count) {
    pullFromEntries(collectEntries(false), {
      blockExcluded: false,
      blockMatchBoth: false,
      blockMatchPrimary: false,
      blockCrossDeck: false,
      blockRoundBoth: false,
      blockRoundPrimary: false
    });
  }

  return { picked, didAutoResetDecks };
}

/**
 * Generates a fresh round (`cloverSlots` with smart auto-rotation to unused words + `fakeCards`).
 * Does NOT burn words on draw — call `commitRoundUsedWords(state, round)` when the leader finishes!
 */
export function generateRoundCards(state, distractorCount = null, options = {}) {
  ensureDeckMemory(state);
  const lang = state.lang === "en" ? "en" : "ru";
  const selectedDecks = getSelectedDecks(state);
  const hasAnyPredefined = selectedDecks.some((d) => d.hasPredefinedCards);
  const effectiveMode = !hasAnyPredefined ? "random" : state.deckMode;
  const numDistractors =
    typeof distractorCount === "number"
      ? Math.max(0, Math.min(MAX_DISTRACTOR_CARDS, distractorCount))
      : getEffectiveDistractorCount(state);
  const totalCardsNeeded = 4 + numDistractors;
  const uidPrefix = `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
  const excludeCardIds = new Set(Array.isArray(options.excludeCardIds) ? options.excludeCardIds : []);
  const excludeWordKeys = new Set(Array.isArray(options.excludeWordKeys) ? options.excludeWordKeys : []);

  if (effectiveMode === "predefined" && hasAnyPredefined) {
    const cardDecks = selectedDecks.filter((d) => d.hasPredefinedCards);
    const wordDecks = selectedDecks.filter((d) => !d.hasPredefinedCards);

    const chosenItems = []; // First 4 become cloverSlots, remaining become fakeCards
    const chosenCardIdsByDeck = new Map(cardDecks.map((d) => [d.id, new Set()]));
    const chosenWordIndicesByDeck = new Map(selectedDecks.map((d) => [d.id, new Set()]));
    const roundKeysBoth = new Set();
    const roundKeysPrimary = new Set();
    const matchKeys = new Set(state.matchUsedWords);
    const crossDeckUsedKeys = buildCrossDeckUsedWordKeySet(selectedDecks, state);
    let didAutoResetDecks = false;

    const buildCandidates = (
      respectDeckHistory,
      { minAdjacentFresh = 1, filterWordDecksAgainstMatch = true, filterWordDecksAgainstCrossDeck = true }
    ) => {
      const candidates = [];

      // 1. Predefined 4-word cards from card decks (skipping cards where all 4 words are already used!)
      for (const deck of cardDecks) {
        const usedWordSet = respectDeckHistory ? getValidUsedWordSet(deck, state) : new Set();
        const pickedHere = chosenCardIdsByDeck.get(deck.id);

        deck.cards.forEach((rawCard, cardIdx) => {
          if (pickedHere.has(rawCard.id)) return;
          const usedPositions = respectDeckHistory ? getUsedPositionsOnCard(deck, cardIdx, usedWordSet) : new Set();
          const unusedCount = 4 - usedPositions.size;
          if (respectDeckHistory && unusedCount <= 0) return; // Card 100% used -> never show until deck resets!

          const maxAdjFresh = maxAdjacentUnusedOnCard(usedPositions);
          if (respectDeckHistory && maxAdjFresh < minAdjacentFresh) return;

          candidates.push({
            type: "predefined",
            deckId: deck.id,
            cardIdx,
            usedPositions,
            card: {
              ...rawCard,
              _meta: { type: "predefined", deckId: deck.id, cardIdx }
            }
          });
        });
      }

      // 2. Dynamic 4-word cards from word-only dictionaries (if mixed with predefined decks)
      if (wordDecks.length > 0) {
        const wordEntries = [];
        const localSeenKeys = new Set(roundKeysBoth);
        for (const deck of wordDecks) {
          const usedWords = respectDeckHistory ? getValidUsedWordSet(deck, state) : new Set();
          const pickedWords = chosenWordIndicesByDeck.get(deck.id);
          for (let i = 0; i < deck.wordPairs.length; i++) {
            if (pickedWords.has(i)) continue;
            if (respectDeckHistory && usedWords.has(i)) continue;
            const pair = deck.wordPairs[i];
            const keys = getPairKeys(pair);
            if (filterWordDecksAgainstMatch && keys.some((k) => matchKeys.has(k))) continue;
            if (filterWordDecksAgainstCrossDeck && keys.some((k) => crossDeckUsedKeys.has(k))) continue;
            if (keys.some((k) => localSeenKeys.has(k))) continue;
            keys.forEach((k) => localSeenKeys.add(k));
            wordEntries.push({ deckId: deck.id, wordIdx: i, pair });
          }
        }
        const shuffledEntries = shuffle(wordEntries);
        for (let i = 0; i + 4 <= shuffledEntries.length; i += 4) {
          const chunk = shuffledEntries.slice(i, i + 4);
          candidates.push({
            type: "dynamic",
            wordEntries: chunk,
            usedPositions: new Set(),
            card: {
              id: `dyn-mix-${i}-${uidPrefix}`,
              ru: chunk.map((w) => w.pair.ru),
              en: chunk.map((w) => w.pair.en),
              _meta: {
                type: "dynamic",
                words: chunk.map((w) => ({ deckId: w.deckId, wordIdx: w.wordIdx }))
              }
            }
          });
        }
      }

      return shuffle(candidates);
    };

    const pickFromCandidates = (
      candidates,
      { blockExcluded, blockMatchOuterOnly, blockCrossDeckOuterOnly, blockRoundBoth, blockRoundPrimary }
    ) => {
      for (const item of candidates) {
        if (chosenItems.length >= totalCardsNeeded) break;
        if (blockExcluded && excludeCardIds.has(item.card.id)) continue;

        const isCloverCard = chosenItems.length < 4;
        const slotIdx = isCloverCard ? chosenItems.length : null;

        // Auto-rotate clover cards so their 2 outer words are fresh unused words!
        let chosenRotation = Math.floor(Math.random() * 4);
        if (isCloverCard) {
          const best = chooseBestRotationForSlot(slotIdx, item.usedPositions);
          chosenRotation = best.rotation;
        }

        const allKeysBoth = getCardAllWordKeys(item.card, true, lang);
        const allKeysPrimary = getCardAllWordKeys(item.card, false, lang);

        // Compute outer word keys (the words that will actually be used for clues!)
        const outerPositions = isCloverCard ? getSlotOuterWordIndices(slotIdx, chosenRotation) : [0, 1, 2, 3];
        const outerKeysBoth = outerPositions.flatMap((pos) => getCardWordKeysAtPosition(item.card, pos, true, lang));

        if (blockRoundBoth && allKeysBoth.some((k) => roundKeysBoth.has(k))) continue;
        if (blockRoundPrimary) {
          if (new Set(allKeysPrimary).size < allKeysPrimary.length) continue;
          if (allKeysPrimary.some((k) => roundKeysPrimary.has(k))) continue;
        }
        if (blockMatchOuterOnly && isCloverCard && outerKeysBoth.some((k) => matchKeys.has(k))) continue;
        if (blockCrossDeckOuterOnly && isCloverCard && outerKeysBoth.some((k) => crossDeckUsedKeys.has(k))) continue;

        chosenItems.push({ ...item, rotation: chosenRotation });
        allKeysBoth.forEach((k) => roundKeysBoth.add(k));
        allKeysPrimary.forEach((k) => roundKeysPrimary.add(k));

        if (item.type === "predefined") {
          chosenCardIdsByDeck.get(item.deckId).add(item.card.id);
        } else {
          for (const we of item.wordEntries) {
            chosenWordIndicesByDeck.get(we.deckId).add(we.wordIdx);
          }
        }
      }
    };

    // Pass 1A: Strictly cards that can expose 2 BRAND-NEW unused words on their outer edges + no reroll/match repeats
    pickFromCandidates(
      buildCandidates(true, { minAdjacentFresh: 2, filterWordDecksAgainstMatch: true, filterWordDecksAgainstCrossDeck: true }),
      { blockExcluded: true, blockMatchOuterOnly: true, blockCrossDeckOuterOnly: true, blockRoundBoth: true, blockRoundPrimary: true }
    );

    // Pass 1B: Still strictly 2 brand-new outer words (relax reroll exclude & cross-deck)
    if (chosenItems.length < totalCardsNeeded) {
      pickFromCandidates(
        buildCandidates(true, { minAdjacentFresh: 2, filterWordDecksAgainstMatch: false, filterWordDecksAgainstCrossDeck: false }),
        { blockExcluded: false, blockMatchOuterOnly: true, blockCrossDeckOuterOnly: false, blockRoundBoth: true, blockRoundPrimary: true }
      );
    }

    // Pass 1C: Any remaining card that still has at least 1 unused word (never showing 4/4 exhausted cards yet!)
    if (chosenItems.length < totalCardsNeeded) {
      pickFromCandidates(
        buildCandidates(true, { minAdjacentFresh: 1, filterWordDecksAgainstMatch: false, filterWordDecksAgainstCrossDeck: false }),
        { blockExcluded: false, blockMatchOuterOnly: false, blockCrossDeckOuterOnly: false, blockRoundBoth: false, blockRoundPrimary: true }
      );
    }

    // Pass 2: All selected decks are completely exhausted -> auto-reset their memory so all cards/words return!
    if (chosenItems.length < totalCardsNeeded) {
      for (const deck of selectedDecks) {
        delete state.usedCardIdsByDeck[deck.id];
        delete state.usedWordsByDeck[deck.id];
      }
      didAutoResetDecks = true;

      pickFromCandidates(
        buildCandidates(false, { minAdjacentFresh: 0, filterWordDecksAgainstMatch: true, filterWordDecksAgainstCrossDeck: false }),
        { blockExcluded: true, blockMatchOuterOnly: true, blockCrossDeckOuterOnly: false, blockRoundBoth: true, blockRoundPrimary: true }
      );
    }

    // Pass 3: Relax match outer filter
    if (chosenItems.length < totalCardsNeeded) {
      pickFromCandidates(
        buildCandidates(false, { minAdjacentFresh: 0, filterWordDecksAgainstMatch: false, filterWordDecksAgainstCrossDeck: false }),
        { blockExcluded: false, blockMatchOuterOnly: false, blockCrossDeckOuterOnly: false, blockRoundBoth: false, blockRoundPrimary: true }
      );
    }

    // Pass 4: Final safety fallback if selected pool has tiny card count
    if (chosenItems.length < totalCardsNeeded) {
      state.matchUsedWords = [];
      pickFromCandidates(
        buildCandidates(false, { minAdjacentFresh: 0, filterWordDecksAgainstMatch: false, filterWordDecksAgainstCrossDeck: false }),
        { blockExcluded: false, blockMatchOuterOnly: false, blockCrossDeckOuterOnly: false, blockRoundBoth: false, blockRoundPrimary: false }
      );
    }

    const cloverSlots = chosenItems.slice(0, 4).map((item) => ({
      card: item.card,
      rotation: item.rotation
    }));
    const cloverCards = cloverSlots.map((s) => s.card);
    const fakeCards = chosenItems.slice(4, totalCardsNeeded).map((item) => item.card);

    return {
      cloverSlots,
      cloverCards,
      fakeCards,
      fakeCard: fakeCards[0] || null,
      didAutoResetDecks
    };
  } else {
    // Mode 'random' / Word-only dictionaries:
    // Draw unused words to build 4-word cards; ONLY the 8 outer played words will be marked used on commit!
    const totalWordsNeeded = totalCardsNeeded * 4;
    const { picked: chosenEntries, didAutoResetDecks } = drawUniqueWordsFromDecks(
      selectedDecks,
      state,
      totalWordsNeeded,
      excludeWordKeys
    );

    const generated = [];
    for (let c = 0; c < totalCardsNeeded; c++) {
      const slice = chosenEntries.slice(c * 4, c * 4 + 4);
      generated.push({
        id: `rnd-mix-${c + 1}-${uidPrefix}`,
        ru: slice.map((e) => e.pair.ru),
        en: slice.map((e) => e.pair.en),
        _meta: {
          type: "dynamic",
          words: slice.map((e) => ({ deckId: e.deckId, wordIdx: e.wordIdx }))
        }
      });
    }

    const cloverSlots = generated.slice(0, 4).map((card) => ({
      card,
      rotation: Math.floor(Math.random() * 4)
    }));
    const fakeCards = generated.slice(4, totalCardsNeeded);

    return {
      cloverSlots,
      cloverCards: generated.slice(0, 4),
      fakeCards,
      fakeCard: fakeCards[0] || null,
      didAutoResetDecks
    };
  }
}
