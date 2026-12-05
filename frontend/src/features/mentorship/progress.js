import { el, btn } from './ui.js';
import { focusTarget } from './workflow.js';

const section = (title, ...children) => {
  const box = el('section', 'mt-block'); box.append(el('h4', '', title), ...children); return box;
};
const pct = (n) => typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
const plainDate = (v) => new Date(v + 'T00:00:00Z');
const dateLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function progressMetrics(pairs) {
  const box = el('dl', 'mt-metrics');
  for (const [label, value] of pairs) {
    const item = el('div', 'n-in mt-stat'); item.append(el('dt', 'mt-note', label), el('dd', '', String(value))); box.append(item);
  }
  return box;
}

function barList(entries, max) {
  const list = el('ul', 'mt-bar-list');
  for (const [label, value, display] of entries) {
    const row = el('li'); const track = el('span', 'mt-bar-track'); const bar = el('span', 'mt-bar-fill');
    track.setAttribute('aria-hidden', 'true');
    bar.style.setProperty('--mt-value', (pct(value/max*100) ?? 0) + '%');
    track.append(bar); row.append(el('span', '', label), track, el('strong', '', display)); list.append(row);
  }
  return list;
}

function weekPlot(points) {
  const values = new Map(points.filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.week) && Number.isFinite(+plainDate(w.week))).map(w => [w.week, pct(w.pct)]));
  if (![...values.values()].some(v => v !== null)) return el('p', 'mt-note mt-empty', 'No weekly rule percentages yet. This chart needs 10 closed trades and recorded rule checks.');
  const chart = el('ol', 'mt-week-plot');
  const first = plainDate([...values.keys()].sort()[0]), last = plainDate([...values.keys()].sort().at(-1));
  // Fill gaps between observed weeks so a missing week never reads as zero.
  first.setTime(Math.max(+first, +last - 56*864e5));
  for (let day = +first; day <= +last; day += 7*864e5) {
    const date = new Date(day), value = values.get(date.toISOString().slice(0, 10)) ?? null, label = dateLabel.format(date);
    const item = el('li', 'mt-week-point');
    const track = el('span', 'mt-week-track'), bar = el('span', 'mt-bar-fill'); track.setAttribute('aria-hidden', 'true');
    bar.style.setProperty('--mt-value', (value ?? 0) + '%'); track.append(bar);
    const score = el('strong', '', value === null ? 'N/A' : value + '%');
    item.append(score, track, el('span', 'mt-note', label)); chart.append(item);
  }
  return chart;
}

export function studentProgress(student) {
  const data = student?.stats;
  const wrap = el('div', 'mt-progress-detail mt-stack');
  wrap.append(el('h4', '', student?.name ?? 'Student progress'));
  if (!data || typeof data !== 'object') {
    const message = data === 'pro_ended' ? 'Their Pro plan has ended, so progress is not available.' : 'This student is not sharing progress.';
    wrap.append(el('p', 'mt-note mt-empty', message)); return wrap;
  }
  const rules = pct(data.rules_followed_pct);
  wrap.append(progressMetrics([
    ['Rules kept · last 30 days', rules === null ? 'Not enough data' : rules + '%'],
    ['Journal days · last 30 days', (data.journal_days_30 ?? 0) + ' / 30'],
    ['Current streak', (data.streak?.current ?? 0) + ' days'],
    ['Best streak', (data.streak?.best ?? 0) + ' days'],
  ]));
  const time = section('Weekly rule adherence', el('p', 'mt-note', 'Share of recorded checks kept. Weeks run Monday to Sunday; N/A means no checks.'), weekPlot(data.weekly_rules_pct ?? []));
  const mistakes = (data.mistakes_30d ?? []).filter(m => Number.isFinite(+m.n) && +m.n > 0);
  const habits = section('Mistake tags · last 30 days', mistakes.length ? barList(mistakes.map(m => [m.kind, +m.n, m.n]), Math.max(...mistakes.map(m => +m.n))) : el('p', 'mt-note mt-empty', 'No mistake tags recorded.'));
  const plots = el('div', 'mt-tool-grid'); plots.append(time, habits); wrap.append(plots);
  const results = data.results;
  const resultCopy = results === 'not_enough_data' ? 'Not enough closed trades to show results.' : 'This student hasn’t shared results.';
  const setupRows = Array.isArray(data.setups) ? data.setups.filter(s => Number.isFinite(+s.n) && +s.n > 0) : null;
  const detail = el('div', 'mt-tool-grid');
  detail.append(
    section('Trading results', results && typeof results === 'object' ? progressMetrics([
      ['Win rate', results.win_rate_pct == null ? 'N/A' : results.win_rate_pct + '%'],
      ['Average R', results.avg_r], ['Cumulative R', results.cumulative_r],
    ]) : el('p', 'mt-note', resultCopy)),
    section('Setups', setupRows?.length ? barList(setupRows.map(s => [s.setup || 'Untagged', +s.n, s.n]), Math.max(...setupRows.map(s => +s.n))) : el('p', 'mt-note', setupRows ? 'No closed trades with setups yet.' : 'This student hasn’t shared setups.')),
  );
  wrap.append(detail); return wrap;
}

export function progressRoster(roster, request, initialId, openFeedback) {
  const box = section('Individual progress', el('p', 'mt-note', 'Pick a student to see the journal data they’ve chosen to share. Profile views are logged.'));
  box.openStudent = () => {};
  if (!roster.length) {
    box.append(el('p', 'mt-note mt-empty', 'No students are sharing progress yet.')); return box;
  }
  const select = el('select');
  select.append(new Option('Choose a student', ''));
  for (const student of roster) select.append(new Option(student.name, student.id));
  const label = el('label', 'mt-field'); label.append(el('span', '', 'Student'), select);
  const result = el('div', 'mt-stack');
  let version = 0;
  const load = async () => {
    const id = select.value, current = ++version;
    result.replaceChildren();
    if (!id) return;
    const status = el('p', 'mt-note', 'Loading student progress…'); status.setAttribute('role', 'status'); result.append(status);
    try {
      const data = await request('/api/mentorship?view=dashboard&' + new URLSearchParams({ id }), 'GET');
      if (current !== version) return;
      const student = data.students?.find(s => s.id === id);
      result.replaceChildren(data.frozen ? el('p', 'mt-note', 'Progress is unavailable while this space is read-only.') : studentProgress(student));
      if (!data.frozen && student?.stats && typeof student.stats === 'object' && openFeedback) {
        result.append(btn('Write feedback', 'btn-primary', () => openFeedback(id)));
      }
    } catch {
      if (current === version) result.replaceChildren(el('p', 'mt-note', 'Could not load this student’s progress.'), btn('Try again', 'btn-secondary', load));
    }
  };
  box.openStudent = (id) => {
    if (!roster.some(s => s.id === id)) return;
    select.value = id; focusTarget(select); return load();
  };
  select.addEventListener('change', load);
  box.append(label, result);
  if (initialId && roster.some(s => s.id === initialId)) { select.value = initialId; void load(); }
  return box;
}
