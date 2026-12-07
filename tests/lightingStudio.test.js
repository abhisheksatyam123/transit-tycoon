/**
 * Tests for the Railhead Dispatch Lighting & Color Grading Studio Window
 * (`js/ui/windows/lightingStudio.js`).
 */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import {
  LIGHTING_PRESETS,
  formatClockHour,
  openLightingStudio,
} from '../js/ui/windows/lightingStudio.js';

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this._classes = new Set();
    this._text = '';
    this._listeners = {};
    this.disabled = false;
    this.value = '';
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      contains: (c) => this._classes.has(c),
      toggle: (c, on) => {
        const v = on === undefined ? !this._classes.has(c) : !!on;
        if (v) this._classes.add(c);
        else this._classes.delete(c);
        return v;
      },
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
  }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text;
  }
  set textContent(v) {
    this._text = String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'value') this.value = String(v);
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(c) { return this.insertBefore(c, null); }
  append(...nodes) {
    for (const n of nodes) {
      if (n instanceof FakeNode) this.appendChild(n);
      else if (n !== null && n !== undefined) {
        const t = new FakeNode('#TEXT');
        t._text = String(n);
        this.appendChild(t);
      }
    }
  }
  insertBefore(c, ref) {
    if (c.parentNode) c.remove();
    c.parentNode = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, c);
    else this.children.push(c);
    return c;
  }
  removeChild(c) {
    const idx = this.children.indexOf(c);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      c.parentNode = null;
    }
    return c;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  click() {
    if (this.disabled) return;
    for (const fn of this._listeners.click || []) fn({ detail: 1, target: this });
  }
  dispatchInput(nextValue) {
    this.value = String(nextValue);
    this.attrs.value = String(nextValue);
    for (const fn of this._listeners.input || []) fn({ target: this });
  }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this);
    for (const c of this.children) c.findAll(pred, out);
    return out;
  }
}

let origDocument;
let origNode;

beforeEach(() => {
  origDocument = globalThis.document;
  origNode = globalThis.Node;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: (tag) => new FakeNode(tag),
    createTextNode: (text) => {
      const n = new FakeNode('#TEXT');
      n._text = String(text);
      return n;
    },
  };
});

afterEach(() => {
  globalThis.document = origDocument;
  globalThis.Node = origNode;
});

function mountLightingStudio(rendererOverrides = {}, opts = {}) {
  let openedId = null;
  let openedOpts = null;
  const body = new FakeNode('div');
  const app = {
    wm: {
      open(id, windowOpts) {
        openedId = id;
        openedOpts = windowOpts;
        const refresh = windowOpts.build(body);
        return { id, opts: windowOpts, body, refresh };
      },
    },
    renderer: {
      overlay: {
        colorGradeEnabled: true,
        timeOfDayOverride: null,
        ...(rendererOverrides.overlay || {}),
      },
      colorGrade: rendererOverrides.colorGrade || null,
      dirty: false,
    },
  };
  const win = openLightingStudio(app, opts);
  return { app, win, body, openedId, openedOpts };
}

describe('formatClockHour', () => {
  test('formats 0, 5.5, 17.75, and 24 cleanly as HH:MM', () => {
    expect(formatClockHour(0)).toBe('00:00');
    expect(formatClockHour(5.5)).toBe('05:30');
    expect(formatClockHour(17.75)).toBe('17:45');
    expect(formatClockHour(24)).toBe('00:00');
  });

  test('handles wrap-around, near-midnight rounding, and non-finite inputs', () => {
    expect(formatClockHour(17.5)).toBe('17:30');
    expect(formatClockHour(23.999)).toBe('00:00');
    expect(formatClockHour(-1)).toBe('23:00');
    expect(formatClockHour(Number.NaN)).toBe('00:00');
  });
});

describe('openLightingStudio (Railhead Dispatch Lighting & Color Grading Studio)', () => {
  test('opens draggable window lightingStudio with expected title, width, and 7 presets', () => {
    const { openedId, openedOpts, body } = mountLightingStudio();

    expect(openedId).toBe('lightingStudio');
    expect(openedOpts.title).toBe('Atmosphere & Color Grade');
    expect(openedOpts.width).toBe(440);

    expect(LIGHTING_PRESETS.map((p) => p.id)).toEqual([
      'auto',
      'dawn',
      'morning',
      'midday',
      'golden_hour',
      'blue_hour',
      'deep_night',
    ]);
    expect(LIGHTING_PRESETS[0].hour).toBeNull();
    expect(LIGHTING_PRESETS[0].note).toBe('24h Cycle');

    const presetBtns = body.findAll((n) => n.tagName === 'BUTTON' && n.dataset.presetId);
    expect(presetBtns.map((b) => b.dataset.presetId)).toEqual(LIGHTING_PRESETS.map((p) => p.id));
  });

  test('toggles app.renderer.overlay.colorGradeEnabled and marks renderer dirty', () => {
    const { app, body } = mountLightingStudio();

    const toggleBtn = body.findAll((n) => n.dataset.action === 'toggle-color-grade')[0];
    expect(Boolean(toggleBtn)).toBe(true);
    expect(app.renderer.overlay.colorGradeEnabled).toBe(true);
    expect(toggleBtn.textContent).toContain('ON');

    toggleBtn.click();
    expect(app.renderer.overlay.colorGradeEnabled).toBe(false);
    expect(app.renderer.dirty).toBe(true);
    expect(toggleBtn.textContent).toContain('OFF');

    app.renderer.dirty = false;
    toggleBtn.click();
    expect(app.renderer.overlay.colorGradeEnabled).toBe(true);
    expect(app.renderer.dirty).toBe(true);
    expect(toggleBtn.textContent).toContain('ON');
  });

  test('sets timeOfDayOverride when clicking mood presets and resets to null on Auto', () => {
    const { app, body } = mountLightingStudio();

    const goldenBtn = body.findAll((n) => n.dataset.presetId === 'golden_hour')[0];
    const nightBtn = body.findAll((n) => n.dataset.presetId === 'deep_night')[0];
    const autoBtn = body.findAll((n) => n.dataset.presetId === 'auto')[0];
    const clockReadout = body.findAll((n) => n.dataset.role === 'clock-readout')[0];
    const emissiveReadout = body.findAll((n) => n.dataset.role === 'emissive-readout')[0];

    expect(autoBtn.dataset.active).toBe('true');

    goldenBtn.click();
    expect(app.renderer.overlay.timeOfDayOverride).toBe(17.5);
    expect(app.renderer.dirty).toBe(true);
    expect(goldenBtn.dataset.active).toBe('true');
    expect(autoBtn.dataset.active).toBe('false');
    expect(clockReadout.textContent).toBe('17:30');
    expect(emissiveReadout.textContent).toContain('%');

    nightBtn.click();
    expect(app.renderer.overlay.timeOfDayOverride).toBe(0.5);
    expect(nightBtn.dataset.active).toBe('true');
    expect(clockReadout.textContent).toBe('00:30');
    expect(emissiveReadout.textContent).toContain('99%');

    autoBtn.click();
    expect(app.renderer.overlay.timeOfDayOverride).toBeNull();
    expect(autoBtn.dataset.active).toBe('true');
    expect(nightBtn.dataset.active).toBe('false');
  });

  test('scrubbing the 24-hour clock updates timeOfDayOverride and formatted readout', () => {
    const { app, body } = mountLightingStudio();

    const slider = body.findAll((n) => n.dataset.role === 'clock-scrubber')[0];
    const clockReadout = body.findAll((n) => n.dataset.role === 'clock-readout')[0];
    expect(Boolean(slider)).toBe(true);

    slider.dispatchInput(5.5);
    expect(app.renderer.overlay.timeOfDayOverride).toBe(5.5);
    expect(app.renderer.dirty).toBe(true);
    expect(clockReadout.textContent).toBe('05:30');
  });

  test('renders the 4-swatch Bucci split-tone harmony strip and honors custom sampleGradeFn', () => {
    const customGradeFn = (hour) => ({
      hour,
      moodLabel: 'Custom Golden',
      coolShadow: '#2b3248',
      neutralBase: '#817368',
      warmKeyLight: '#eb9a3e',
      contextualWhite: '#fae3bc',
      emissiveStrength: 0.62,
    });

    const { body } = mountLightingStudio(
      { overlay: { timeOfDayOverride: 17.5 } },
      { sampleGradeFn: customGradeFn },
    );

    const strip = body.findAll((n) => n.dataset.role === 'swatch-strip')[0];
    expect(Boolean(strip)).toBe(true);

    const swatches = strip.findAll((n) => n.dataset.swatchRole);
    expect(swatches.length).toBe(4);
    expect(swatches.map((s) => s.dataset.swatchRole)).toEqual([
      'coolShadow',
      'neutralBase',
      'warmKeyLight',
      'contextualWhite',
    ]);

    expect(strip.textContent).toContain('Cool Shadow');
    expect(strip.textContent).toContain('Neutral Base');
    expect(strip.textContent).toContain('Warm Key Light');
    expect(strip.textContent).toContain('Contextual White');
    expect(strip.textContent).toContain('#2B3248');
    expect(strip.textContent).toContain('#EB9A3E');

    const emissiveReadout = body.findAll((n) => n.dataset.role === 'emissive-readout')[0];
    expect(emissiveReadout.textContent).toContain('62%');
  });

  test('adheres strictly to Railhead Dispatch styling (zero neon cyan, zero backdrop-filter)', () => {
    const { body } = mountLightingStudio();
    const allNodes = body.findAll(() => true);
    const root = body.findAll((n) => n.dataset.window === 'lightingStudio')[0];

    expect(root.style.background).toBe('#1c1a17');
    expect(root.style.color).toBe('#f3ede0');

    const forbiddenCyan = /(#00ffff|#0ff\b|#00e5ff|#38bdf8|\bcyan\b)/i;
    for (const node of allNodes) {
      for (const [prop, val] of Object.entries(node.style || {})) {
        const propLower = String(prop).toLowerCase();
        expect(propLower).not.toContain('backdrop');
        expect(String(val)).not.toMatch(forbiddenCyan);
      }
    }
  });
});
