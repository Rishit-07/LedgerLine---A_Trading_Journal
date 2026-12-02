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
  user: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M5 20c0-4 3-6 7-6s7 2 7 6',
};
const RULES = [
  [/^(download|export|save image)/i, 'download'], [/^(share)/i, 'share'], [/^(add|new|create|invite|become|start)\b/i, 'plus'],
  [/^(save|confirm|approve|done|apply|claim)/i, 'check'], [/^(cancel|close|dismiss|not now)/i, 'close'], [/^(delete|remove|end |revoke)/i, 'trash'],
  [/^(edit|rename|change)/i, 'edit'], [/^(back|previous)/i, 'back'], [/^(next|continue|keep going|open|view|browse|see )/i, 'next'],
  [/^(retry|try again|refresh|reload)/i, 'refresh'], [/^(copy)/i, 'copy'], [/^(sign out|log out)/i, 'out'], [/^(sign in|log in|get started)/i, 'user'],
];
const NS = 'http://www.w3.org/2000/svg';

function decorate(button) {
  if (button.dataset.iconed || button.matches('.btn-icon, [data-no-icon]') || button.querySelector('svg, img, i, canvas')) return;
  const label = button.textContent.trim();
  if (!label || label.length > 28) return;
  const rule = RULES.find(([pattern]) => pattern.test(label));
  if (!rule) return;
  button.dataset.iconed = '1';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'btn-glyph'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', ICONS[rule[1]]); svg.append(path);
  button.prepend(svg);
}

export function initButtonIcons() {
  const sweep = (root) => { if (root.nodeType !== 1) return; if (root.matches?.('.btn')) decorate(root); for (const button of root.querySelectorAll?.('.btn') ?? []) decorate(button); };
  let queued = false;
  const pending = new Set();
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) pending.add(node);
    if (queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; for (const node of pending) sweep(node); pending.clear(); });
  }).observe(document.body, { childList: true, subtree: true });
  sweep(document.body);
}
