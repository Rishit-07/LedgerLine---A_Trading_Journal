import { el, btn, connectTabs } from './ui.js';
import { studentHome } from './student-home.js';
import { studentProgress } from './progress.js';
import { dt } from './tools.js';

const tp = '/api/mentor-tools';
const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });

/** Thirty days of journaling as a grid of ticks and crosses, oldest first. */
function journalGrid(dates = []) {
  const done = new Set(dates), grid = el('ol', 'sv-days'); grid.setAttribute('aria-label', 'Journaling in the last 30 days');
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5), key = d.toISOString().slice(0, 10), yes = done.has(key);
    const li = el('li', yes ? 'sv-day sv-yes' : 'sv-day', yes ? '✓' : '×'); li.title = `${day.format(new Date(key + 'T00:00:00Z'))}: ${yes ? 'journaled' : 'no journal'}`; li.setAttribute('aria-label', li.title); grid.append(li);
  }
  return grid;
}

function journal(j, level2) {
  const box = el('div', 'mt-view-stack');
  if (j === 'not_shared') {
    box.append(el('p', 'n-in mt-banner', 'This student has not shared their journal. They can turn on Level 3 under Sharing & privacy, and you can ask them to.'));
    return box;
  }
  box.append(el('p', 'mt-note', 'Their full journal, read only. Every time you open it is logged where they can read it.'));
  const trades = el('section', 'mt-block'); trades.append(el('h4', '', 'Trades'));
  if (!j.trades.length) trades.append(el('p', 'mt-note mt-empty', 'No trades yet.'));
  for (const t of j.trades) {
    const row = el('div', 'n-in mt-row'); const info = el('div', 'mt-row-copy');
    info.append(el('strong', '', `${t.symbol} · ${t.side}`), el('small', '', ` ${t.setup || 'No setup'} · ${dt(t.opened_at)}${t.closed_at ? '' : ' · open'}`));
    if (level2 && typeof t.r === 'number') info.append(el('small', '', ` · ${t.r > 0 ? '+' : ''}${Math.round(t.r * 100) / 100} R`));
    row.append(info); trades.append(row);
  }
  const notes = el('section', 'mt-block'); notes.append(el('h4', '', 'Journal notes'));
  if (!j.entries.length) notes.append(el('p', 'mt-note mt-empty', 'No journal notes yet.'));
  for (const e of j.entries) {
    const art = el('article', 'n-in mt-record');
    art.append(el('p', 'mt-note', `${day.format(new Date(e.day + 'T00:00:00Z'))}${e.symbol ? ' · ' + e.symbol : ''}${e.rest ? ' · rest day' : ''}${e.mood ? ' · ' + e.mood : ''}`), el('p', 'mt-prose', e.note || '(no note)'));
    if (e.tags?.length) art.append(el('small', 'mt-note', e.tags.map((t) => '#' + t).join(' ')));
    notes.append(art);
  }
  const both = el('div', 'mt-tool-grid'); both.append(trades, notes); box.append(both); return box;
}

/** A mentor looks at one student the way the student sees their own space, plus the numbers and (Level 3) the journal. */
export async function openStudentView(root, { request, membershipId, onBack, mentorName, spaceName }) {
  root.replaceChildren(btn('← Back to members', 'btn-secondary', onBack));
  const status = el('p', 'mt-note', 'Loading…'); status.setAttribute('role', 'status'); root.append(status);
  let d; try { d = await request(`${tp}?view=student&id=${encodeURIComponent(membershipId)}`, 'GET'); } catch (e) { status.textContent = e.message; return; }
  status.remove();
  root.append(el('h3', '', d.student.name), el('p', 'n-in mt-banner', 'You are looking at this as a mentor. It is read only, and this view is logged where the student can read it.'));
  const names = [['screen', 'Their screen'], ['numbers', 'Analytics'], ['journal', 'Journal']];
  const tabs = el('div', 'mt-tabs'), panels = {}, bs = {}; let cur = 'screen';
  for (const [k, label] of names) { const b = el('button', 'btn btn-secondary', label); b.type = 'button'; b.setAttribute('role', 'tab'); b.addEventListener('click', () => { cur = k; for (const [n] of names) panels[n].hidden = n !== k; select(k); }); bs[k] = b; tabs.append(b); panels[k] = el('div'); panels[k].hidden = k !== cur; }
  const select = connectTabs(tabs, bs, panels, 'student-view', cur);
  root.append(tabs, ...Object.values(panels));
  studentHome(panels.screen, { request, data: d.home, readOnlyView: true, title: `${d.student.name}'s learning`, membership: { mentor_name: mentorName || 'Your mentor', space_name: spaceName || 'Your space' } });
  const nums = el('div', 'mt-view-stack'); nums.append(studentProgress({ name: d.student.name, stats: d.stats }));
  if (Array.isArray(d.stats.journal_dates_30)) { const blk = el('section', 'mt-block'); blk.append(el('h4', '', 'Journaling, last 30 days'), journalGrid(d.stats.journal_dates_30)); nums.append(blk); }
  panels.numbers.append(nums);
  panels.journal.append(journal(d.journal, d.student.level2));
}
