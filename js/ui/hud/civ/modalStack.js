/**
 * The full-screen modals, one open at a time. Each is
 * `{ el, open, close, toggle, render, isOpen, invalidate? }` and calls
 * `closeOthers(name)` when it opens.
 */

const MODAL_NAMES = Object.freeze(['tech', 'diplomacy', 'warStats', 'skirmish', 'objectives', 'victory']);

export function createModalStack() {
  const stack = {
    add(name, modal) {
      stack[name] = modal;
      return modal;
    },
    closeOthers(name) {
      for (const other of MODAL_NAMES) {
        if (other !== name) stack[other].close();
      }
    },
  };
  return stack;
}
