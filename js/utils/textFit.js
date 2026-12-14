/**
 * Smart Word Auto-Sizing Engine
 * Automatically scales every card word and clue label to the largest crisp size
 * that fits completely inside its container without ugly "..." truncation.
 */

const MIN_VISIBLE_PX = 4;

/**
 * Pure length-tier heuristic applied at render time so cards have immediate
 * optimal proportions even before the DOM measurement pass runs.
 */
export function getWordLengthMeta(word) {
  const clean = String(word || "").trim();
  const len = clean.length;
  const hasBreak = /[\s\-/]/.test(clean);

  let tier = "md";
  let scale = 1.0;

  if (len <= 4) {
    tier = "xs";
    scale = 1.28;
  } else if (len <= 7) {
    tier = "sm";
    scale = 1.14;
  } else if (len <= 10) {
    tier = "md";
    scale = 1.0;
  } else if (len <= 13) {
    tier = "lg";
    scale = 0.88;
  } else {
    tier = "xl";
    scale = 0.76;
  }

  return { len, tier, scale, hasBreak };
}

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  // Skip elements inside inactive screens or closed modals to avoid 0x0 measurements
  const hiddenScreen = el.closest(".screen-section:not(.active)");
  if (hiddenScreen) return false;
  const hiddenModal = el.closest(".modal-backdrop:not(.active)");
  if (hiddenModal) return false;
  return el.clientWidth > MIN_VISIBLE_PX && el.clientHeight > MIN_VISIBLE_PX;
}

function fitHorizontalSingle(el, minPx, maxPx) {
  const cw = el.clientWidth;
  if (cw <= MIN_VISIBLE_PX) return;

  el.style.letterSpacing = "";
  el.style.fontSize = `${maxPx}px`;

  if (el.scrollWidth <= cw + 1) {
    return;
  }

  let low = minPx;
  let high = maxPx;
  let best = minPx;

  for (let i = 0; i < 7; i++) {
    const mid = (low + high) / 2;
    el.style.fontSize = `${mid.toFixed(2)}px`;
    if (el.scrollWidth <= cw + 1) {
      best = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  el.style.fontSize = `${best.toFixed(2)}px`;
  if (el.scrollWidth > cw + 1) {
    el.style.letterSpacing = "-0.03em";
  }
}

function fitVerticalSingle(el, minPx, maxPx) {
  const ch = el.clientHeight;
  const cw = el.clientWidth;
  if (ch <= MIN_VISIBLE_PX || cw <= MIN_VISIBLE_PX) return;

  el.style.letterSpacing = "";
  el.style.fontSize = `${maxPx}px`;

  if (el.scrollHeight <= ch + 1 && el.scrollWidth <= cw + 2) {
    return;
  }

  let low = minPx;
  let high = maxPx;
  let best = minPx;

  for (let i = 0; i < 8; i++) {
    const mid = (low + high) / 2;
    el.style.fontSize = `${mid.toFixed(2)}px`;
    if (el.scrollHeight <= ch + 1 && el.scrollWidth <= cw + 2) {
      best = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  el.style.fontSize = `${best.toFixed(2)}px`;
  if (el.scrollHeight > ch + 1) {
    el.style.letterSpacing = "-0.03em";
  }
}

function fitMultilineBox(el, minPx, maxPx) {
  const cw = el.clientWidth;
  const ch = el.clientHeight;
  if (cw <= MIN_VISIBLE_PX || ch <= MIN_VISIBLE_PX) return;

  el.style.letterSpacing = "";
  el.style.fontSize = `${maxPx}px`;

  if (el.scrollWidth <= cw + 1 && el.scrollHeight <= ch + 1) {
    return;
  }

  let low = minPx;
  let high = maxPx;
  let best = minPx;

  for (let i = 0; i < 7; i++) {
    const mid = (low + high) / 2;
    el.style.fontSize = `${mid.toFixed(2)}px`;
    if (el.scrollWidth <= cw + 1 && el.scrollHeight <= ch + 1) {
      best = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  el.style.fontSize = `${best.toFixed(2)}px`;
  if (el.scrollWidth > cw + 1 || el.scrollHeight > ch + 1) {
    el.style.letterSpacing = "-0.025em";
  }
}

/**
 * Computes responsive max font bounds relative to the containing card's actual size
 * so larger cards (drawer, loupe, digital, desktop) scale typography proportionally.
 */
function computeDynamicBounds(el, mode) {
  const attrMin = parseFloat(el.getAttribute("data-fit-min") || "");
  const attrMax = parseFloat(el.getAttribute("data-fit-max") || "");
  const card = el.closest(".game-card, .inspector-card-canvas, .side-focus-word-card");
  const cardWidth = card ? card.clientWidth : 0;

  let minPx = Number.isFinite(attrMin) ? attrMin : 7.5;
  let maxPx = Number.isFinite(attrMax) ? attrMax : 14;

  if (cardWidth > 0 && !el.hasAttribute("data-fit-fixed")) {
    if (mode === "vertical") {
      maxPx = Math.max(9.5, Math.min(maxPx, cardWidth * 0.115));
      minPx = Math.max(6.8, Math.min(minPx, maxPx - 1));
    } else if (mode === "horizontal") {
      maxPx = Math.max(10.5, Math.min(maxPx, cardWidth * 0.135));
      minPx = Math.max(7.2, Math.min(minPx, maxPx - 1));
    } else if (mode === "multiline") {
      maxPx = Math.max(13, Math.min(maxPx, cardWidth * 0.175));
      minPx = Math.max(9.5, Math.min(minPx, maxPx - 1));
    }
  }

  return { minPx, maxPx };
}

/**
 * Runs a single DOM fit pass over all [data-autofit] elements within `root`.
 */
export function applyFitPass(root = document, enabled = true) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  const nodes = root.querySelectorAll("[data-autofit]");
  if (!nodes.length) return;

  nodes.forEach((el) => {
    const forceFit = el.getAttribute("data-fit-always") === "true";
    if (!enabled && !forceFit) {
      el.style.fontSize = "";
      el.style.letterSpacing = "";
      return;
    }
    if (!isElementVisible(el)) return;
    const mode = el.getAttribute("data-autofit") || "horizontal";
    const { minPx, maxPx } = computeDynamicBounds(el, mode);

    if (mode === "vertical") {
      fitVerticalSingle(el, minPx, maxPx);
    } else if (mode === "multiline") {
      fitMultilineBox(el, minPx, maxPx);
    } else {
      fitHorizontalSingle(el, minPx, maxPx);
    }
  });
}

let scheduledRafId = null;
let lastEnabledFlag = true;

/**
 * Schedules a smart auto-fit measurement pass on the next animation frame
 * (coalescing rapid consecutive renders cleanly).
 */
export function scheduleSmartTextFit(root = document, enabled = true) {
  const flag = Boolean(enabled);
  if (typeof requestAnimationFrame !== "function") {
    applyFitPass(root, flag);
    return;
  }

  if (root !== document) {
    requestAnimationFrame(() => applyFitPass(root, flag));
    return;
  }

  lastEnabledFlag = flag;
  if (scheduledRafId) {
    cancelAnimationFrame(scheduledRafId);
  }
  scheduledRafId = requestAnimationFrame(() => {
    scheduledRafId = null;
    applyFitPass(document, lastEnabledFlag);
  });
}

let resizeTimer = null;
let resizeBound = false;

export function bindSmartTextResizeListener(isEnabledFn) {
  if (resizeBound || typeof window === "undefined") return;
  resizeBound = true;

  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const enabled = typeof isEnabledFn === "function" ? Boolean(isEnabledFn()) : lastEnabledFlag;
      scheduleSmartTextFit(document, enabled);
    }, 90);
  };

  window.addEventListener("resize", onResize, { passive: true });
  window.addEventListener("orientationchange", onResize, { passive: true });
}
