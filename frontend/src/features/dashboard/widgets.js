/* Customizable dashboard: each card on the dashboard is a widget the person can hide, resize and reorder.
   The big cards (calendar, performance, risk, trades, positions, checklist) already exist in the page and are only moved around;
   the four compact ones (streak, plan, equity curve, rule adherence) are drawn here from the same dashboard data. Hidden widgets stay in the page
   (in a hidden holder) so the code that fills them keeps working. The layout is saved per device (laptop or phone). */
import './widgets.css';

const ICONS = {
  rules: 'M5 12l5 5 9-10',
  streak: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-6 .5 1.5 1.5 2 2 2-1-2-1-4 1-7z',
  risk: 'M12 3l9 16H3z M12 10v4 M12 17v.1',
  plan: 'M6 4h12v16H6z M9 9h6 M9 13h6 M9 17h3',
  curve: 'M3 17l5-6 4 3 8-9 M16 5h4v4',
  adherence: 'M5 20V10 M12 20V4 M19 20v-7',
  cal: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  trades: 'M4 7h16 M4 12h16 M4 17h10',
  positions: 'M4 5h16v14H4z M4 10h16',
  performance: 'M4 20V4 M4 20h16 M8 16l4-5 3 3 5-7',
};
export const DEFS = {
  rules: { title: 'Pre-trade checklist', desc: 'Your rules, the ones you tick before each trade.', sizes: ['M', 'L'], def: 'M', locked: true },
  streak: { title: 'Journal streak', desc: 'Days you kept your rules.', sizes: ['S', 'M'], def: 'S' },
  risk: { title: 'Risk and limits', desc: 'Your daily loss budget and trade limits.', sizes: ['M', 'L'], def: 'M' },
  plan: { title: 'Today’s plan', desc: 'The pre-market plan and whether it is locked.', sizes: ['S', 'M'], def: 'S' },
  curve: { title: 'Equity in R', desc: 'Your closed trades as a curve in R. Never money.', sizes: ['M', 'L'], def: 'M' },
  adherence: { title: 'Rule adherence', desc: 'How often you followed your rules.', sizes: ['S', 'M'], def: 'S' },
  cal: { title: 'Trading calendar', desc: 'Each day of the month in R.', sizes: ['M', 'L'], def: 'L' },
  trades: { title: 'Recent trades', desc: 'What you logged lately.', sizes: ['M', 'L'], def: 'M' },
  positions: { title: 'Open positions', desc: 'Trades still open.', sizes: ['M', 'L'], def: 'M' },
  performance: { title: 'Performance breakdown', desc: 'Average R by setup, weekday or hour.', sizes: ['M', 'L'], def: 'M' },
};
const ORDER = Object.keys(DEFS);
const PRESETS = {
  default: [['streak', 'S'], ['adherence', 'S'], ['plan', 'S'], ['risk', 'M'], ['cal', 'L'], ['performance', 'M'], ['trades', 'M'], ['positions', 'M'], ['rules', 'M']],
  calm: [['rules', 'M'], ['streak', 'S'], ['plan', 'S'], ['adherence', 'S']],
  active: [['risk', 'M'], ['rules', 'M'], ['streak', 'S'], ['adherence', 'S'], ['positions', 'M'], ['trades', 'M'], ['curve', 'L']],
  review: [['rules', 'M'], ['curve', 'M'], ['adherence', 'S'], ['streak', 'S'], ['cal', 'L'], ['performance', 'M']],
};
const PRESET_NAMES = [['default', 'Default'], ['calm', 'Calm morning'], ['active', 'Active session'], ['review', 'Evening review']];
const fromPreset = (name) => PRESETS[name].map(([id, size]) => ({ id, size }));

const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };
const svgIcon = (path, size = 18) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', path); s.append(p); return s; };
const iconButton = (label, path, onClick) => { const b = el('button', 'dw-ic'); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.append(svgIcon(path, 15)); b.addEventListener('click', onClick); return b; };
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const signedR = (v) => `${v > 0 ? '+' : ''}${number.format(v)}R`;

/* The four compact widgets. Each is a card whose body is redrawn from the dashboard data and the chosen size. */
const COMPACT = {
  streak(body, data, size) {
    body.append(figure(String(data.streak ?? 0), data.streak === 1 ? 'day streak' : 'day streak'));
    if (size !== 'S') { body.append(el('p', 'dw-line', 'A day counts when you log and follow your rules.')); body.append(link('/streak', 'Open streak page')); }
  },
  plan(body, data, size) {
    const plan = data.plan;
    body.append(figure(plan ? (plan.locked ? 'Locked' : 'Draft') : 'Not set', 'today’s plan', true));
    if (size !== 'S') { body.append(el('p', 'dw-line', plan ? 'Bias: ' + plan.bias + (plan.locked ? '. Locked for today.' : '. Lock it before you trade.') : 'Write a plan before the open.')); body.append(link('/plan', 'Open plan')); }
  },
  adherence(body, data, size) {
    const v = data.rulesFollowed;
    body.append(figure(v === null || v === undefined ? '—' : number.format(v) + '%', 'of rules followed'));
    if (size !== 'S') {
      const bar = el('div', 'dw-bar n-in'); const fill = el('i'); fill.style.width = Math.max(0, Math.min(100, v ?? 0)) + '%'; bar.append(fill); body.append(bar);
      body.append(el('p', 'dw-line', data.traderScore?.value != null ? 'Trader Score ' + data.traderScore.value + ' of 100.' : 'Log a trade to see your Trader Score.'));
    }
  },
  curve(body, data, size) {
    const points = (data.curve ?? []).map((p) => p.equity);
    if (!points.length) { body.append(el('p', 'dw-line', 'Close a trade to see your curve in R.')); return; }
    body.append(figure(signedR(points[points.length - 1]), 'since your first closed trade in this window'));
    const max = Math.max(...points, 0), min = Math.min(...points, 0);
    const pts = points.map((v, i) => [points.length === 1 ? 100 : (i / (points.length - 1)) * 200, 54 - ((v - min) / (max - min || 1)) * 48]);
    const d = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 200 60'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'dw-spark'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Equity curve in R');
    const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'var(--acc)'); path.setAttribute('stroke-width', '2.4'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round'); path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path); body.append(svg);
    if (size === 'L') {
      const rows = el('dl', 'dw-rows');
      for (const [a, b] of [['Closed trades in this window', String(points.length)], ['Max drawdown', signedR(data.drawdown ?? 0)]]) rows.append(el('dt', '', a), el('dd', '', b));
      body.append(rows);
    }
  },
};
function figure(big, unit, small) { const f = el('div', 'dw-fig'); f.append(el('strong', small ? 'is-text' : '', big), el('span', '', unit)); return f; }
function link(href, text) { const a = el('a', 'dash-card-link', text); a.href = href; return a; }

export function bindWidgets(page, { request, getData }) {
  const host = page.querySelector('[data-widgets]');
  const hold = page.querySelector('[data-w-hold]');
  const rail = page.querySelector('[data-w-rail]');
  const bar = page.querySelector('[data-w-bar]');
  const editBtn = page.querySelector('[data-w-edit]');
  const status = page.querySelector('[data-w-status]');
  if (!host || !hold) return () => {};
  const device = matchMedia('(max-width: 760px)').matches ? 'phone' : 'laptop';

  /* One element per widget: the existing cards from the page, or a new compact card. */
  const cards = new Map();
  for (const id of ORDER) {
    let card = page.querySelector(`[data-widget="${id}"]`);
    if (!card) { card = el('section', 'n-out dash-card dw-compact'); card.dataset.widget = id; card.append(el('h2', '', DEFS[id].title)); card.append(el('div', 'dw-body')); }
    cards.set(id, card);
  }
  let layout = fromPreset('default'), preset = 'default', edit = false, dirty = false, dragId = null;
  const say = (text) => { status.textContent = text; clearTimeout(say.t); say.t = setTimeout(() => { status.textContent = ''; }, 3000); };

  function paintCompact() {
    const data = getData();
    for (const { id, size } of layout) {
      if (!COMPACT[id]) continue;
      const body = cards.get(id).querySelector('.dw-body'); body.replaceChildren();
      COMPACT[id](body, data, size);
    }
  }
  function decorate(id, size) {
    const card = cards.get(id);
    card.dataset.size = size;
    card.querySelector(':scope > .dw-edit')?.remove();
    card.classList.toggle('dw-editing', edit);
    card.draggable = edit; card.removeAttribute('tabindex');
    if (!edit) return card;
    const i = layout.findIndex((x) => x.id === id);
    const tools = el('div', 'dw-edit');
    tools.append(el('span', 'dw-grip', '⋮⋮'));
    const sizes = el('div', 'dw-sizes n-in'); sizes.setAttribute('role', 'group'); sizes.setAttribute('aria-label', 'Widget size');
    for (const z of DEFS[id].sizes) {
      const b = el('button', 'dw-size', z); b.type = 'button'; b.setAttribute('aria-label', { S: 'Small', M: 'Medium', L: 'Large' }[z] + ' size'); b.setAttribute('aria-pressed', String(z === size));
      b.addEventListener('click', () => { layout[i] = { id, size: z }; touch(); });
      sizes.append(b);
    }
    tools.append(sizes);
    const left = iconButton('Move earlier', 'M15 5l-7 7 7 7', () => move(i, -1)); left.disabled = i === 0;
    const right = iconButton('Move later', 'M9 5l7 7-7 7', () => move(i, 1)); right.disabled = i === layout.length - 1;
    tools.append(left, right);
    if (DEFS[id].locked) { const lock = el('span', 'dw-lock', 'Core'); lock.title = 'Core widget. It stays so every day starts with your rules.'; tools.append(lock); }
    else tools.append(iconButton('Hide ' + DEFS[id].title, 'M3 3l18 18 M10.6 6.2A9.6 9.6 0 0 1 12 6c5 0 8.5 4.2 9.5 6a12 12 0 0 1-2.6 3.2 M6.3 7.7A12 12 0 0 0 2.5 12c1 1.8 4.5 6 9.5 6 1.5 0 2.8-.4 4-.9', () => { layout = layout.filter((x) => x.id !== id); touch(); say(DEFS[id].title + ' hidden. Find it under Add widgets.'); }));
    card.prepend(tools);
    return card;
  }
  function render() {
    const shown = new Set(layout.map((x) => x.id));
    host.replaceChildren(...layout.map(({ id, size }) => decorate(id, size)));
    for (const id of ORDER) if (!shown.has(id)) { const c = cards.get(id); c.querySelector(':scope > .dw-edit')?.remove(); c.draggable = false; hold.append(c); }
    paintCompact();
    host.classList.toggle('is-editing', edit);
    bar.hidden = rail.hidden = !edit;
    page.querySelector('.dash-wshell').classList.toggle('is-editing', edit);
    editBtn.textContent = edit ? 'Done' : 'Customize';
    editBtn.classList.toggle('btn-primary', edit); editBtn.classList.toggle('btn-secondary', !edit);
    editBtn.setAttribute('aria-pressed', String(edit));
    if (edit) paintEditor();
  }
  function paintEditor() {
    bar.replaceChildren();
    const info = el('p', '', ''); info.append(el('b', '', `${layout.length} of ${ORDER.length} widgets shown.`), ' Drag a card, or use the arrows, to reorder. Choose S, M or L for how much it shows.');
    const chips = el('div', 'dw-presets'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Layout presets');
    for (const [key, name] of PRESET_NAMES) {
      const b = el('button', 'btn btn-secondary dw-chip', name); b.type = 'button'; b.setAttribute('aria-pressed', String(preset === key));
      b.addEventListener('click', () => { layout = fromPreset(key); preset = key; dirty = true; render(); say(name + ' layout applied.'); });
      chips.append(b);
    }
    bar.append(info, chips);
    rail.replaceChildren(el('h2', '', 'Add widgets'), el('p', 'dash-muted', 'Hidden widgets wait here. Nothing is deleted, and your data stays where it is.'));
    const shown = new Set(layout.map((x) => x.id));
    const hidden = ORDER.filter((id) => !shown.has(id));
    for (const id of hidden) {
      const row = el('div', 'dw-tile n-in'); const icon = el('span', 'dw-tile-ic n-out'); icon.append(svgIcon(ICONS[id], 18));
      const copy = el('div'); copy.append(el('b', '', DEFS[id].title), el('span', '', DEFS[id].desc));
      const add = el('button', 'btn btn-secondary dw-add', 'Add'); add.type = 'button'; add.setAttribute('aria-label', 'Add ' + DEFS[id].title);
      add.addEventListener('click', () => { layout.push({ id, size: DEFS[id].def }); touch(); say(DEFS[id].title + ' added at the end.'); });
      row.append(icon, copy, add); rail.append(row);
    }
    if (!hidden.length) rail.append(el('div', 'dw-empty n-in', 'Every widget is on your dashboard. Hide one with the eye button and it will wait here.'));
    rail.append(el('p', 'dw-foot', 'Your layout syncs to your account. The phone and the laptop keep their own layouts, because the grids differ.'));
    const reset = el('button', 'btn btn-secondary', 'Reset to default'); reset.type = 'button';
    reset.addEventListener('click', () => { layout = fromPreset('default'); preset = 'default'; dirty = true; render(); say('Back to the default layout.'); });
    rail.append(reset);
  }
  function move(i, d) { const j = i + d; if (j < 0 || j >= layout.length) return; [layout[i], layout[j]] = [layout[j], layout[i]]; touch(); }
  function touch() { preset = 'custom'; dirty = true; render(); }

  host.addEventListener('dragstart', (e) => { const card = e.target.closest?.('[data-widget]'); if (!edit || !card) return; dragId = card.dataset.widget; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch { /* ignored */ } });
  host.addEventListener('dragover', (e) => { if (!edit || !dragId) return; e.preventDefault(); const card = e.target.closest('[data-widget]'); host.querySelectorAll('.is-drop').forEach((c) => c.classList.remove('is-drop')); card?.classList.add('is-drop'); });
  host.addEventListener('drop', (e) => {
    if (!edit || !dragId) return; e.preventDefault();
    const target = e.target.closest('[data-widget]')?.dataset.widget;
    const from = layout.findIndex((x) => x.id === dragId), to = layout.findIndex((x) => x.id === target);
    dragId = null; host.querySelectorAll('.is-drop').forEach((c) => c.classList.remove('is-drop'));
    if (from < 0 || to < 0 || from === to) return;
    const [moved] = layout.splice(from, 1); layout.splice(to, 0, moved); touch();
  });
  host.addEventListener('dragend', () => { dragId = null; host.querySelectorAll('.is-drop').forEach((c) => c.classList.remove('is-drop')); });

  editBtn.addEventListener('click', async () => {
    if (!edit) { edit = true; render(); return; }
    edit = false; render();
    if (!dirty) return;
    try { await request('/api/dashboard-layout?device=' + device, 'PUT', { widgets: layout, preset }); dirty = false; say('Layout saved.'); }
    catch { say('Your layout could not be saved. It will go back to the saved one on reload.'); }
  });

  render();
  // Load the saved layout for this device; until it arrives (or if there is none) the default shows.
  request('/api/dashboard-layout?device=' + device, 'GET').then((saved) => {
    if (!saved?.widgets || dirty || edit) return;
    const known = saved.widgets.filter((w) => DEFS[w.id] && DEFS[w.id].sizes.includes(w.size));
    if (!known.some((w) => w.id === 'rules')) known.unshift({ id: 'rules', size: DEFS.rules.def });
    layout = known; preset = saved.preset ?? 'custom'; render();
  }).catch(() => {});
  return paintCompact;
}
