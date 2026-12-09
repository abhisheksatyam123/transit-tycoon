/**
 * Polite screen-reader live region (visually hidden) for transient announcements:
 * the selected build tool and new news ticker items.
 */
let node = null;
let lastMsg = '';
let toggleZwsp = false;

/**
 * Announce a short message to assistive technology without moving focus.
 * Alternates a trailing zero-width space on identical consecutive messages so
 * screen readers re-announce repeated strings.
 * @param {string} msg
 */
export function announce(msg) {
  if (!node) {
    node = document.createElement('div');
    node.id = 'sr-live';
    node.className = 'sr-only';
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('role', 'status');
    document.body.appendChild(node);
  }
  const text = String(msg ?? '');
  if (text === lastMsg && text !== '') {
    toggleZwsp = !toggleZwsp;
    node.textContent = toggleZwsp ? text + '\u200B' : text;
  } else {
    lastMsg = text;
    toggleZwsp = false;
    node.textContent = text;
  }
}
