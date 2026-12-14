/**
 * Card Component Renderer
 * Supports both Classic 4-edge paper cards and Digital horizontal-text cards
 * (outer-2-words focus on clover board, 4 horizontal rows in tray),
 * plus Smart Auto-Fit metadata and optional Card Loupe Inspector trigger.
 */
import { getCardWordAt } from "../gameLogic.js";
import { getWordLengthMeta } from "../utils/textFit.js";

export function getRotateSvg() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.11 8.53L5.7 7.11C4.8 8.27 4.24 9.61 4.07 11h2.02c.14-.87.56-1.72 1.02-2.47zM6.09 13H4.07c.17 1.39.72 2.73 1.62 3.89l1.41-1.42c-.52-.75-.9-1.6-1.01-2.47zm1.02 5.36l1.42-1.42c.75.46 1.6.87 2.47 1.01v2.02c-1.39-.17-2.73-.72-3.89-1.61zm10.87-8.89l1.42-1.42C18.49 6.8 17.15 6.24 15.76 6.07v2.02c.87.14 1.72.55 2.22 1.02zm-2.02 9.07l1.42 1.42c1.16-.9 2.01-2.24 2.18-3.63h-2.02c-.14.87-.56 1.72-1.58 2.21zm2.2-6.54h2.02c-.17-1.39-.73-2.73-1.63-3.89l-1.41 1.42c.46.75.88 1.6 1.02 2.47zM13 4.07V1L8.45 5.55 13 10V6.09c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C20.54 15.01 21 13.57 21 12c0-4.42-3.58-8-8-7.93z"/></svg>`;
}

export function getLoupeSvg() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>`;
}

export function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Maps each 2x2 clover slot index to its 2 active outer edges.
 */
export function getSlotActiveEdges(slotIndex) {
  switch (slotIndex) {
    case 0: // Top-Left: North + West
      return {
        ns: { idx: 0, edge: "north", arrow: "↑" },
        we: { idx: 3, edge: "west", arrow: "←" }
      };
    case 1: // Top-Right: North + East
      return {
        ns: { idx: 0, edge: "north", arrow: "↑" },
        we: { idx: 1, edge: "east", arrow: "→" }
      };
    case 2: // Bottom-Left: South + West
      return {
        ns: { idx: 2, edge: "south", arrow: "↓" },
        we: { idx: 3, edge: "west", arrow: "←" }
      };
    case 3: // Bottom-Right: South + East
    default:
      return {
        ns: { idx: 2, edge: "south", arrow: "↓" },
        we: { idx: 1, edge: "east", arrow: "→" }
      };
  }
}

function buildWordAttrs(word, fitMode, minPx, maxPx) {
  const meta = getWordLengthMeta(word);
  return `data-autofit="${fitMode}" data-fit-min="${minPx}" data-fit-max="${maxPx}" data-len-tier="${meta.tier}" style="--word-scale:${meta.scale}"`;
}

export function renderCardHtml(card, rotation = 0, options = {}, lang = "ru") {
  if (!card) return "";
  const {
    isLocked = false,
    isSelected = false,
    canRotate = true,
    slotIndex = null,
    inTray = false,
    isDraggable = true,
    justRotated = false,
    justPlaced = false,
    cardStyle = "classic",
    showLoupe = false,
    focusOuterOnly = true,
    inDrawer = false
  } = options;

  const wNorth = getCardWordAt(card, 0, rotation, lang);
  const wEast = getCardWordAt(card, 1, rotation, lang);
  const wSouth = getCardWordAt(card, 2, rotation, lang);
  const wWest = getCardWordAt(card, 3, rotation, lang);
  const words = [wNorth, wEast, wSouth, wWest];

  const classes = ["game-card"];
  if (isLocked) classes.push("locked");
  if (isSelected) classes.push("selected");
  if (isDraggable && !isLocked) classes.push("draggable-card");
  if (justRotated) classes.push("just-rotated");
  if (justPlaced) classes.push("just-placed");

  const dataAttrs = [
    `data-card-id="${escapeHtml(card.id)}"`,
    `data-rotation="${rotation}"`
  ];
  if (slotIndex !== null) dataAttrs.push(`data-slot-index="${slotIndex}"`);
  if (inTray) dataAttrs.push(`data-in-tray="true"`);
  if (inDrawer) dataAttrs.push(`data-in-drawer="true"`);

  const loupeBtnHtml = showLoupe
    ? `<button type="button" class="btn-card-loupe" data-action="inspect-card" data-card-id="${escapeHtml(card.id)}" title="🔍" aria-label="Inspect card">
        ${getLoupeSvg()}
      </button>`
    : "";

  const rotateBtnHtml =
    canRotate && !isLocked
      ? `<button type="button" class="btn-card-rotate" data-action="rotate" data-card-id="${escapeHtml(card.id)}" title="⟳" aria-label="Rotate">
          ${getRotateSvg()}
        </button>`
      : "";

  // =========================================================================
  // DIGITAL CARD STYLE (100% Horizontal upright text, zero vertical tilting!)
  // =========================================================================
  if (cardStyle === "digital") {
    // 1. Placed on Clover Board: focus 100% of card surface on the 2 active outer words!
    if (slotIndex !== null && focusOuterOnly) {
      classes.push("game-card--digital-board", `slot-corner-${slotIndex}`);
      const active = getSlotActiveEdges(slotIndex);
      const nsWord = words[active.ns.idx];
      const weWord = words[active.we.idx];
      const isTopSlot = slotIndex === 0 || slotIndex === 1;
      const isRightSlot = slotIndex === 1 || slotIndex === 3;

      const nsBlock = `
        <div class="digital-edge-slot digital-edge-slot--${active.ns.edge}">
          <span class="digital-edge-arrow" aria-hidden="true">${active.ns.arrow}</span>
          <span class="digital-edge-word" title="${escapeHtml(nsWord)}" ${buildWordAttrs(nsWord, "multiline", 10.5, 20)}>${escapeHtml(nsWord)}</span>
        </div>
      `;

      const weBlock = `
        <div class="digital-edge-slot digital-edge-slot--${active.we.edge} ${isRightSlot ? "is-right" : ""}">
          ${!isRightSlot ? `<span class="digital-edge-arrow" aria-hidden="true">${active.we.arrow}</span>` : ""}
          <span class="digital-edge-word" title="${escapeHtml(weWord)}" ${buildWordAttrs(weWord, "multiline", 10.5, 20)}>${escapeHtml(weWord)}</span>
          ${isRightSlot ? `<span class="digital-edge-arrow" aria-hidden="true">${active.we.arrow}</span>` : ""}
        </div>
      `;

      const controlsRow = `
        <div class="digital-board-controls ${isRightSlot ? "is-left-corner" : "is-right-corner"}">
          ${loupeBtnHtml}
          ${rotateBtnHtml}
        </div>
      `;

      return `
        <div class="${classes.join(" ")}" ${dataAttrs.join(" ")}>
          ${isTopSlot ? nsBlock + weBlock + controlsRow : controlsRow + weBlock + nsBlock}
          ${isLocked ? `<div class="card-locked-icon" title="✓">✓</div>` : ""}
        </div>
      `;
    }

    // 2. Tray / Traps / Standalone Digital Card: 4 clean upright horizontal rows!
    classes.push("game-card--digital-tray");
    const rowItems = [
      { edge: "north", arrow: "↑", word: wNorth },
      { edge: "east", arrow: "→", word: wEast },
      { edge: "south", arrow: "↓", word: wSouth },
      { edge: "west", arrow: "←", word: wWest }
    ];

    return `
      <div class="${classes.join(" ")}" ${dataAttrs.join(" ")}>
        <div class="digital-tray-rows">
          ${rowItems
            .map(
              (r) => `
            <div class="digital-tray-row digital-tray-row--${r.edge}">
              <span class="digital-tray-arrow" aria-hidden="true">${r.arrow}</span>
              <span class="digital-tray-word" title="${escapeHtml(r.word)}" ${buildWordAttrs(r.word, "horizontal", 8.5, 15)}>${escapeHtml(r.word)}</span>
            </div>
          `
            )
            .join("")}
        </div>
        ${
          rotateBtnHtml || loupeBtnHtml
            ? `<div class="digital-tray-rail">${loupeBtnHtml}${rotateBtnHtml}</div>`
            : ""
        }
        ${isLocked ? `<div class="card-locked-icon" title="✓">✓</div>` : ""}
      </div>
    `;
  }

  // =========================================================================
  // CLASSIC 4-SIDED PAPER CARD (enhanced with Smart Auto-Fit + optional Loupe)
  // =========================================================================
  const hMin = inTray && !inDrawer ? 7.2 : 8.2;
  const hMax = inTray && !inDrawer ? 12.5 : 15;
  const vMin = inTray && !inDrawer ? 6.8 : 7.8;
  const vMax = inTray && !inDrawer ? 11.5 : 14;

  return `
    <div class="${classes.join(" ")}" ${dataAttrs.join(" ")}>
      <div class="card-word-north" title="${escapeHtml(wNorth)}" ${buildWordAttrs(wNorth, "horizontal", hMin, hMax)}>${escapeHtml(wNorth)}</div>

      <div class="card-middle-row">
        <div class="card-word-west-box">
          <div class="card-word-west" title="${escapeHtml(wWest)}" ${buildWordAttrs(wWest, "vertical", vMin, vMax)}>${escapeHtml(wWest)}</div>
        </div>

        <div class="card-center-actions">
          ${rotateBtnHtml}
          ${loupeBtnHtml}
          ${!rotateBtnHtml && !loupeBtnHtml ? `<div class="card-rotate-spacer" aria-hidden="true"></div>` : ""}
        </div>

        <div class="card-word-east-box">
          <div class="card-word-east" title="${escapeHtml(wEast)}" ${buildWordAttrs(wEast, "vertical", vMin, vMax)}>${escapeHtml(wEast)}</div>
        </div>
      </div>

      <div class="card-word-south" title="${escapeHtml(wSouth)}" ${buildWordAttrs(wSouth, "horizontal", hMin, hMax)}>${escapeHtml(wSouth)}</div>

      ${isLocked ? `<div class="card-locked-icon" title="✓">✓</div>` : ""}
    </div>
  `;
}

/**
 * Renders the Enlarged Classic 4-Sided Card inside the Card Inspector sheet
 * so it looks just like a normal card while guaranteeing every word fits completely.
 */
export function renderInspectorCardHtml(card, rotation = 0, lang = "ru", options = {}) {
  if (!card) return "";
  const { canRotate = false, isLocked = false, justRotated = false } = options || {};
  const wNorth = getCardWordAt(card, 0, rotation, lang);
  const wEast = getCardWordAt(card, 1, rotation, lang);
  const wSouth = getCardWordAt(card, 2, rotation, lang);
  const wWest = getCardWordAt(card, 3, rotation, lang);

  const classes = ["inspector-card-canvas"];
  if (isLocked) classes.push("locked");
  if (justRotated) classes.push("just-rotated");

  const centerHtml = canRotate
    ? `<button type="button" class="btn-inspector-center-rotate" data-action="inspector-rotate" title="⟳" aria-label="Rotate">
         ${getRotateSvg()}
       </button>`
    : `<div class="inspector-center-spacer" aria-hidden="true"></div>`;

  return `
    <div class="${classes.join(" ")}">
      <div class="inspector-card-word-north" title="${escapeHtml(wNorth)}" data-autofit="horizontal" data-fit-min="9" data-fit-max="22" data-fit-fixed="true" data-fit-always="true">${escapeHtml(wNorth)}</div>

      <div class="inspector-card-middle">
        <div class="inspector-card-west-box">
          <div class="inspector-card-word-west" title="${escapeHtml(wWest)}" data-autofit="vertical" data-fit-min="9" data-fit-max="22" data-fit-fixed="true" data-fit-always="true">${escapeHtml(wWest)}</div>
        </div>

        <div class="inspector-card-center">
          ${centerHtml}
        </div>

        <div class="inspector-card-east-box">
          <div class="inspector-card-word-east" title="${escapeHtml(wEast)}" data-autofit="vertical" data-fit-min="9" data-fit-max="22" data-fit-fixed="true" data-fit-always="true">${escapeHtml(wEast)}</div>
        </div>
      </div>

      <div class="inspector-card-word-south" title="${escapeHtml(wSouth)}" data-autofit="horizontal" data-fit-min="9" data-fit-max="22" data-fit-fixed="true" data-fit-always="true">${escapeHtml(wSouth)}</div>

      ${isLocked ? `<div class="card-locked-icon inspector-locked-icon" title="✓">✓</div>` : ""}
    </div>
  `;
}
