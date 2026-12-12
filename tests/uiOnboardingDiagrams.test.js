/**
 * Tests for Track 1 onboarding SVG schematics and Quick-Start step thumbnails:
 *  - helpDiagramSvg (first_route, city_loop, republic_day1, nation_day1)
 *  - quickStartStepSvg ('first_income' fix + Republic/Nation thumbnails)
 *  - .ui-diagram-card embedding in Help and Getting Started windows
 */
import { describe, test, expect } from 'bun:test';
import { helpDiagramSvg, quickStartStepSvg } from '../js/ui/illustrations.js';
import { openHelp } from '../js/ui/windows/help.js';
import { openGettingStarted } from '../js/ui/windows/gettingStarted.js';
import {
  QUICK_START_STEPS,
  REPUBLIC_QUICK_START_STEPS,
  NATION_QUICK_START_STEPS,
} from '../js/ui/quickStartGuide.js';

function makeMockEl(tag = 'div') {
  const children = [];
  const attrs = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    children,
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener() {},
    appendChild(ch) {
      if (ch && typeof ch === 'object') children.push(ch);
      return ch;
    },
    append(...items) {
      for (const it of items) node.appendChild(it);
    },
  });
  return node;
}

function findAll(root, predicate, acc = []) {
  if (!root || typeof root !== 'object') return acc;
  if (predicate(root)) acc.push(root);
  if (Array.isArray(root.children)) {
    for (const ch of root.children) findAll(ch, predicate, acc);
  }
  return acc;
}

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  class MockNode {}
  globalThis.Node = MockNode;
  globalThis.document = {
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

describe('helpDiagramSvg onboarding schematics', () => {
  const expectedKinds = [
    ['first_route', ['Coal Mine', 'blue catchment', 'Station A', 'Depot exit', 'Station B', 'Power Plant', '$']],
    ['city_loop', ['Transport + Civic', 'Happiness', 'R/C/I Demand', 'Town Growth']],
    ['republic_day1', ['Border Customs', 'Construction Office', 'Housing + Utilities']],
    ['nation_day1', ['Deposits', 'Extractors + Shelter', 'Elder Circle', 'Era Up']],
  ];

  for (const [kind, labels] of expectedKinds) {
    test(`renders crisp 340x86 SVG schematic for '${kind}'`, () => {
      const svg = helpDiagramSvg(kind);
      expect(typeof svg).toBe('string');
      expect(svg.startsWith('<svg ')).toBe(true);
      expect(svg.trim().endsWith('</svg>')).toBe(true);
      expect(svg).toContain('viewBox="0 0 340 86"');
      expect(svg).toContain(`data-diagram="${kind}"`);
      expect(svg).toContain('aria-hidden="true"');
      for (const label of labels) {
        expect(svg).toContain(label);
      }
    });
  }

  test('falls back cleanly to valid SVG for unknown kind', () => {
    const svg = helpDiagramSvg('unknown_kind');
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.trim().endsWith('</svg>')).toBe(true);
    expect(svg).toContain('viewBox="0 0 340 86"');
  });
});

describe('quickStartStepSvg thumbnails', () => {
  test('first_income matches earn_income and does not fall back to ⌘K', () => {
    const firstIncome = quickStartStepSvg('first_income');
    const earnIncome = quickStartStepSvg('earn_income');
    const fallback = quickStartStepSvg('open_palette');

    expect(firstIncome).toBe(earnIncome);
    expect(firstIncome).toContain('>$<');
    expect(firstIncome).not.toContain('⌘K');
    expect(fallback).toContain('⌘K');
  });

  test('renders dedicated non-fallback SVGs for Republic and Nation steps', () => {
    const ids = ['rep_customs', 'rep_utilities', 'nat_deposits', 'nat_research', 'rep_deposits_trade'];
    const rendered = new Set();
    for (const id of ids) {
      const svg = quickStartStepSvg(id);
      expect(svg.startsWith('<svg ')).toBe(true);
      expect(svg.trim().endsWith('</svg>')).toBe(true);
      expect(svg).toContain('viewBox="0 0 36 24"');
      expect(svg).not.toContain('⌘K');
      rendered.add(svg);
    }
    expect(rendered.size).toBe(ids.length);
  });

  test('quickStartGuide step lists reference dedicated icons', () => {
    const classicIncome = QUICK_START_STEPS.find((s) => s.id === 'first_income');
    expect(classicIncome).toBeTruthy();
    expect(quickStartStepSvg(classicIncome.svgId || classicIncome.id)).not.toContain('⌘K');

    const repById = Object.fromEntries(REPUBLIC_QUICK_START_STEPS.map((s) => [s.id, s.svgId]));
    expect(repById.rep_connect_customs).toBe('rep_customs');
    expect(repById.rep_starter_utilities).toBe('rep_utilities');
    expect(repById.rep_deposits_trade).toBe('rep_deposits_trade');

    const natById = Object.fromEntries(NATION_QUICK_START_STEPS.map((s) => [s.id, s.svgId]));
    expect(natById.nat_deposits).toBe('nat_deposits');
    expect(natById.nat_research).toBe('nat_research');
  });
});

describe('Help & Getting Started diagram embedding', () => {
  test('openHelp embeds .ui-diagram-card schematics for all four sections', () => {
    withMockDom(() => {
      let bodyEl = null;
      const app = {
        wm: {
          open(_id, opts) {
            bodyEl = makeMockEl('div');
            opts.build(bodyEl);
            return { body: bodyEl };
          },
        },
        open() {},
      };
      openHelp(app);
      const cards = findAll(bodyEl, (n) => typeof n.className === 'string' && n.className.split(/\s+/).includes('ui-diagram-card'));
      expect(cards).toHaveLength(4);
      const boxes = findAll(bodyEl, (n) => typeof n.className === 'string' && n.className.split(/\s+/).includes('ui-diagram-box'));
      const html = boxes.map((b) => b.innerHTML).join('\n');
      expect(html).toContain('data-diagram="first_route"');
      expect(html).toContain('data-diagram="city_loop"');
      expect(html).toContain('data-diagram="republic_day1"');
      expect(html).toContain('data-diagram="nation_day1"');
    });
  });

  test('openGettingStarted embeds the mode-appropriate .ui-diagram-card schematic', () => {
    withMockDom(() => {
      const renderForState = (state) => {
        let bodyEl = null;
        const app = {
          game: { state },
          wm: {
            open(_id, opts) {
              bodyEl = makeMockEl('div');
              opts.build(bodyEl);
              return { body: bodyEl };
            },
            close() {},
          },
          open() {},
          setTool() {},
          toast() {},
        };
        openGettingStarted(app);
        const boxes = findAll(bodyEl, (n) => typeof n.className === 'string' && n.className.split(/\s+/).includes('ui-diagram-box'));
        return boxes.map((b) => b.innerHTML).join('\n');
      };

      expect(renderForState({})).toContain('data-diagram="first_route"');
      expect(renderForState({ settings: { republicMode: true } })).toContain('data-diagram="republic_day1"');
      expect(renderForState({ nation: { enabled: true } })).toContain('data-diagram="nation_day1"');
    });
  });
});
