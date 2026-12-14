/**
 * Clover Board Component Renderer
 * Generates the 4-leaf outer leaves (tappable in Leader writing mode) and the 2x2 card grid.
 * Supports both Classic 4-side clover geometry and Full-Width Digital horizontal-clue layout.
 */
import { getBoardEdgePairs } from "../gameLogic.js";
import { renderCardHtml, escapeHtml } from "./cardRenderer.js";
import { I18N } from "../i18n.js";
import { isCardLoupeActive } from "../state.js";
import { scheduleSmartTextFit } from "../utils/textFit.js";

export function renderCloverBoard(container, options = {}, state = {}) {
  if (!container) return;
  const {
    slots = [null, null, null, null],
    clues = { north: "", east: "", south: "", west: "" },
    showWordPreviews = false,
    canInteract = false,
    isLeaderMode = false,
    justRotatedCardId = null,
    justPlacedCardId = null
  } = options;

  const lang = state.lang || "ru";
  const t = I18N[lang] || I18N.ru;
  const cardStyle = state.cardStyle === "digital" ? "digital" : "classic";
  const showLoupe = isCardLoupeActive(state);
  const smartFit = state.smartTextFit !== false;

  const pairs = showWordPreviews ? getBoardEdgePairs(slots, lang) : null;
  const editableLeaves = isLeaderMode && canInteract;

  const previewN = pairs ? `${pairs.north[0]} + ${pairs.north[1]}` : "";
  const previewS = pairs ? `${pairs.south[0]} + ${pairs.south[1]}` : "";

  const leafClass = (clueVal) => {
    if (!editableLeaves) return "";
    return clueVal && clueVal.trim() ? "leaf-is-filled" : "leaf-is-empty";
  };

  const leafAction = (edge) =>
    editableLeaves ? `data-action="edit-clue" data-edge="${edge}" role="button" tabindex="0"` : `data-edge="${edge}"`;

  const renderClueText = (val) => {
    const clean = (val || "").trim();
    if (clean) return `<div class="leaf-clue-text">${escapeHtml(clean)}</div>`;
    if (editableLeaves) return `<div class="leaf-clue-placeholder">${escapeHtml(t.leafTapPlaceholder)}</div>`;
    return `<div class="leaf-clue-text">—</div>`;
  };

  const renderSideClueText = (val) => {
    const clean = (val || "").trim();
    if (clean) return `<span class="leaf-clue-text">${escapeHtml(clean)}</span>`;
    if (editableLeaves) return `<span class="leaf-clue-placeholder">${escapeHtml(t.leafTapPlaceholder)}</span>`;
    return `<span class="leaf-clue-text">—</span>`;
  };

  const allowDirectRotate = state.tableLayout !== "loupe";
  let gridCardsHtml = "";
  for (let i = 0; i < 4; i++) {
    const item = slots[i];
    if (item && item.card) {
      const locked = Boolean(item.isLocked);
      gridCardsHtml += renderCardHtml(
        item.card,
        item.rotation,
        {
          isLocked: locked,
          canRotate: canInteract && !locked && allowDirectRotate,
          slotIndex: i,
          isDraggable: canInteract && !locked && !isLeaderMode,
          justRotated: justRotatedCardId === item.card.id,
          justPlaced: justPlacedCardId === item.card.id,
          cardStyle,
          showLoupe,
          focusOuterOnly: true
        },
        lang
      );
    } else {
      gridCardsHtml += `
        <div class="card-slot-empty" data-action="empty-slot" data-slot-index="${i}">
          <div class="slot-idx-circle">${i + 1}</div>
          <div class="slot-empty-label">${escapeHtml(t.tapToPlace)}</div>
        </div>
      `;
    }
  }

  container.classList.toggle("clover-board--digital", cardStyle === "digital");

  if (cardStyle === "digital") {
    // Full-Width Digital Clover: horizontal West/East clue bar frees 76px of width for giant 2x2 cards!
    container.innerHTML = `
      <div class="leaf-top leaf-digital-top ${leafClass(clues.north)}" ${leafAction("north")}>
        <span class="leaf-tag">↑ ${escapeHtml(t.leafNorthTag)}</span>
        ${renderClueText(clues.north)}
        ${showWordPreviews && !editableLeaves ? `<div class="leaf-pair-preview">${escapeHtml(previewN)}</div>` : ""}
      </div>

      <div class="leaf-digital-sides-row">
        <div class="leaf-digital-side leaf-digital-side--west ${leafClass(clues.west)}" ${leafAction("west")}>
          <span class="leaf-tag">← ${escapeHtml(t.leafWestTag)}</span>
          ${renderClueText(clues.west)}
        </div>
        <div class="leaf-digital-side leaf-digital-side--east ${leafClass(clues.east)}" ${leafAction("east")}>
          <span class="leaf-tag">${escapeHtml(t.leafEastTag)} →</span>
          ${renderClueText(clues.east)}
        </div>
      </div>

      <div class="clover-grid-2x2 clover-grid-2x2--digital">
        ${gridCardsHtml}
      </div>

      <div class="leaf-bottom leaf-digital-bottom ${leafClass(clues.south)}" ${leafAction("south")}>
        <span class="leaf-tag">↓ ${escapeHtml(t.leafSouthTag)}</span>
        ${renderClueText(clues.south)}
        ${showWordPreviews && !editableLeaves ? `<div class="leaf-pair-preview">${escapeHtml(previewS)}</div>` : ""}
      </div>
    `;
  } else {
    container.innerHTML = `
      <div class="leaf-top ${leafClass(clues.north)}" ${leafAction("north")}>
        <span class="leaf-tag">${escapeHtml(t.leafNorthTag)}</span>
        ${renderClueText(clues.north)}
        ${showWordPreviews && !editableLeaves ? `<div class="leaf-pair-preview">${escapeHtml(previewN)}</div>` : ""}
      </div>

      <div class="leaf-middle-row">
        <div class="leaf-side ${leafClass(clues.west)}" ${leafAction("west")}>
          <div class="leaf-side-inner-left">
            <span class="leaf-tag">${escapeHtml(t.leafWestTag)}</span>
            ${renderSideClueText(clues.west)}
          </div>
        </div>

        <div class="clover-grid-2x2">
          ${gridCardsHtml}
        </div>

        <div class="leaf-side ${leafClass(clues.east)}" ${leafAction("east")}>
          <div class="leaf-side-inner-right">
            <span class="leaf-tag">${escapeHtml(t.leafEastTag)}</span>
            ${renderSideClueText(clues.east)}
          </div>
        </div>
      </div>

      <div class="leaf-bottom ${leafClass(clues.south)}" ${leafAction("south")}>
        <span class="leaf-tag">${escapeHtml(t.leafSouthTag)}</span>
        ${renderClueText(clues.south)}
        ${showWordPreviews && !editableLeaves ? `<div class="leaf-pair-preview">${escapeHtml(previewS)}</div>` : ""}
      </div>
    `;
  }

  scheduleSmartTextFit(container, smartFit);
}
