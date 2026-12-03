/* Small icons on common buttons, chosen from the label. A button that already has an icon, or is only an icon, is left alone.
   The icons are decoration: the label still says everything, so they are hidden from screen readers. */
const ICONS = {
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
  share: 'M12 15V4 M7 8l5-5 5 5 M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5',
  plus: 'M12 5v14 M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12 M18 6L6 18',
  trash: 'M5 7h14 M10 7V4h4v3 M7 7l1 13h8l1-13',
  edit: 'M4 20l1-4L16 5l3 3L8 19z',
  back: 'M19 12H5 M11 6l-6 6 6 6',
  next: 'M5 12h14 M13 6l6 6-6 6',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7',
  copy: 'M9 9h10v11H9z M5 15V4h10',
  out: 'M10 4H5v16h5 M15 8l4 4-4 4 M19 12H9',
  sliders: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 4v6m4 4v6',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 4v4 M16 4v4',
  undo: 'M9 5l-5 5 5 5 M4 10h10a5 5 0 0 1 0 10h-3',
  user: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M5 20c0-4 3-6 7-6s7 2 7 6',
};
// A small vocabulary for common commands. Navigation, tiers, presets, and generic "open"/"view" links stay quiet.
const RULES = [
  [/^(download|export)(?:\b|$)|^save image$/i, 'download'],
  [/^share(?:\b|$)/i, 'share'],
  [/^(add|new|create)(?:\b|$)|^log (?:a |your )?trade$/i, 'plus'],
  [/^(save|confirm|apply)(?:\b|$)|^done$/i, 'check'],
  [/^(cancel|close)$/i, 'close'],
  [/^(delete|remove)(?:\b|$)/i, 'trash'],
  [/^(edit|rename)(?:\b|$)/i, 'edit'],
  [/^(back|previous)$/i, 'back'],
  [/^next$/i, 'next'],
  [/^(retry|try again|refresh|reload)$/i, 'refresh'],
  [/^copy(?:\b|$)/i, 'copy'],
  [/^undo(?:\b|$)/i, 'undo'],
  [/^(sign out|log out)$/i, 'out'],
  [/^(sign in|log in)$/i, 'user'],
];
const NS = 'http://www.w3.org/2000/svg';

function decorate(button) {
  const oldIcon = button.querySelector(':scope > [data-auto-glyph]');
  const label = button.textContent.trim();
  const explicit = button.dataset.buttonIcon;
  const skip = button.matches('.btn-icon, [data-no-icon], [role="tab"]') ||
    button.querySelector('svg:not([data-auto-glyph]), img, i, canvas');
  const icon = !skip && label && (Object.hasOwn(ICONS, explicit) ? explicit :
    label.length <= 28 && RULES.find(([pattern]) => pattern.test(label))?.[1]);

  if (oldIcon && icon === oldIcon.dataset.autoGlyph) return;
  oldIcon?.remove();
  if (!icon) return;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'btn-glyph');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.dataset.autoGlyph = icon;
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[icon]);
  svg.append(path);
  button.prepend(svg);
}

export function initButtonIcons() {
  const selector = 'button.btn, a.btn';
  const pending = new Set();
  const collect = (root) => {
    if (root.nodeType !== 1 || root.matches('[data-auto-glyph]')) return;
    const host = root.closest(selector);
    if (host) pending.add(host);
    for (const button of root.querySelectorAll(selector)) pending.add(button);
  };
  const flush = () => {
    for (const button of pending) if (button.isConnected) decorate(button);
    pending.clear();
  };
  let queued = false;
  new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const host = target?.closest(selector);
      if (host) pending.add(host);
      for (const node of record.addedNodes) collect(node);
    }
    if (queued || !pending.size) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; flush(); });
  }).observe(document.body, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['data-button-icon', 'data-no-icon', 'role'],
  });
  collect(document.body);
  flush();
}
