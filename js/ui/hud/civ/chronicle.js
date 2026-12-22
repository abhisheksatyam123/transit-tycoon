/** Chronicle ticker button and its popover log. */

import { playCivSfx } from '../../../audio/civSfx.js';

export function createChronicle(ctx) {

  let chronicleOpen = false;
  let lastChronicleSignature = '';

  const chronicleBtn = document.createElement('button');
  chronicleBtn.type = 'button';
  chronicleBtn.className = 'civ-rts-btn civ-chronicle-btn';
  chronicleBtn.dataset.action = 'chronicle';
  chronicleBtn.textContent = '📜 Chronicle';
  chronicleBtn.title = 'Toggle Civilization Chronicle Log';
  chronicleBtn.addEventListener('click', () => {
    playCivSfx('select');
    chronicleOpen = !chronicleOpen;
    chroniclePopover.hidden = !chronicleOpen;
    if (chronicleOpen) {
      lastChronicleSignature = '';
      renderChroniclePopover(ctx.game?.state);
    }
  });

  const chroniclePopover = document.createElement('div');
  chroniclePopover.className = 'civ-chronicle-popover';
  chroniclePopover.hidden = true;
  chroniclePopover.setAttribute('role', 'region');
  chroniclePopover.setAttribute('aria-label', 'Civilization Chronicle');

  const chronicleHead = document.createElement('div');
  chronicleHead.className = 'civ-chronicle-head';
  const chronicleTitle = document.createElement('span');
  chronicleTitle.textContent = '📜 Civilization Chronicle';
  const chronicleClose = document.createElement('button');
  chronicleClose.type = 'button';
  chronicleClose.className = 'civ-mini-btn';
  chronicleClose.textContent = '✕';
  chronicleClose.addEventListener('click', () => {
    chronicleOpen = false;
    chroniclePopover.hidden = true;
  });
  chronicleHead.append(chronicleTitle, chronicleClose);

  const chronicleList = document.createElement('div');
  chronicleList.className = 'civ-chronicle-list';
  chroniclePopover.append(chronicleHead, chronicleList);

  function readChronicleEntries(state) {
    const raw = state?.civRts?.chronicle ?? state?.civChronicle;
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      if (!item) continue;
      if (typeof item === 'string') {
        out.push({ text: item, tick: null });
      } else if (typeof item === 'object') {
        const text = item.text || item.message || item.title || item.summary || '';
        if (text) out.push({ text: String(text), tick: Number.isFinite(item.tick) ? item.tick : null });
      }
    }
    return out;
  }

  function renderChroniclePopover(state) {
    const entries = readChronicleEntries(state);
    const latest = entries.length > 0 ? entries[entries.length - 1] : null;
    if (latest) {
      const shortTxt = latest.text.length > 34 ? latest.text.slice(0, 31) + '…' : latest.text;
      chronicleBtn.textContent = `📜 ${shortTxt}`;
      chronicleBtn.title = `Latest: ${latest.text} (Click to toggle Chronicle)`;
    } else {
      chronicleBtn.textContent = '📜 Chronicle';
      chronicleBtn.title = 'Toggle Civilization Chronicle Log';
    }

    if (!chronicleOpen) return;
    const sig = JSON.stringify(entries.slice(-15));
    if (sig === lastChronicleSignature) return;
    lastChronicleSignature = sig;

    chronicleList.replaceChildren();
    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'civ-chronicle-empty';
      empty.textContent = 'No chronicle events recorded yet.';
      chronicleList.appendChild(empty);
      return;
    }
    const recent = entries.slice(-15).reverse();
    for (let i = 0; i < recent.length; i++) {
      const e = recent[i];
      const row = document.createElement('div');
      row.className = 'civ-chronicle-row';
      row.textContent = e.tick != null ? `[T${e.tick}] ${e.text}` : e.text;
      chronicleList.appendChild(row);
    }
  }

  return {
    button: chronicleBtn,
    popover: chroniclePopover,
    render: renderChroniclePopover,
    isOpen: () => chronicleOpen,
    close() { chronicleOpen = false; chroniclePopover.hidden = true; },
  };
}
