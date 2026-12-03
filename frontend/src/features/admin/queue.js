import { node, button } from '../../pages/workspace-ui.js';

export function queueCard(title, status, detail, open) {
  const card = button('', open);
  card.className = 'ad-record';
  card.append(node('small', status, 'ad-record-status'), node('strong', title), node('span', detail));
  return card;
}

export function queueGrid(items, render) {
  const section = node('div', '', 'ad-queue');
  const grid = node('div', '', 'ad-record-grid');
  const nav = node('div', '', 'ad-pager');
  const label = node('span');
  label.setAttribute('aria-live', 'polite');
  const size = 6;
  let offset = 0;
  const previous = button('Previous', () => draw(offset - size));
  const next = button('Next', () => draw(offset + size));
  nav.append(previous, label, next);
  section.append(grid);
  if (items.length > size) section.append(nav);
  function draw(start) {
    const active = document.activeElement;
    offset = start;
    grid.replaceChildren(...items.slice(start, start + size).map(render));
    previous.disabled = start === 0;
    next.disabled = start + size >= items.length;
    if ((active === previous || active === next) && active.disabled) (active === previous ? next : previous).focus({ preventScroll: true });
    label.textContent = `${start + 1}–${Math.min(start + size, items.length)} of ${items.length}`;
  }
  draw(0);
  return section;
}
