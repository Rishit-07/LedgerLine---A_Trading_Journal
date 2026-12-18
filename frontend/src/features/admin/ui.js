// Small builders shared by the admin pages. Everything uses textContent, so nothing a customer typed can run as markup.
import { paginate } from '../../pages/pagination.js';
import { node, button } from '../../pages/workspace-ui.js';

export const when = (value) => (value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'n/a');
export const day = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : 'n/a');
export const pill = (text, tone = '') => { const p = node('span', text, 'ad-pill'); if (tone) p.dataset.tone = tone; return p; };
export const primary = (text, handler) => { const b = node('button', text, 'btn btn-primary'); b.type = 'button'; b.addEventListener('click', handler); return b; };
export function field(label, control) { const wrap = node('label'); wrap.append(node('span', label), control); return wrap; }

export function actionIcon(element, kind) {
  const paths = {
    next: 'M9 5l7 7-7 7',
    previous: 'M15 5l-7 7 7 7',
    account: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 8 0 0 1 16 0v2',
    billing: 'M3 5h18v14H3z M3 10h18 M6 15h4',
    grant: 'M12 5v14 M5 12h14',
    end: 'M5 12h14',
    search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0 M15 15l6 6',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ad-action-icon');
  path.setAttribute('d', paths[kind]);
  svg.append(path);
  element.prepend(svg);
  return element;
}

export function confirmAccountChange(message) {
  const dialog = node('dialog', '', 'ad-confirm');
  const heading = node('h2', 'Confirm account change');
  heading.id = 'ad-confirm-title';
  dialog.setAttribute('aria-labelledby', heading.id);
  const actions = node('div', '', 'ad-bar');
  actions.append(button('Cancel', () => dialog.close()), primary('Confirm', () => dialog.close('confirmed')));
  dialog.append(heading, node('p', message), actions);
  document.body.append(dialog);
  const result = new Promise(resolve => dialog.addEventListener('close', () => {
    dialog.remove();
    resolve(dialog.returnValue === 'confirmed');
  }, {once: true}));
  dialog.showModal();
  return result;
}
export function input(attrs = {}) { const item = node('input', '', 'n-in'); Object.assign(item, attrs); return item; }
export function select(options, value) { const item = node('select', '', 'n-in'); for (const [v, l] of options) item.append(new Option(l, v)); if (value !== undefined) item.value = value; return item; }
export function table(headers, rows, pageSize = 0) {
  const wrap = node('div', '', 'ad-table-wrap'), t = node('table', '', 'ad-table'), head = node('tr');
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', headers[0] ? headers[0] + ' table' : 'Results table');
  for (const h of headers) {
    const th = node('th', h);
    th.scope = 'col';
    head.append(th);
  }
  const body = node('tbody');
  for (const cells of rows) { const tr = node('tr'); for (const cell of cells) { const td = node('td'); td.append(cell instanceof Node ? cell : document.createTextNode(cell ?? 'n/a')); tr.append(td); } body.append(tr); }
  t.append(node('thead')); t.firstChild.append(head); t.append(body); wrap.append(t);
  if (pageSize && rows.length > pageSize) { paginate(body, 'Table', pageSize); wrap.append(t.nextElementSibling ?? body.nextElementSibling); }
  return wrap;
}
export function cellWith(main, sub) { const f = document.createDocumentFragment(); f.append(main); if (sub) f.append(node('span', sub, 'ad-sub')); return f; }
export function chips(options, current, onPick) {
  const bar = node('div', '', 'ad-bar');
  for (const [value, label] of options) { const b = button(label, () => onPick(value)); b.setAttribute('aria-pressed', String(value === current)); b.dataset.adFocus = 'filter:' + value; bar.append(b); }
  return bar;
}
export function pager(data, go) {
  const bar = node('div', '', 'ad-pager');
  bar.append(node('span', `Page ${data.page} of ${data.pages} · ${data.total} total`));
  const prev = button('Previous', () => go(data.page - 1)), next = button('Next', () => go(data.page + 1));
  prev.dataset.adFocus = 'previous'; next.dataset.adFocus = 'next';
  bar.firstElementChild.tabIndex = -1; bar.firstElementChild.dataset.adFocus = 'results';
  prev.disabled = data.page <= 1; next.disabled = data.page >= data.pages;
  bar.append(prev, next);
  return bar;
}

export function rememberListFocus(root) {
  const active = document.activeElement;
  return root.contains(active) ? active.dataset.adFocus : undefined;
}
export function restoreListFocus(root, key) {
  if (!key) return;
  const candidates = Array.from(root.querySelectorAll('[data-ad-focus]'));
  const same = candidates.find(control => control.dataset.adFocus === key && !control.disabled);
  const fallback = candidates.find(control => control.dataset.adFocus === 'results' || control.dataset.adFocus === key.replace(/-(previous|next)$/, '-results'));
  const target = same ?? fallback ?? candidates.find(control => !control.disabled);
  target?.focus({ preventScroll: true });
}
export function focusHeading(root) {
  const heading = root.querySelector('h2');
  if (heading) { heading.tabIndex = -1; heading.focus(); }
}
