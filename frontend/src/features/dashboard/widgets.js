/* Customizable dashboard: each card on the dashboard is a widget the person can hide, resize and reorder.
   The big cards (calendar, performance, risk, trades, positions, checklist) already exist in the page and are only moved around;
   the four compact ones (streak, plan, equity curve, rule adherence) are drawn here from the same dashboard data. Hidden widgets stay in the page
   (in a hidden holder) so the code that fills them keeps working. The layout is saved per device (laptop or phone). */
import './widgets.css';
import { captureMotionLayout } from '../../microinteractions.js';
import './clock.css';
import { createClock } from './clock.js';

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
  mistakes: 'M12 8v5 M12 16.5v.1 M4 4l16 16 M20 8a9 9 0 0 1-12 12',
  events: 'M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  coach: 'M4 5h16v11H9l-5 4z',
  clock: 'M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  badges: 'M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2 8 12.7 4 8.8 9.5 8z',
};
export const DEFS = {
  rules: { title: 'Pre-trade checklist', desc: 'Your rules, the ones you tick before each trade.', sizes: ['M', 'L'], def: 'M', locked: true },
  streak: { title: 'Journal streak', desc: 'Days you kept your rules.', sizes: ['S', 'M'], def: 'S' },
  risk: { title: 'Risk and limits', desc: 'Your daily loss budget and trade limits.', sizes: ['M', 'L'], def: 'M' },
  plan: { title: 'Today’s plan', desc: 'The pre-market plan and whether it is locked.', sizes: ['S', 'M', 'L'], def: 'S' },
  curve: { title: 'Equity in R', desc: 'Your closed trades as a curve in R. Never money.', sizes: ['M', 'L'], def: 'M' },
  adherence: { title: 'Rule adherence', desc: 'How often you followed your rules.', sizes: ['S', 'M', 'L'], def: 'S' },
  cal: { title: 'Trading calendar', desc: 'Each day of the month in R.', sizes: ['M', 'L'], def: 'L' },
  trades: { title: 'Recent trades', desc: 'What you logged lately.', sizes: ['M', 'L'], def: 'M' },
  positions: { title: 'Open positions', desc: 'Trades still open.', sizes: ['M', 'L'], def: 'M' },
  performance: { title: 'Performance breakdown', desc: 'Average R by setup, weekday or hour.', sizes: ['M', 'L'], def: 'M' },
  mistakes: { title: 'Mistake lab', desc: 'The slips you logged most in the last 30 days.', sizes: ['S', 'M', 'L'], def: 'S' },
  badges: { title: 'Next badge', desc: 'Your closest milestone.', sizes: ['S', 'M'], def: 'S' },
  events: { title: 'Coming up', desc: 'Events and news in the next two weeks.', sizes: ['M', 'L'], def: 'M' },
  clock: { title: 'Clock', desc: 'Live time in the places you choose. Face and hours are set in Settings.', sizes: ['S', 'M', 'L'], def: 'S' },
  coach: { title: 'Ledger says', desc: 'One note read from your own numbers.', sizes: ['M', 'L'], def: 'M' },
};
const ORDER = Object.keys(DEFS);
const PRESETS = {
  default: [['streak', 'S'], ['adherence', 'S'], ['plan', 'S'], ['risk', 'M'], ['cal', 'L'], ['performance', 'M'], ['trades', 'M'], ['positions', 'M'], ['rules', 'M']],
  calm: [['rules', 'M'], ['streak', 'S'], ['badges', 'S'], ['plan', 'M'], ['coach', 'M']],
  active: [['risk', 'M'], ['rules', 'M'], ['streak', 'S'], ['adherence', 'S'], ['positions', 'M'], ['trades', 'M'], ['curve', 'L'], ['events', 'M']],
  review: [['rules', 'M'], ['curve', 'M'], ['mistakes', 'S'], ['adherence', 'S'], ['cal', 'L'], ['performance', 'M'], ['coach', 'L']],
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
    if (size !== 'S') { body.append(el('p', 'dw-line', 'A day counts when you journal a trade. Following your rules earns bonus points.')); body.append(link('/streak', 'Open streak page')); }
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
  mistakes(body, data, size, extra) {
    const list = extra.mistakes;
    if (!list) { body.append(el('p', 'dw-line', 'Loading…')); return; }
    if (!list.length) { body.append(figure('None', 'logged in the last 30 days', true)); if (size !== 'S') body.append(el('p', 'dw-line', 'Tag a mistake on a trade and the one that repeats shows up here.')); body.append(link('/mistake', 'Open Mistake lab')); return; }
    body.append(figure(list[0][0], 'most common in the last 30 days', true));
    if (size !== 'S') {
      const rows = el('div', 'dw-meter');
      for (const [kind, count] of list.slice(0, size === 'L' ? 5 : 3)) { const row = el('div', 'dw-meter-row'); const bar = el('div', 'dw-bar n-in'); const fill = el('i'); fill.style.width = Math.round((count / list[0][1]) * 100) + '%'; bar.append(fill); row.append(el('span', '', kind), el('b', '', String(count)), bar); rows.append(row); }
      body.append(rows); body.append(link('/mistake', 'Open Mistake lab'));
    }
  },
  events(body, data, size, extra) {
    const list = extra.events;
    if (!list) { body.append(el('p', 'dw-line', 'Loading…')); return; }
    if (!list.length) { body.append(figure('Clear', 'nothing scheduled in the next 14 days', true)); body.append(link('/calendar', 'Open calendar')); return; }
    const first = list[0];
    body.append(figure(first.when, first.title, true));
    const rows = el('dl', 'dw-rows');
    for (const e of list.slice(1, size === 'L' ? 7 : 4)) rows.append(el('dt', '', `${e.when}  ${e.title}`), el('dd', '', e.impact ?? ''));
    if (rows.childElementCount) body.append(rows);
    body.append(link('/calendar', 'Open calendar'));
  },
  coach(body, data) {
    const [headline, line] = note(data);
    body.append(el('p', 'dw-note', headline)); body.append(el('p', 'dw-line', line));
  },
  clock(body, data, size, extra) {
    if (!extra.clock) { body.append(el('p', 'dw-line', 'Loading…')); return; }
    body.append(createClock(extra.clock, size));
    if (size === 'L') body.append(link('/settings#clock', 'Change clock settings'));
  },
  badges(body, data, size, extra) {
    const next = extra.badge;
    if (next === undefined) { body.append(el('p', 'dw-line', 'Loading…')); return; }
    if (!next) { body.append(figure('All earned', 'every badge with progress', true)); body.append(link('/badges', 'Open badges')); return; }
    body.append(figure(`${next.progress} / ${next.target}`, 'to ' + next.name));
    if (size !== 'S') {
      const bar = el('div', 'dw-bar n-in'); const fill = el('i'); fill.style.width = Math.min(100, Math.round((next.progress / next.target) * 100)) + '%'; bar.append(fill); body.append(bar);
      const left = next.target - next.progress; body.append(el('p', 'dw-line', `${left} more ${next.unit || 'to go'}.`)); body.append(link('/badges', 'Open badges'));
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
/* "Ledger says" is read straight from the person's own dashboard numbers. It is a plain rule, not an AI call, so it costs no tokens. */
function note(d) {
  const limit = d.dailyLossLimit, used = d.dailyLoss ?? 0;
  if (limit && used >= limit) return ['You are at your daily loss limit.', `${number.format(used)}R of ${number.format(limit)}R used. Your rules say stop for today.`];
  if (limit && used >= limit * 0.7) return ['Most of your loss budget is used.', `${number.format(used)}R of ${number.format(limit)}R. One more loss could end your day, so size down or wait.`];
  if (!d.plan || !d.plan.locked) return ['Your plan for today is not locked.', 'Write the plan and lock it before your first trade. That is the habit your streak rests on.'];
  if (d.rulesFollowed != null && d.rulesFollowed < 70) return [`You followed ${number.format(d.rulesFollowed)}% of your rules.`, 'Pick the one you break most and tick it before every entry today.'];
  if ((d.streak ?? 0) > 0) return [`${d.streak}-day streak, and today’s plan is locked.`, 'Keep the next trade the same as the last clean one. Nothing new today.'];
  return ['Your plan is locked.', 'Journal your first trade to start a streak. Logging alone does not count.'];
}
function figure(big, unit, small) { const f = el('div', 'dw-fig'); f.append(el('strong', small ? 'is-text' : '', big), el('span', '', unit)); return f; }
function link(href, text) { const a = el('a', 'dash-card-link', text); a.href = href; return a; }

export function bindWidgets(page, { request, getData, signal, initialLayout, layoutRequest }) {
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
  let layout = fromPreset('default'), preset = 'default', edit = false, dirty = false, dragId = null, dragPreview = null, dragPoint = null;
  const say = (text) => { status.textContent = text; clearTimeout(say.t); say.t = setTimeout(() => { status.textContent = ''; }, 3000); };

  /* Mistake lab and Next badge read their own data. It is fetched once, when the widget is first shown. */
  const extra = { mistakes: null, badge: undefined, events: null, clock: null }; const asked = new Set();
  function loadExtra() {
    const shown = new Set(layout.map((x) => x.id));
    if (shown.has('mistakes') && !asked.has('mistakes')) {
      asked.add('mistakes');
      request('/api/workspace?page=mistake', 'GET').then((r) => {
        const since = Date.now() - 30 * 864e5; const count = new Map();
        for (const m of r?.mistakes ?? []) if (new Date(m.createdAt).getTime() >= since) count.set(m.kind, (count.get(m.kind) ?? 0) + 1);
        extra.mistakes = [...count].sort((a, b) => b[1] - a[1]); paintCompact();
      }).catch(() => { extra.mistakes = []; paintCompact(); });
    }
    if (shown.has('events') && !asked.has('events')) {
      asked.add('events');
      request('/api/calendar', 'GET').then((r) => {
        const day = getData().day ?? new Date().toISOString().slice(0, 10);
        const ist = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
        const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
        extra.events = (r?.events ?? []).map((e) => ({ ...e, key: e.date ?? new Date(e.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) }))
          .filter((e) => e.key >= day && e.key <= new Date(Date.parse(day) + 14 * 864e5).toISOString().slice(0, 10) && e.title)
          .sort((a, b) => (a.at ?? a.key).localeCompare(b.at ?? b.key)).slice(0, 8)
          .map((e) => ({ title: e.title, impact: e.impact ? String(e.impact)[0].toUpperCase() + String(e.impact).slice(1) : '', when: e.at ? (e.key === day ? time.format(new Date(e.at)) : ist.format(new Date(e.at))) : ist.format(new Date(e.key + 'T00:00:00+05:30')) }));
        paintCompact();
      }).catch(() => { extra.events = []; paintCompact(); });
    }
    if (shown.has('clock') && !asked.has('clock')) {
      asked.add('clock');
      request('/api/clock', 'GET').then((r) => { extra.clock = r; paintCompact(); })
        .catch(() => { extra.clock = { face: 'digital', hours: 12, seconds: true, places: [{ tz: 'local' }] }; paintCompact(); });
    }
    if (shown.has('badges') && !asked.has('badges')) {
      asked.add('badges');
      request('/api/streak/badges', 'GET').then((r) => {
        const open = (r?.items ?? []).filter((b) => !b.earnedAt && b.target && b.progress != null);
        open.sort((a, b) => b.progress / b.target - a.progress / a.target);
        extra.badge = open[0] ?? null; paintCompact();
      }).catch(() => { extra.badge = null; paintCompact(); });
    }
  }
  function paintCompact() {
    const data = getData();
    for (const { id, size } of layout) {
      if (!COMPACT[id]) continue;
      const body = cards.get(id).querySelector('.dw-body'); body.replaceChildren();
      COMPACT[id](body, data, size, extra);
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
      const b = el('button', 'dw-size', z); b.type = 'button'; b.setAttribute('aria-label', { S: 'Small', M: 'Medium', L: 'Large' }[z] + ' size');
      b.dataset.widgetFocus = id + '-size-' + z; b.setAttribute('aria-pressed', String(z === size));
      b.addEventListener('click', () => { layout[i] = { id, size: z }; touch(); });
      sizes.append(b);
    }
    tools.append(sizes);
    const left = iconButton('Move earlier', 'M15 5l-7 7 7 7', () => move(i, -1)); left.disabled = i === 0;
    const right = iconButton('Move later', 'M9 5l7 7-7 7', () => move(i, 1)); right.disabled = i === layout.length - 1;
    left.dataset.widgetFocus = id + '-earlier'; right.dataset.widgetFocus = id + '-later';
    tools.append(left, right);
    if (DEFS[id].locked) { const lock = el('span', 'dw-lock', 'Core'); lock.title = 'Core widget. It stays so every day starts with your rules.'; tools.append(lock); }
    else {
      const hide = iconButton('Hide ' + DEFS[id].title, 'M3 3l18 18 M10.6 6.2A9.6 9.6 0 0 1 12 6c5 0 8.5 4.2 9.5 6a12 12 0 0 1-2.6 3.2 M6.3 7.7A12 12 0 0 0 2.5 12c1 1.8 4.5 6 9.5 6 1.5 0 2.8-.4 4-.9', () => {
        layout = layout.filter((x) => x.id !== id); touch();
        say(DEFS[id].title + ' hidden. Find it under Add widgets.');
      });
      hide.dataset.widgetFocus = id + '-add';
      tools.append(hide);
    }
    card.prepend(tools);
    return card;
  }
  function render() {
    const animate = edit ? captureMotionLayout(host, ':scope > [data-widget]', c => c.dataset.widget) : null;
    const before = document.activeElement;
    const focusKey = before?.dataset.widgetFocus;
    const focusedWidget = before?.closest('[data-widget]')?.dataset.widget;
    const shown = new Set(layout.map((x) => x.id));
    host.replaceChildren(...layout.map(({ id, size }) => decorate(id, size)));
    for (const id of ORDER) if (!shown.has(id)) { const c = cards.get(id); c.querySelector(':scope > .dw-edit')?.remove(); c.draggable = false; hold.append(c); }
    paintCompact(); loadExtra(); fit();
    animate?.();
    host.classList.toggle('is-editing', edit);
    bar.hidden = rail.hidden = !edit;
    page.querySelector('.dash-wshell').classList.toggle('is-editing', edit);
    const editLabel = edit ? 'Done' : 'Customize';
    if (editBtn.textContent !== editLabel) editBtn.textContent = editLabel;
    editBtn.dataset.buttonIcon = edit ? 'check' : 'sliders';
    editBtn.classList.toggle('btn-primary', edit); editBtn.classList.toggle('btn-secondary', !edit);
    editBtn.setAttribute('aria-expanded', String(edit));
    if (edit) {
      paintEditor();
      if (focusKey && !before.isConnected) {
        const replacement = [...page.querySelectorAll('[data-widget-focus]')].find((btn) => btn.dataset.widgetFocus === focusKey && !btn.disabled);
        const fallback = focusedWidget && cards.get(focusedWidget)?.querySelector('.dw-size[aria-pressed="true"]');
        (replacement || fallback || editBtn).focus({ preventScroll: true });
      }
    }
  }
  function paintEditor() {
    bar.replaceChildren();
    const info = el('p', '', ''); info.append(el('b', '', `${layout.length} of ${ORDER.length} widgets shown.`), ' Drag a card, or use the arrows, to reorder. Choose S, M or L for how much it shows.');
    const chips = el('div', 'dw-presets'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Layout presets');
    for (const [key, name] of PRESET_NAMES) {
      const b = el('button', 'btn btn-secondary dw-chip', name); b.type = 'button'; b.setAttribute('aria-pressed', String(preset === key)); b.dataset.widgetFocus = 'preset-' + key;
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
      const add = el('button', 'btn btn-secondary dw-add', 'Add'); add.type = 'button'; add.setAttribute('aria-label', 'Add ' + DEFS[id].title); add.dataset.widgetFocus = id + '-add';
      add.addEventListener('click', () => { layout.push({ id, size: DEFS[id].def }); touch(); say(DEFS[id].title + ' added at the end.'); });
      row.append(icon, copy, add); rail.append(row);
    }
    if (!hidden.length) rail.append(el('div', 'dw-empty n-in', 'Every widget is on your dashboard. Hide one with the eye button and it will wait here.'));
    rail.append(el('p', 'dw-foot', 'Your layout syncs to your account. The phone and the laptop keep their own layouts, because the grids differ.'));
    const reset = el('button', 'btn btn-secondary', 'Reset to default'); reset.type = 'button'; reset.dataset.widgetFocus = 'reset';
    reset.addEventListener('click', () => { layout = fromPreset('default'); preset = 'default'; dirty = true; render(); say('Back to the default layout.'); });
    rail.append(reset);
  }
  /* Keep the grid full. Columns follow the width the grid actually has (4 wide, 2 narrow). Each row that would end with empty
     columns hands them to its last card, so there are no holes however the widgets are sized or hidden. */
  function fit(items = dragPreview ?? layout) {
    const width = host.clientWidth;
    const cols = width && width < 640 ? 2 : (matchMedia('(max-width: 760px)').matches ? 2 : width && width < 900 ? 2 : 4);
    host.dataset.cols = String(cols);
    const span = { S: 1, M: 2, L: 4 };
    const rows = []; const place = [];
    for (const { id, size } of items) {
      const n = Math.min(span[size], cols);
      let row = rows.find((r) => r.free >= n);
      if (!row) { row = { free: cols, items: [] }; rows.push(row); }
      row.free -= n; row.items.push(id); place.push([id, n, row]);
    }
    const extraCols = new Map();
    for (const row of rows) if (row.free > 0) extraCols.set(row.items[row.items.length - 1], row.free);
    for (const [id, n] of place) { const card = cards.get(id); card.style.gridColumn = `span ${n + (extraCols.get(id) ?? 0)}`; }
  }
  const resize = new ResizeObserver(() => fit());
  resize.observe(host);
  signal?.addEventListener('abort', () => resize.disconnect(), { once: true });
  function move(i, d) {
    const j = i + d; if (j < 0 || j >= layout.length) return;
    const name = DEFS[layout[i].id].title;
    [layout[i], layout[j]] = [layout[j], layout[i]];
    touch();
    say(name + ' moved to position ' + (j + 1) + ' of ' + layout.length + '.');
  }
  function touch() { preset = 'custom'; dirty = true; render(); }

  function clearDrag() {
    const animate = dragPreview ? captureMotionLayout(host, ':scope > [data-widget]', c => c.dataset.widget) : null;
    dragId = dragPreview = dragPoint = null;
    for (const card of host.children) {
      card.style.removeProperty('order');
      delete card.dataset.widgetMoving;
    }
    fit();
    animate?.();
  }
  host.addEventListener('dragstart', e => {
    const card = e.target.closest?.('[data-widget]');
    if (!edit || !card || card.parentElement !== host || !e.dataTransfer) return;
    clearDrag();
    dragId = card.dataset.widget;
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch { /* native cursor still works */ }
    card.dataset.widgetMoving = '';
  });
  host.addEventListener('dragover', e => {
    if (!edit || !dragId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const target = e.target.closest?.('[data-widget]');
    if (!target || target.parentElement !== host || target.dataset.widget === dragId) return;
    // Layout motion can retarget dragover without any pointer movement.
    if (dragPoint && Math.hypot(e.clientX - dragPoint.x, e.clientY - dragPoint.y) < 8) return;
    const preview = [...(dragPreview ?? layout)];
    const from = preview.findIndex(item => item.id === dragId);
    const to = preview.findIndex(item => item.id === target.dataset.widget);
    if (from < 0 || to < 0 || from === to) return;
    dragPoint = { x:e.clientX, y:e.clientY };
    const animate = captureMotionLayout(host, ':scope > [data-widget]:not([data-widget-moving])', c => c.dataset.widget);
    preview.splice(to, 0, ...preview.splice(from, 1));
    dragPreview = preview;
    // Visual order only: do not detach the browser's active native drag source.
    preview.forEach(({id}, index) => { cards.get(id).style.order = index; });
    fit(preview);
    animate();
  });
  host.addEventListener('drop', e => {
    if (!edit || !dragId) return;
    e.preventDefault();
    const preview = dragPreview;
    const moved = dragId;
    if (!preview) { clearDrag(); return; }
    layout = preview;
    // Reset preview styles before rendering committed DOM/keyboard order.
    dragPreview = null;
    clearDrag();
    touch();
    say(DEFS[moved].title + ' moved to position ' + (layout.findIndex(x => x.id === moved) + 1) + ' of ' + layout.length + '.');
  });
  host.addEventListener('dragend', clearDrag);
  signal?.addEventListener('abort', clearDrag, { once:true });

  editBtn.addEventListener('click', async () => {
    if (!edit) { edit = true; render(); return; }
    clearDrag(); edit = false; render();
    if (!dirty) return;
    try { await request('/api/dashboard-layout?device=' + device, 'PUT', { widgets: layout, preset }); dirty = false; say('Layout saved.'); }
    catch { say('Your layout could not be saved. It will go back to the saved one on reload.'); }
  });

  const applyLayout = saved => {
    if (!saved?.widgets || dirty || edit || signal?.aborted) return false;
    const known = saved.widgets.filter(w => DEFS[w.id] && DEFS[w.id].sizes.includes(w.size));
    if (!known.some(w => w.id === 'rules')) known.unshift({ id: 'rules', size: DEFS.rules.def });
    layout = known;
    preset = saved.preset ?? 'custom';
    return true;
  };
  applyLayout(initialLayout);
  render();
  if (initialLayout === undefined) {
    const saved = layoutRequest ?? request('/api/dashboard-layout?device=' + device, 'GET');
    void saved.then(value => { if (applyLayout(value)) render(); }).catch(() => {});
  }
  return paintCompact;
}
