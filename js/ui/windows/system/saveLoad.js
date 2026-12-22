/**
 * Save / Load windows: localStorage slots 1-3 (+ autosave when loading), JSON export/import.
 */
import { el, setText } from '../../core/dom.js';
import { saveToSlotAsync, readSlot, slotPresence, deleteSlot, exportToFile, importFromFile } from '../../core/save/storage.js';
import { unlockAutosaveSlot } from '../../core/save/autosaveGuard.js';
import { date, money } from '../../core/format.js';
import { AUTOSAVE_SLOTS, autosaveLabel } from '../../prefs/autosavePrefs.js';
import { runWithLoading } from '../../core/loading.js';
import { confirmDiscardGame, confirmOverwriteSlot } from '../../core/save/discardGuard.js';

const SLOTS = ['1', '2', '3'];
const STORAGE_TIGHT_CHARS = 2 * 1024 * 1024;

function describePresence(presence) {
  if (!presence || presence.state === 'empty') return 'Empty';
  if (presence.state === 'corrupt' || presence.state === 'meta-only') {
    return 'Corrupt save — delete it or save over it';
  }
  const m = presence.meta;
  if (!m) return 'Saved game';
  const when = new Date(m.savedAt).toLocaleString();
  return `${date(m.date)} · ${money(m.money)} · saved ${when}`;
}

/**
 * Description of a slot's contents.
 * @param {string} slot
 * @returns {string}
 */
function describe(slot) {
  return describePresence(slotPresence(slot));
}

function estimateSaveStorageChars() {
  let total = 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    for (const slot of ['autosave', ...AUTOSAVE_SLOTS, ...SLOTS]) {
      const v = localStorage.getItem('tt.save.' + slot);
      if (v) total += v.length;
    }
  } catch { /* ignore */ }
  return total;
}

function slotDisplayLabel(slot) {
  if (slot === 'autosave') return 'Autosave';
  if (AUTOSAVE_SLOTS.includes(slot)) return autosaveLabel(slot);
  return `Slot ${slot}`;
}

/**
 * OpenTTD SaveLoadWindow: the game is paused while the save/load dialog is open (PauseMode::SaveLoad) and
 * resumes at the previous speed when it closes (unless the player changed the speed meanwhile).
 * @param {import('../../core/app.js').App} app
 */
function pauseWhileOpen(app) {
  let resume = 0;
  return {
    pause() { if (app.speed > 0) { resume = app.speed; app.setSpeed(0); } },
    onClose() { if (resume && app.speed === 0) app.setSpeed(resume); resume = 0; },
  };
}

/**
 * @param {import('../../core/app.js').App} app
 */
export function openSave(app) {
  const p = pauseWhileOpen(app);
  return app.wm.open('save', {
    title: 'Save Game',
    width: 400,
    onClose: p.onClose,
    build(body) {
      p.pause();
      let saving = false;

      const cleanupWrap = el('div', {
        style: {
          display: 'none',
          marginTop: '8px',
          paddingTop: '8px',
          borderTop: '1px solid var(--border-strong, #464037)',
        },
      });
      const cleanupTitle = el('div.small.muted', {
        text: 'Storage cleanup — delete old autosaves to free browser storage:',
        style: { marginBottom: '6px' },
      });
      const cleanupList = el('div');
      cleanupWrap.append(cleanupTitle, cleanupList);

      const refreshCleanup = (forceShow = false) => {
        const autoSlots = ['autosave', ...AUTOSAVE_SLOTS];
        const rows = [];
        let hasCorruptAuto = false;
        for (const slot of autoSlots) {
          const presence = slotPresence(slot);
          if (presence.state === 'empty') continue;
          if (presence.state === 'corrupt' || presence.state === 'meta-only') hasCorruptAuto = true;
          const desc = el('span.muted.small', { text: `${slotDisplayLabel(slot)}: ${describePresence(presence)}` });
          const delAuto = el('button.btn.sm', {
            type: 'button',
            text: 'Delete',
            title: `Delete ${slotDisplayLabel(slot)}`,
            onclick: () => {
              if (!confirm(`Delete ${slotDisplayLabel(slot)}?`)) return;
              deleteSlot(slot);
              refreshCleanup(cleanupWrap.style.display !== 'none');
            },
          });
          rows.push(el('div.slot-row', null, delAuto, desc));
        }
        cleanupList.replaceChildren(...rows);
        const tight = forceShow || hasCorruptAuto || estimateSaveStorageChars() >= STORAGE_TIGHT_CHARS;
        cleanupWrap.style.display = tight && rows.length > 0 ? '' : 'none';
      };

      SLOTS.forEach((slot) => {
        const presence0 = slotPresence(slot);
        const d = el('span.muted.small', { text: describePresence(presence0) });
        const del = el('button.btn', {
          type: 'button',
          text: 'Delete',
          disabled: presence0.state === 'empty',
          title: 'Delete this save slot',
          onclick: () => {
            if (slotPresence(slot).state === 'empty') return;
            if (!confirm(`Delete save slot ${slot}?`)) return;
            deleteSlot(slot);
            setText(d, describe(slot));
            del.disabled = true;
          },
        });
        const save = el('button.btn', {
          type: 'button',
          text: `Slot ${slot}`,
          onclick: async () => {
            if (saving) return;
            const cur = slotPresence(slot);
            if (cur.state !== 'empty' && !confirmOverwriteSlot(slot)) return;
            saving = true;
            save.disabled = true;
            setText(d, 'Saving…');
            try {
              const r = await runWithLoading(`Saving to slot ${slot}…`, () => saveToSlotAsync(slot, app.game));
              if (app.exec(r, { quiet: true, sound: 'click' })) {
                unlockAutosaveSlot(); // an explicit manual save is allowed to re-enable autosave writes
                app.toast(`Saved to slot ${slot}`, 'good');
                app.wm.close('save'); // OpenTTD closes the save dialog after a successful save
                return;
              }
              if (r && r.quota) {
                refreshCleanup(true);
              }
            } finally {
              saving = false;
              save.disabled = false;
              const p2 = slotPresence(slot);
              del.disabled = p2.state === 'empty';
              setText(d, describePresence(p2));
            }
          },
        });
        body.appendChild(el('div.slot-row', null, save, del, d));
      });

      const exportBtn = el('button.btn', {
        type: 'button',
        text: 'Export JSON file',
        onclick: async () => {
          const res = await exportToFile(app.game);
          if (res && res.ok === false) app.toast?.(res.error || 'Export failed', 'error');
        },
      });
      const manageAutosavesBtn = el('button.btn', {
        type: 'button',
        text: 'Manage autosaves',
        onclick: () => {
          const showing = cleanupWrap.style.display !== 'none';
          if (showing) cleanupWrap.style.display = 'none';
          else refreshCleanup(true);
        },
      });
      body.appendChild(el('div.btn-row', null, exportBtn, manageAutosavesBtn));
      refreshCleanup(false);
      body.appendChild(cleanupWrap);
    },
  });
}

/**
 * @param {import('../../core/app.js').App} app
 */
export function openLoad(app) {
  const p = pauseWhileOpen(app);
  return app.wm.open('load', {
    title: 'Load Game',
    width: 380,
    onClose: p.onClose,
    build(body, win) {
      p.pause();
      for (const slot of ['autosave', ...AUTOSAVE_SLOTS, ...SLOTS]) {
        // cheap presence check only: decoding every payload here blocks the main thread on large saves
        const presence = slotPresence(slot);
        const corrupt = presence.state === 'meta-only' || presence.state === 'corrupt';
        const isManual = SLOTS.includes(slot);
        const text = slotDisplayLabel(slot);
        const load = el('button.btn', { type: 'button', text, disabled: presence.state === 'empty', onclick: async () => {
          if (!confirmDiscardGame(app.game)) return;
          // read fresh: an autosave may have been written after this window opened (pause saves run in idle time)
          const fresh = readSlot(slot);
          if (fresh.status !== 'ok') {
            // meta exists or payload is unreadable: say so instead of doing nothing
            const label = slot === 'autosave' ? 'Autosave' : `Save slot ${slot}`;
            app.toast(`${label} is corrupt`, 'error', true);
            return;
          }
          if (await app.loadFromString(fresh.data)) win.close();
        } });
        const desc = el('span.muted.small', { text: describePresence(presence) });
        const row = el('div.slot-row', null, load);
        if (isManual || corrupt) { // a corrupt autosave/ring slot can be cleared too (it would otherwise repeat each boot)
          const del = el('button.btn', { type: 'button', text: 'Delete', disabled: presence.state === 'empty', title: 'Delete this save slot', onclick: () => {
            if (slotPresence(slot).state === 'empty') return;
            if (!confirm(`Delete save slot ${slot}?`)) return;
            deleteSlot(slot);
            load.disabled = true;
            del.disabled = true;
            setText(desc, describe(slot));
          } });
          row.appendChild(del);
        }
        row.appendChild(desc);
        body.appendChild(row);
      }
      body.appendChild(el('div.btn-row', null, el('button.btn', { type: 'button', text: 'Import JSON file…', onclick: async () => {
        if (!confirmDiscardGame(app.game)) return;
        const text = await importFromFile();
        if (text == null) return; // picker cancelled: stay silent
        if (await runWithLoading('Loading save…', () => app.loadFromString(text))) win.close();
      } })));
    },
  });
}
