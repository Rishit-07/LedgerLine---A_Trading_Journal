import { createMeet, googleMeetReady } from './google-meet.js';
import { el, btn, field, fail, connectTabs } from './ui.js';
import { focusTarget, mentorWeek } from './workflow.js';
import { progressRoster } from './progress.js';
import { toast } from '../notifications/toast.js';

const tp = '/api/mentor-tools';
export const dt = (v) => new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const input = (type = 'text', ph = '') => { const i = el('input'); i.type = type; i.placeholder = ph; return i; };
const area = (ph = '') => { const a = el('textarea'); a.rows = 3; a.placeholder = ph; return a; };
const section = (title, ...kids) => { const s = el('section', 'mt-block'); s.append(el('h4', '', title), ...kids); return s; };
const empty = (text) => el('p', 'mt-note mt-empty', text);
const stack = () => el('div', 'mt-stack');
const compose = (label, ...kids) => {
  const d = el('details', 'n-in mt-disclosure');
  d.append(el('summary', '', label), ...kids);
  return d;
};
const stats = (pairs) => {
  const box = el('dl', 'mt-metrics');
  for (const [label, value] of pairs) {
    const item = el('div', 'n-in mt-stat');
    item.append(el('dt', 'mt-note', label), el('dd', '', String(value))); box.append(item);
  }
  return box;
};
const list = stack;
export function download({ file, type, text }) {
  const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` })); a.download = file; document.body.append(a); a.click(); a.remove();
}
export const gcal = (s) => {
  const f = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const end = new Date(new Date(s.starts_at).getTime() + 36e5);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(s.title)}&dates=${f(s.starts_at)}/${f(end)}&details=${encodeURIComponent('Open Ledgerline > Mentorship to get the join link. It opens 15 minutes before the start.')}`;
};

/** Mentor side: Cohort, Students, Feedback, Admin. */
export function mentorTools(root, { request, readOnly, studentId }) {
  const names = ['Cohort', 'Students', 'Feedback', 'Admin']; let cur = 'Cohort';
  const tabs = el('div', 'mt-tabs mt-tools-tabs'); const body = stack();
  const bs = {}, panels = {}; let version = 0;
  let feedbackMembership = '', feedbackRecipient = '';
  const post = async (payload, msg) => { const r = await request(tp, 'POST', payload); if (msg) toast(msg); return r; };
  const show = async (k) => {
    const current = ++version;
    const keepFocus = panelHasFocus(k);
    cur = k; selectTab(k);
    const panel = panels[k];
    for (const name of names) panels[name].hidden = name !== k;
    const loading = el('p', 'mt-note', 'Loading…'); loading.setAttribute('role', 'status'); panel.replaceChildren(loading);
    try {
      const content = await ({ Cohort: cohort, Students: students, Feedback: feedback, Admin: admin })[k]();
      if (current === version) { panel.replaceChildren(content); if (keepFocus && document.activeElement === document.body) panel.focus({ preventScroll: true }); }
    } catch (e) { if (current === version) panel.replaceChildren(el('p', 'mt-msg', e.message), btn('Try again', 'btn-secondary', () => show(k))); }
  };
  const panelHasFocus = (name) => panels[name].contains(document.activeElement);
  for (const n of names) {
    const b = el('button', 'btn btn-secondary', n); b.type = 'button'; b.addEventListener('click', () => { if (n !== cur) void show(n); });
    bs[n] = b; tabs.append(b); panels[n] = el('div'); body.append(panels[n]);
  }
  const selectTab = connectTabs(tabs, bs, panels, 'tools', cur);
  tabs.setAttribute('aria-label', 'Mentor tools sections');
  root.replaceChildren(el('h3', '', 'Mentor tools'), el('p', 'mt-note', 'Prepare sessions, review student work, and send feedback.'), tabs, body);
  if (readOnly) root.insertBefore(el('p', 'mt-note', 'Your space is read-only, so you can look but not change anything.'), tabs);
  const again = () => show(cur);
  const form = (fields, label, build, msg) => {
    const box = el('div', 'mt-editor'); const checks = fields.filter((f) => f.check);
    for (const f of fields) box.append(f);
    box.append(btn(label, 'btn-primary', async () => { if (checks.map((f) => f.check()).includes(false)) return; await post(build(), msg); await again(); }));
    return box;
  };

  async function cohort() {
    const d = await request(tp, 'GET');
    const page = stack(), wrap = el('div', 'mt-tool-grid');
    const sessions = new Map(), reviews = new Map();
    const { reviews: awaiting, nextSession } = mentorWeek(d);
    // Announcements
    const annField = field('Post to your space', area('Process only. No prices, entries or targets.'), true);
    const annBody = annField.querySelector('textarea'); const pinned = input('checkbox'); const sched = input('datetime-local');
    const annList = list();
    for (const a of d.announcements) {
      const row = el('div', 'mt-row'); row.append(el('p', '', `${a.pinned ? 'Pinned: ' : ''}${a.body}`), el('p', 'mt-note', new Date(a.publish_at) > new Date() ? `Goes out ${dt(a.publish_at)}` : dt(a.publish_at)));
      if (!readOnly) { const bt = el('div', 'btn-row'); bt.append(btn(a.pinned ? 'Unpin' : 'Pin', 'btn-secondary', async () => { await post({ action: 'pin', id: a.id, pinned: !a.pinned }); await again(); }), btn('Delete', 'btn-secondary', async () => { await post({ action: 'delete_announcement', id: a.id }); await again(); })); row.append(bt); }
      annList.append(row);
    }
    if (!d.announcements.length) annList.append(empty('No announcements yet.'));
    const postEditor = form([annField, field('Pin to the top', pinned), field('Send later (optional)', sched)], 'Post', () => ({ action: 'announce', body: annBody.value, pinned: pinned.checked, publish_at: sched.value ? new Date(sched.value).toISOString() : undefined }), 'Posted.');
    wrap.append(section('Announcements', annList, ...(readOnly ? [] : [compose('Write an announcement', postEditor)])));
    // Live sessions
    const sess = list();
    for (const s of d.sessions) {
      const row = el('div', 'mt-row'); row.append(el('strong', '', s.title), el('p', 'mt-note', `${dt(s.starts_at)}. ${s.registered} registered${s.capacity ? ` of ${s.capacity} seats` : ''}, ${s.joined} joined`));
      if (s.description) row.append(el('p', 'mt-prose', s.description));
      if (s.guests.length) row.append(el('p', 'mt-note', 'Registered: ' + s.guests.map((g) => g.name + (g.joined ? ' (joined)' : '')).join(', ')));
      const bt = el('div', 'btn-row'); const a = el('a', 'btn btn-secondary', 'Open link'); a.href = s.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; bt.append(a);
      bt.append(btn('Add to calendar file', 'btn-secondary', async () => download(await request(`${tp}?view=ics&id=${s.id}`, 'GET'))));
      if (!readOnly) bt.append(btn('Cancel session', 'btn-secondary', async () => { if (confirm('Cancel this session? Registered students lose their seat.')) { await post({ action: 'delete_session', id: s.id }); await again(); } }));
      row.append(bt); sess.append(row); sessions.set(s.id, row);
    }
    const sTitle = field('Title', input(), true), sWhen = field('Starts', input('datetime-local'), true), sLink = field('Meeting link (Meet, Teams, Zoom or Chat Space)', input('url', 'https://meet.google.com/abc-defg-hij'), true), sSeats = field('Seats (empty for no limit)', input('number')), sDesc = field('What will you cover', area());
    let meetBtn = el('a', 'btn btn-secondary', 'Create a Meet'); meetBtn.href = 'https://meet.new'; meetBtn.target = '_blank'; meetBtn.rel = 'noopener noreferrer';
    if (googleMeetReady()) {
      meetBtn = btn('Create a Meet with Google', 'btn-secondary', async () => {
        const title = sTitle.querySelector('input').value.trim(), when = sWhen.querySelector('input').value;
        if (!title || !when) { toast('Add the title and start time first.'); return; }
        try { sLink.querySelector('input').value = await createMeet({ title, startsAt: new Date(when) }); toast('Meet link added. It is also on your Google Calendar.'); }
        catch (e) { toast(e.message); }
      });
    }
    if (!d.sessions.length) sess.append(empty('No sessions scheduled.'));
    const scheduleEditor = compose('Schedule a session', form([sTitle, sWhen, sLink, sSeats, sDesc], 'Schedule session', () => ({ action: 'session', title: sTitle.querySelector('input').value, starts_at: new Date(sWhen.querySelector('input').value).toISOString(), link: sLink.querySelector('input').value, capacity: sSeats.querySelector('input').value, description: sDesc.querySelector('textarea').value }), 'Session scheduled. Students were told.'), meetBtn, el('p', 'mt-note', googleMeetReady() ? 'Sign in with Google once per link. Ledgerline does not keep your Google access.' : 'Start an instant meeting and paste its link above.'));
    wrap.append(section('Live sessions', el('p', 'mt-note', 'Students register for a session. The link stays hidden until they have registered, and it opens 15 minutes before the start. You see who registered and who joined.'), sess,
      ...(readOnly ? [] : [scheduleEditor])));
    // Assignments
    const asg = list();
    for (const a of d.assignments) {
      const row = el('div', 'mt-row'); row.append(el('strong', '', a.title), el('p', 'mt-note', a.due_at ? `Due ${dt(a.due_at)}` : 'No due date'));
      for (const sub of a.submissions) {
        const sr = el('div', 'mt-review-submission'); sr.append(el('strong', '', sub.name), el('p', 'mt-prose', sub.body));
        if (sub.status === 'reviewed') sr.append(el('p', 'mt-note', `Reviewed: ${sub.review_note || 'done'}`));
        else if (!readOnly) {
          const note = area('Give them one thing to work on next'); note.maxLength = 1000;
          sr.append(field('Feedback for ' + sub.name, note), btn('Send review', 'btn-secondary', async () => {
            await post({ action: 'review', assignment_id: a.id, student_id: sub.student_id, note: note.value }, 'Review sent. It counts as a journaling day for them.');
            await again();
          }));
          reviews.set(sub, note);
        }
        row.append(sr);
      }
      asg.append(row);
    }
    const aT = field('Title', input(), true), aB = field('What to do', area()), aD = field('Due (optional)', input('datetime-local'));
    if (!d.assignments.length) asg.append(empty('No assignments yet.'));
    wrap.append(section('Assignments', asg, ...(readOnly ? [] : [compose('Create an assignment', form([aT, aB, aD], 'Give assignment', () => ({ action: 'assignment', title: aT.querySelector('input').value, body: aB.querySelector('textarea').value, due_at: aD.querySelector('input').value ? new Date(aD.querySelector('input').value).toISOString() : undefined }), 'Assignment sent.'))])));
    // Agenda
    const ag = field('This week', area('One line per day. Example: Mon: review last week'), true);
    wrap.append(section('Weekly agenda', d.agenda[0] ? el('p', 'mt-prose', d.agenda[0].body) : empty('No agenda yet.'), ...(readOnly ? [] : [compose('Write the weekly agenda', ag, btn('Save agenda', 'btn-primary', async () => { if (!ag.check()) return; const m = new Date(); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); await post({ action: 'agenda', week_start: m.toISOString().slice(0, 10), body: ag.querySelector('textarea').value }, 'Agenda saved.'); await again(); }))])));
    // Resources
    const rs = list(); for (const r of d.resources) { const row = el('div', 'mt-row'); const a = el('a', '', `${r.folder}: ${r.title}`); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; row.append(a); if (!readOnly) row.append(btn('Remove', 'btn-secondary', async () => { await post({ action: 'delete_resource', id: r.id }); await again(); })); rs.append(row); }
    const rF = el('select'); for (const f of d.folders) rF.append(new Option(f, f)); const rT = field('Title', input(), true), rU = field('Link (https)', input('url'), true);
    if (!d.resources.length) rs.append(empty('No resources yet.'));
    wrap.append(section('Resources', rs, ...(readOnly ? [] : [compose('Add a resource', form([field('Folder', rF), rT, rU], 'Add resource', () => ({ action: 'resource', folder: rF.value, title: rT.querySelector('input').value, url: rU.querySelector('input').value }), 'Added.'))])));
    // Rules
    const ru = field('House rules', area(), true); ru.querySelector('textarea').value = d.rules ?? ''; const wm = field('Welcome message', area()); wm.querySelector('textarea').value = d.welcome ?? '';
    wrap.append(section('House rules',
      d.rules ? el('p', 'mt-prose', d.rules) : empty('No house rules yet.'),
      ...(readOnly ? [] : [compose('Edit rules and welcome message', form([ru, wm], 'Save rules', () => ({ action: 'rules', rules: ru.querySelector('textarea').value, welcome: wm.querySelector('textarea').value }), 'Rules saved.'))])));
    if (!readOnly) {
      const sessionBrief = nextSession
        ? section('Next session', el('strong', '', nextSession.title), el('p', 'mt-note', `${dt(nextSession.starts_at)} · ${nextSession.registered}${nextSession.capacity ? ' / ' + nextSession.capacity : ''} registered`), btn('Open session details', 'btn-secondary', () => focusTarget(sessions.get(nextSession.id))))
        : section('Next session', empty('No upcoming sessions.'), btn('Plan a session', 'btn-secondary', () => { scheduleEditor.open = true; focusTarget(sTitle.querySelector('input')); }));
      const heading = awaiting.length ? `Work to review (${awaiting.length})` : 'Work to review';
      const reviewBrief = section(heading);
      if (!awaiting.length) reviewBrief.append(empty('You’re caught up on the submissions shown here.'));
      else {
        const queue = el('ul', 'mt-flow-list');
        for (const { assignment, submission } of awaiting) {
          const row = el('li', 'mt-flow-row');
          const copy = el('div'); copy.append(el('strong', '', submission.name), el('p', 'mt-note', assignment.title));
          const action = btn('Review', 'btn-secondary', () => focusTarget(reviews.get(submission)));
          action.setAttribute('aria-label', `Review ${assignment.title} from ${submission.name}`);
          row.append(copy, action); queue.append(row);
        }
        const visible = el('ul', 'mt-flow-list');
        visible.append(...[...queue.children].slice(0, 3));
        reviewBrief.append(visible);
        if (queue.children.length) reviewBrief.append(compose(`Show ${queue.children.length} more`, queue));
      }
      const checkin = section('Needs a check-in');
      try {
        const sd = await request(tp + '?view=students', 'GET');
        const quiet = sd.frozen ? [] : (sd.nudge ?? []).filter((n) => n.id);
        if (!quiet.length) checkin.append(empty(sd.banner?.seen ? 'Everyone who shares is on track.' : 'Nobody is sharing progress yet.'));
        else {
          const q = el('ul', 'mt-flow-list');
          for (const n of quiet.slice(0, 3)) {
            const row = el('li', 'mt-flow-row'); const copy = el('div'); copy.append(el('strong', '', n.name), el('p', 'mt-note', n.reason));
            const go = btn('View progress', 'btn-secondary', () => {
              studentId = n.id;
              void show('Students');
              bs.Students.focus();
            });
            go.setAttribute('aria-label', 'View progress for ' + n.name); row.append(copy, go); q.append(row);
          }
          checkin.append(q);
        }
      } catch { checkin.append(empty('Progress is unavailable right now.')); }
      const brief = el('div', 'mt-week-brief');
      brief.append(sessionBrief, reviewBrief, checkin);
      page.append(el('h4', 'mt-workflow-title', 'Cohort at a glance'), brief);
    }
    page.append(wrap);
    return page;
  }

  async function students() {
    const wrap = stack();
    if (readOnly) { wrap.append(empty('Student progress is unavailable while this space is read-only.')); return wrap; }
    const d = await request(tp + '?view=students', 'GET');
    if (d.frozen) { wrap.append(empty('Student progress is unavailable while this space is read-only.')); return wrap; }
    wrap.append(el('p', 'n-in mt-row', `You can see ${d.banner.seen} of ${d.banner.total} students. The rest chose not to share, or their Pro plan lapsed.`));
    if (d.tiles) wrap.append(stats([['Average rules kept', d.tiles.avg_rules_pct == null ? 'Not enough data' : d.tiles.avg_rules_pct + '%'], ['Average journal days (30 days)', d.tiles.avg_journal_days], ['Could use a check-in', d.tiles.needs_nudge]]));
    const individual = progressRoster(d.roster ?? [], request, studentId, (id) => {
      feedbackMembership = id; feedbackRecipient = ''; return show('Feedback').then(() => focusTarget(panels.Feedback));
    });
    studentId = '';
    if (d.nudge.length) {
      const queue = el('ul', 'mt-flow-list');
      for (const n of d.nudge) {
        const row = el('li', 'mt-flow-row');
        const copy = el('div'); copy.append(el('strong', '', n.name), el('p', 'mt-note', n.reason));
        const action = btn('View progress', 'btn-secondary', () => individual.openStudent(n.id));
        action.setAttribute('aria-label', 'View progress for ' + n.name);
        row.append(copy); if (n.id) row.append(action); queue.append(row);
      }
      wrap.append(section('Students who could use a check-in', queue));
    }
    wrap.append(individual);
    if (d.heatmap.hidden) wrap.append(el('p', 'mt-note', 'The mistake heat map shows once 3 students share, so no one can be picked out.'));
    else {
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; const t = el('table', 'mt-table'); t.append(Object.assign(el('caption', '', 'Mistakes by tag and weekday, last 8 weeks')));
      const kinds = [...new Set(d.heatmap.cells.map((c) => c.kind))]; const hr = el('tr'); hr.append(el('th', '', 'Tag'), ...days.map((x) => el('th', '', x))); t.append(hr);
      const max = Math.max(1, ...d.heatmap.cells.map(c => Number(c.n)));
      for (const k of kinds) {
        const r = el('tr'); const rowhead = el('th', '', k); rowhead.scope = 'row'; r.append(rowhead);
        for (let i = 0; i < 7; i++) {
          const n = Number(d.heatmap.cells.find((c) => c.kind === k && Number(c.dow) === i)?.n ?? 0);
          const cell = el('td', 'mt-heat-cell', String(n)); cell.style.setProperty('--mt-heat', (n / max * 38) + '%'); r.append(cell);
        }
        t.append(r);
      }
      if (!kinds.length) { t.hidden = true; wrap.append(empty('No mistakes tagged in the last 8 weeks.')); }
      const scroller = el('div', 'mt-table-scroll'); scroller.tabIndex = 0; scroller.setAttribute('role', 'region'); scroller.setAttribute('aria-label', 'Mistake heat map'); scroller.append(t); wrap.append(scroller);
    }
    if (d.banner.seen) wrap.append(btn('Export CSV', 'btn-secondary', async () => { download(await request(tp + '?view=export', 'GET')); toast('Exported. This is logged.'); }));
    return wrap;
  }

  async function feedback() {
    const [d, dash] = await Promise.all([request(tp + '?view=feedback', 'GET'), request(tp + '?view=roster', 'GET')]);
    const wrap = el('div'); wrap.style.display = 'grid'; wrap.style.gap = '12px'; wrap.append(el('p', 'mt-note', d.scale));
    const pick = el('select');
    pick.append(new Option('Choose a student', ''));
    for (const s of dash.students) pick.append(new Option(s.name ?? 'Student', s.student_id));
    const requested = dash.students.find(s => s.id === feedbackMembership)?.student_id ?? feedbackRecipient;
    pick.value = dash.students.some(s => s.student_id === requested) ? requested : '';
    feedbackMembership = '';
    pick.addEventListener('change', () => { feedbackRecipient = pick.value; });
    const keys = [['plan_quality', 'Plan quality'], ['risk_rules', 'Risk rules'], ['review_depth', 'Review depth'], ['consistency', 'Consistency']]; const ins = {};
    const note = field('Note the student will see', area('What went well? What should they do next?')); note.querySelector('textarea').maxLength = 1000;
    const fs = []; for (const [k, l] of keys) { ins[k] = input('number'); ins[k].min = 0; ins[k].max = 5; ins[k].value = 3; fs.push(field(l + ' (0 to 5)', ins[k])); }
    if (!readOnly && dash.students.length) {
      wrap.append(field('Student', pick));
      const rubric = el('div', 'mt-rubric'); rubric.append(...fs);
      wrap.append(section('Process rubric', rubric, note, btn('Send feedback', 'btn-primary', async () => {
        if (!pick.value) { toast('Choose a student first.'); pick.focus(); return; }
        if (keys.some(([k]) => ins[k].value === '' || !ins[k].checkValidity())) { toast('Enter a whole number from 0 to 5 for each score.'); return; }
        feedbackRecipient = pick.value;
        await post({ action: 'rubric', student_id: pick.value, note: note.querySelector('textarea').value, ...Object.fromEntries(keys.map(([k]) => [k, Number(ins[k].value)])) }, 'Feedback sent.'); await again(); })));
    } else if (!readOnly) wrap.append(empty('Students appear here when they’re eligible for feedback.'));
    const nb = field('Private note (only you see it)', area()); if (!readOnly && dash.students.length) { const sync = () => { nb.querySelector('textarea').value = d.notes.find((n) => n.student_id === pick.value)?.body ?? ''; }; pick.addEventListener('change', sync); sync(); wrap.append(section('Private notes', nb, btn('Save note', 'btn-secondary', async () => { if (!pick.value) { toast('Choose a student first.'); pick.focus(); return; } feedbackRecipient = pick.value; await post({ action: 'note', student_id: pick.value, body: nb.querySelector('textarea').value }, 'Saved.'); await again(); }))); }
    const hist = list(); for (const r of d.rubrics.slice(0, 10)) hist.append(el('p', 'mt-note', `${r.name}: plan ${r.plan_quality}, risk ${r.risk_rules}, review ${r.review_depth}, consistency ${r.consistency} on ${dt(r.created_at)}`));
    if (!d.rubrics.length) hist.append(empty('No feedback sent yet.'));
    wrap.append(section('Recent feedback', hist));
    return wrap;
  }

  async function admin() {
    const [a, r] = await Promise.all([request(tp + '?view=audit', 'GET'), request(tp + '?view=reports', 'GET')]);
    const wrap = el('div'); wrap.style.display = 'grid'; wrap.style.gap = '12px';
    const al = list(); for (const i of a.items) al.append(el('p', 'mt-note', `${dt(i.at)}: ${i.action.replaceAll('_', ' ')}${i.detail ? ' (' + i.detail + ')' : ''}`)); if (!a.items.length) al.append(el('p', 'mt-note', 'Nothing yet.'));
    const rl = list(); for (const i of r.items) rl.append(el('p', 'mt-note', `${dt(i.created_at)}: ${i.category}. Status ${i.status}. Who reported is never shown.`)); if (!r.items.length) rl.append(el('p', 'mt-note', 'No reports.'));
    wrap.append(section('Activity log', al), section('Reports about your space', rl)); return wrap;
  }
  void show(studentId ? 'Students' : 'Cohort');
}

/** Student side: what the mentor shared, plus register and join for live sessions. */
export async function fromMentor(root, { request }) {
  const box = stack();
  const status = el('p', 'mt-note', 'Loading mentor updates…'); status.setAttribute('role', 'status'); box.append(status);
  root.append(el('h3', '', 'From your mentor'), el('p', 'mt-note', 'See what’s coming up and what to work on next.'), box);
  const load = async () => {
    let d; try { d = await request(tp + '?view=feed', 'GET'); } catch { box.replaceChildren(el('p', 'mt-note', 'Mentor updates are unavailable right now.'), btn('Try again', 'btn-secondary', load)); return; }
    box.replaceChildren();
    if (d.read_only) box.append(el('p', 'n-in mt-row', 'This space is read-only. You can view updates and cancel existing registrations, but you cannot register for or join sessions or submit assignments.'));
    if (d.welcome || d.rules) {
      const guide = section('Space guide');
      if (d.welcome) guide.append(el('p', 'mt-prose', d.welcome));
      if (d.rules) guide.append(compose('House rules', el('p', 'mt-prose', d.rules)));
      box.append(guide);
    }
    const updates = section('Weekly agenda', ...(d.agenda ? [
      ...(d.agenda.week_start ? [el('p', 'mt-note', 'Week of ' + new Date(String(d.agenda.week_start).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }))] : []),
      el('p', 'mt-prose', d.agenda.body),
    ] : [empty('No weekly agenda yet.')]));
    const announcements = section('Announcements');
    for (const a of d.announcements) {
      const article = el('article', 'n-in mt-record');
      article.append(el('p', 'mt-note', `${a.pinned ? 'Pinned · ' : ''}${dt(a.publish_at)}`), el('p', 'mt-prose', a.body));
      announcements.append(article);
    }
    if (!d.announcements.length) announcements.append(empty('No announcements yet.'));
    const grid = el('div', 'mt-tool-grid');
    grid.append(updates, announcements);
    box.append(grid);
    const sess = section('Live sessions');
    if (!d.sessions.length) sess.append(empty('No sessions scheduled.'));
    for (const s of d.sessions) {
      const row = el('div', 'mt-row'); row.append(el('strong', '', s.title), el('p', 'mt-note', `${dt(s.starts_at)}. ${s.registered}${s.capacity ? ` of ${s.capacity}` : ''} registered`));
      if (s.description) row.append(el('p', '', s.description));
      const bt = el('div', 'btn-row');
      if (!s.is_registered && d.read_only) bt.append(el('p', 'mt-note', 'Registration paused.'));
      else if (!s.is_registered && s.capacity && s.registered >= s.capacity) bt.append(el('p', 'mt-banner', 'All seats are taken.'));
      else if (!s.is_registered) bt.append(btn('Register', 'btn-primary', async () => { await request(tp, 'POST', { action: 'register', session_id: s.id }); toast('You are registered. The link opens 15 minutes before the start.'); await load(); }));
      else {
        const start = new Date(s.starts_at).getTime(), open = Date.now() >= start - 15 * 60000;
        if (d.read_only) bt.append(el('p', 'mt-note', 'Joining is paused.'));
        else bt.append(btn(open ? 'Join session' : 'Registered. Link opens 15 min before', open ? 'btn-primary' : 'btn-secondary', async () => {
          if (!open) { toast(`The link opens at ${new Date(start - 15 * 60000).toLocaleTimeString('en-IN', { timeStyle: 'short' })}.`); return; }
          const r = await request(tp, 'POST', { action: 'join_session', session_id: s.id }); window.open(r.link, '_blank', 'noopener,noreferrer');
        }));
        const g = el('a', 'btn btn-secondary', 'Add to Google Calendar'); g.href = gcal(s); g.target = '_blank'; g.rel = 'noopener noreferrer'; bt.append(g);
        bt.append(btn('Calendar file', 'btn-secondary', async () => download(await request(`${tp}?view=ics&id=${s.id}`, 'GET'))));
        bt.append(btn('Cancel registration', 'btn-secondary', async () => { await request(tp, 'POST', { action: 'unregister', session_id: s.id }); toast('Registration cancelled.'); await load(); }));
      }
      row.append(bt); sess.append(row);
    }
    box.append(sess);
    {
      const as = section('Assignments');
      if (!d.assignments.length) as.append(empty('No assignments yet.'));
      for (const a of d.assignments) {
        const row = el('div', 'mt-row'); row.classList.add('mt-record');
        row.append(el('strong', '', a.title), el('p', 'mt-note', a.due_at ? 'Due ' + dt(a.due_at) : 'No due date'), el('p', 'mt-prose', a.body ?? ''));
        if (a.status === 'reviewed') row.append(el('p', 'mt-note', `Reviewed: ${a.review_note || 'done'}`));
        else if (!d.read_only) { const ans = area('Your answer'); ans.value = a.my_answer ?? ''; row.append(field('Your answer', ans), btn(a.status ? 'Update answer' : 'Submit answer', 'btn-primary', async () => { if (!ans.value.trim()) { toast('Write your answer first.'); return; } await request(tp, 'POST', { action: 'submit', assignment_id: a.id, body: ans.value }); toast('Submitted.'); await load(); })); }
        as.append(row);
      }
      box.append(as);
    }
    { const rs = section('Resources'); if (!d.resources.length) rs.append(empty('No resources shared yet.')); for (const r of d.resources) { const a = el('a', '', `${r.folder}: ${r.title}`); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; rs.append(a); } box.append(rs); }
    {
      const f = section('Feedback on your process');
      if (!d.feedback.length) f.append(empty('Feedback from your mentor will appear here.'));
      const older = compose('Show earlier feedback');
      for (const [index, r] of d.feedback.entries()) {
        const article = el('article', 'mt-record');
        article.append(el('p', 'mt-note', dt(r.created_at)), stats([['Plan quality', r.plan_quality + '/5'], ['Risk rules', r.risk_rules + '/5'], ['Review depth', r.review_depth + '/5'], ['Consistency', r.consistency + '/5']]));
        if (r.note) article.append(el('p', 'mt-prose', r.note));
        (index < 5 ? f : older).append(article);
      }
      if (d.feedback.length > 5) f.append(older);
      box.append(f);
    }
  };
  await load();
}
