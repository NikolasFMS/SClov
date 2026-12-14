/**
 * Card Loupe Inspector Modal Controller
 * Displays any card enlarged with all 4 words upright & auto-fitted,
 * plus live 90° rotation, quick slot placement (in Team mode), and return-to-tray.
 */
import { state, getT } from "../state.js";
import { renderInspectorCardHtml, escapeHtml } from "./cardRenderer.js";
import { scheduleSmartTextFit } from "../utils/textFit.js";
import { sounds } from "../audio.js";
import { haptics } from "../haptics.js";

let currentSession = null;

function resolveCardEntry(cardId, context) {
  const round = state.activeRound;
  if (!round || !cardId) return null;

  if (context === "leader") {
    for (let i = 0; i < 4; i++) {
      const slot = round.secretBoard?.[i];
      if (slot && slot.card && slot.card.id === cardId) {
        return { card: slot.card, rotation: slot.rotation, isLocked: false, inTray: false, slotIndex: i };
      }
    }
    return null;
  }

  if (context === "team") {
    for (let i = 0; i < 4; i++) {
      const slot = round.teamBoard?.[i];
      if (slot && slot.card && slot.card.id === cardId) {
        return {
          card: slot.card,
          rotation: slot.rotation,
          isLocked: Boolean(slot.isLocked),
          inTray: false,
          slotIndex: i
        };
      }
    }
    const trayItem = (round.trayCards || []).find((tc) => tc && tc.card && tc.card.id === cardId);
    if (trayItem) {
      return { card: trayItem.card, rotation: trayItem.rotation, isLocked: false, inTray: true, slotIndex: null };
    }
    return null;
  }

  if (context === "summary") {
    const boards = [round.secretBoard, round.teamBoard];
    for (const board of boards) {
      if (!Array.isArray(board)) continue;
      for (let i = 0; i < 4; i++) {
        const slot = board[i];
        if (slot && slot.card && slot.card.id === cardId) {
          return { card: slot.card, rotation: slot.rotation, isLocked: true, inTray: false, slotIndex: i };
        }
      }
    }
    const fakeList = Array.isArray(round.fakeCards) ? round.fakeCards : round.fakeCard ? [round.fakeCard] : [];
    const fake = fakeList.find((fc) => fc && fc.id === cardId);
    if (fake) {
      return { card: fake, rotation: 0, isLocked: true, inTray: false, slotIndex: null };
    }
  }

  return null;
}

export function isCardInspectorOpen() {
  const modal = document.getElementById("modalCardInspector");
  return Boolean(modal && modal.classList.contains("active"));
}

export function closeCardInspector() {
  const modal = document.getElementById("modalCardInspector");
  if (modal) modal.classList.remove("active");
  currentSession = null;
}

export function renderCardInspector() {
  if (!currentSession) return;
  const t = getT();
  const modal = document.getElementById("modalCardInspector");
  const stageEl = document.getElementById("inspectorCardStage");
  const slotPickerEl = document.getElementById("inspectorSlotPicker");
  const slotsGridEl = document.getElementById("inspectorSlotsGrid");
  const lockedNoteEl = document.getElementById("inspectorLockedNote");
  const btnRotate = document.getElementById("btnInspectorRotate");
  const btnReturn = document.getElementById("btnInspectorReturnTray");
  const footerEl = document.getElementById("inspectorFooterActions");

  const entry = resolveCardEntry(currentSession.cardId, currentSession.context);
  if (!entry) {
    closeCardInspector();
    return;
  }

  const titleEl = document.getElementById("txtInspectorTitle");
  if (titleEl) titleEl.textContent = t.inspectorTitle;
  const placeLabelEl = document.getElementById("txtInspectorPlaceInto");
  if (placeLabelEl) placeLabelEl.textContent = t.inspectorPlaceIntoLabel;
  const rotLabelEl = document.getElementById("txtInspectorRotate");
  if (rotLabelEl) rotLabelEl.textContent = t.inspectorRotateBtn;
  const retLabelEl = document.getElementById("txtInspectorReturnTray");
  if (retLabelEl) retLabelEl.textContent = t.inspectorReturnTrayBtn;

  const canRotate = currentSession.context !== "summary" && !entry.isLocked;
  const canReturn = currentSession.context === "team" && !entry.inTray && !entry.isLocked;
  const canPlaceSlots = currentSession.context === "team" && entry.inTray;

  const shouldAnimateRotate = Boolean(currentSession._justRotated);
  currentSession._justRotated = false;

  if (stageEl) {
    stageEl.innerHTML = renderInspectorCardHtml(entry.card, entry.rotation, state.lang, {
      canRotate,
      isLocked: entry.isLocked,
      justRotated: shouldAnimateRotate
    });
  }

  if (lockedNoteEl) {
    if (currentSession.context === "team" && entry.isLocked) {
      lockedNoteEl.textContent = t.inspectorLockedNote;
      lockedNoteEl.style.display = "block";
    } else {
      lockedNoteEl.style.display = "none";
    }
  }

  if (slotPickerEl && slotsGridEl) {
    if (canPlaceSlots && state.activeRound) {
      slotPickerEl.style.display = "flex";
      const teamBoard = state.activeRound.teamBoard || [null, null, null, null];
      slotsGridEl.innerHTML = [0, 1, 2, 3]
        .map((idx) => {
          const existing = teamBoard[idx];
          const locked = Boolean(existing && existing.isLocked);
          const occupied = Boolean(existing && existing.card);
          const cls = ["btn-inspector-slot"];
          if (locked) cls.push("is-locked");
          else if (occupied) cls.push("is-occupied");
          return `
            <button type="button" class="${cls.join(" ")}" data-inspector-slot="${idx}" ${locked ? "disabled" : ""}>
              <span>${escapeHtml(t.inspectorSlotBtn(idx + 1))}</span>
              ${locked ? '<span class="slot-state-mark">✓</span>' : occupied ? '<span class="slot-state-mark">⇄</span>' : ""}
            </button>
          `;
        })
        .join("");
    } else {
      slotPickerEl.style.display = "none";
    }
  }

  if (btnRotate) {
    btnRotate.style.display = canRotate ? "inline-flex" : "none";
  }
  if (btnReturn) {
    btnReturn.style.display = canReturn ? "inline-flex" : "none";
  }
  if (footerEl) {
    footerEl.style.display = canRotate || canReturn ? "flex" : "none";
  }

  if (modal) {
    // Always fit all 4 words inside the inspector card so nothing truncates
    scheduleSmartTextFit(modal, true);
  }
}

export function openCardInspector(session) {
  if (!session || !session.cardId) return;
  const entry = resolveCardEntry(session.cardId, session.context);
  if (!entry) return;

  sounds.tap();
  haptics.tap();

  currentSession = { ...session, _justRotated: false };
  const modal = document.getElementById("modalCardInspector");
  if (modal) modal.classList.add("active");
  renderCardInspector();
}

let inspectorBound = false;

export function bindCardInspectorEvents() {
  if (inspectorBound) return;
  inspectorBound = true;

  const modal = document.getElementById("modalCardInspector");
  const stageEl = document.getElementById("inspectorCardStage");
  const btnClose = document.getElementById("btnCloseCardInspector");
  const btnRotate = document.getElementById("btnInspectorRotate");
  const btnReturn = document.getElementById("btnInspectorReturnTray");
  const slotsGrid = document.getElementById("inspectorSlotsGrid");

  const handleClose = () => {
    sounds.tap();
    haptics.tap();
    closeCardInspector();
  };

  const triggerRotate = () => {
    if (!currentSession) return;
    currentSession._justRotated = true;
    if (typeof currentSession.onRotate === "function") {
      currentSession.onRotate(currentSession.cardId);
    }
    renderCardInspector();
  };

  if (btnClose) btnClose.addEventListener("click", handleClose);
  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) handleClose();
    });
  }

  if (btnRotate) {
    btnRotate.addEventListener("click", triggerRotate);
  }

  if (stageEl) {
    stageEl.addEventListener("click", (e) => {
      const rotBtn = e.target.closest('[data-action="inspector-rotate"]');
      if (rotBtn) {
        triggerRotate();
      }
    });
  }

  if (btnReturn) {
    btnReturn.addEventListener("click", () => {
      if (!currentSession) return;
      const entry = resolveCardEntry(currentSession.cardId, currentSession.context);
      const cb = currentSession.onReturnToTray;
      const cardId = currentSession.cardId;
      closeCardInspector();
      if (entry && entry.slotIndex !== null && typeof cb === "function") {
        cb(entry.slotIndex, cardId);
      }
    });
  }

  if (slotsGrid) {
    slotsGrid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-inspector-slot]");
      if (!btn || btn.disabled || !currentSession) return;
      const slotIdx = parseInt(btn.getAttribute("data-inspector-slot"), 10);
      if (Number.isNaN(slotIdx)) return;
      const cb = currentSession.onPlaceIntoSlot;
      const cardId = currentSession.cardId;
      closeCardInspector();
      if (typeof cb === "function") {
        cb(cardId, slotIdx);
      }
    });
  }
}
