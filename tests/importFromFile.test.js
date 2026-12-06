/** N10: importFromFile() always settles: cancel event, legacy focus fallback, and the success path. */
import { test, expect, describe, beforeEach, afterEach } from 'bun:test';
import { importFromFile } from '../js/ui/storage.js';

class FakeInput {
  constructor() { this.listeners = {}; this.files = null; this.clicked = false; this.type = ''; this.accept = ''; this.style = {}; }
  addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  click() { this.clicked = true; }
  fire(type) { for (const fn of [...(this.listeners[type] || [])]) fn({ type }); }
}

let created;
beforeEach(() => {
  created = [];
  globalThis.document = { body: { children: [], appendChild(c) { c.parentNode = this; this.children.push(c); }, removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; } }, createElement: (tag) => { const input = new FakeInput(); input.tag = tag; created.push(input); return input; } };
  globalThis.window = {
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); },
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); },
    fire(type) { for (const fn of [...(this.listeners[type] || [])]) fn({ type }); },
  };
});
afterEach(() => { delete globalThis.document; delete globalThis.window; });

describe('importFromFile settles on every picker outcome', () => {
  test('a cancel event with no change resolves null after the grace period', async () => {
    const p = importFromFile();
    const input = created[0];
    expect(input.clicked).toBe(true);
    input.fire('cancel');
    expect(await p).toBeNull();
  }, 5000);

  test('cancel then change with a file resolves the text', async () => {
    const p = importFromFile();
    const input = created[0];
    input.fire('cancel');
    await new Promise((r) => setTimeout(r, 100));
    input.files = [{ text: () => Promise.resolve('late') }];
    input.fire('change');
    expect(await p).toBe('late');
  });

  test('focus after blur, then change after 1 s, resolves the text', async () => {
    const p = importFromFile();
    const input = created[0];
    globalThis.window.fire('blur');
    globalThis.window.fire('focus');
    await new Promise((r) => setTimeout(r, 1000));
    input.files = [{ text: () => Promise.resolve('slow') }];
    input.fire('change');
    expect(await p).toBe('slow');
  });

  test('focus without a prior blur is ignored; input in body then removed on settle', async () => {
    const p = importFromFile();
    const input = created[0];
    expect(globalThis.document.body.children).toContain(input);
    expect(input.style.display).toBe('none');
    globalThis.window.fire('focus');
    input.files = [{ text: () => Promise.resolve('x') }];
    input.fire('change');
    expect(await p).toBe('x');
    expect(globalThis.document.body.children).not.toContain(input);
  });

  test('a change with no file resolves null', async () => {
    const p = importFromFile();
    created[0].files = [];
    created[0].fire('change');
    expect(await p).toBeNull();
  });

  test('a chosen file resolves its text', async () => {
    const p = importFromFile();
    created[0].files = [{ text: () => Promise.resolve('{"seed":1}') }];
    created[0].fire('change');
    expect(await p).toBe('{"seed":1}');
  });

  test('returning focus without a change resolves null (legacy picker fallback)', async () => {
    const p = importFromFile();
    globalThis.window.fire('blur');
    globalThis.window.fire('focus');
    expect(await p).toBeNull();
  }, 5000);

  test('focus after a selected file does not override the text', async () => {
    const p = importFromFile();
    const input = created[0];
    input.files = [{ text: () => Promise.resolve('text') }];
    input.fire('change');
    globalThis.window.fire('focus');
    expect(await p).toBe('text');
  });
});
