import { focusTarget, groupResources, studentNext } from './workflow.js';
import { el, btn, field } from './ui.js';
import { toast } from '../notifications/toast.js';
import { dt, gcal, download } from './tools.js';
import { mentorProfileCard } from './mentor-profile.js';
import './student-home.css';

const tp = '/api/mentor-tools';
const FILTERS = [['all', 'All'], ['sessions', 'Sessions'], ['work', 'Assignments'], ['resources', 'Resources'], ['feedback', 'Feedback']];
const SCALE = [['plan_quality', 'Plan quality'], ['risk_rules', 'Risk rules'], ['review_depth', 'Review depth'], ['consistency', 'Consistency']];

/** A small hand-scribbled mark for a list row, different for each title, drawn on a dark disc. */
function scribble(seed) {
  let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296);
  let d = ''; for (let i = 0; i < 9; i++) d += `${i ? 'L' : 'M'}${(6 + rnd() * 36).toFixed(1)} ${(6 + rnd() * 36).toFixed(1)}`;
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 48 48'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', d); svg.append(path);
  const wrap = el('span', 'sh-thumb'); wrap.append(svg); return wrap;
}
function underline() {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 160 22'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('sh-scribble');
  p.setAttribute('d', 'M3 15C30 6 56 5 82 9S130 16 157 6M8 19C40 13 70 13 100 15'); svg.append(p); return svg;
}
const pill = (text, cls = '') => el('span', 'sh-pill ' + cls, text);
const group = (title, kind, ...kids) => { const s = el('section', 'sh-group'); s.dataset.kind = kind; s.append(el('h4', '', title), ...kids); return s; };

/**
 * The screen a student lands on after a mentor accepts them.
 * `data` is the feed. `readOnlyView` is set when a mentor looks at it as the student, so nothing can be changed from it.
 */
export function studentHome(root, { request, membership = {}, data = null, readOnlyView = false, title = 'My learning' }) {
  const page = el('div', 'sh'); root.append(page);
  const state = { filter: 'all' };
  const load = async () => {
    let d = data;
    if (!d) { try { d = await request(tp + '?view=feed', 'GET'); } catch { page.replaceChildren(el('p', 'mt-note', 'Your learning space is unavailable right now.'), btn('Try again', 'btn-secondary', load)); return; } }
    paint(d);
  };

  function paint(d) {
    page.replaceChildren();
    const locked = d.read_only || readOnlyView;
    const top = el('header', 'sh-top');
    const chip = el('div', 'sh-mentor'); const av = el('span', 'sh-avatar', (membership.mentor_name || 'M').trim()[0]?.toUpperCase() ?? 'M'); av.setAttribute('aria-hidden', 'true');
    const who = el('div'); who.append(el('strong', '', membership.mentor_name ?? 'Your mentor'), el('small', '', membership.mentor_profile?.headline || membership.space_name || 'Mentor'));
    chip.append(av, who); top.append(chip);
    const about = btn('About your mentor', 'btn-secondary', () => { const open = !aboutBox.hidden; aboutBox.hidden = open; about.setAttribute('aria-expanded', String(!open)); if (!open) aboutBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    about.setAttribute('aria-expanded', 'false'); top.append(about); page.append(top);
    const aboutBox = el('div', 'n-in sh-about'); aboutBox.hidden = true;
    aboutBox.append(mentorProfileCard(membership.mentor_profile, { name: membership.mentor_name ?? 'Your mentor' })); page.append(aboutBox);

    const heading = el('h3', 'sh-title'); heading.append(document.createTextNode(title + ' '), underline()); page.append(heading);
    if (d.read_only) page.append(el('p', 'n-in mt-banner', 'This space is read-only. You can read updates and cancel registrations, but not register, join or submit.'));

    const attention = el('section', 'mt-week-brief sh-next'); attention.setAttribute('aria-label', 'Your next steps');
    const bar = el('div', 'sh-filters'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Show');
    const sections = el('div', 'sh-sections');
    for (const [key, label] of FILTERS) {
      const b = el('button', 'sh-filter', label); b.type = 'button'; b.setAttribute('aria-pressed', String(key === state.filter));
      b.dataset.filter = key;
      b.addEventListener('click', () => filterTo(key));
      bar.append(b);
    }
    page.append(attention, bar, sections);

    // Keep sessions that have recently started joinable.
    const next = d.sessions[0];
    const hero = el('section', 'sh-hero'); hero.dataset.kind = 'sessions';
    if (next) {
      hero.append(pill('Next live session', 'sh-pill-acc'), el('h4', '', next.title), el('p', '', next.description || 'Your mentor will go through the week together.'), el('p', 'sh-when', dt(next.starts_at) + (next.capacity ? ` · ${next.registered} of ${next.capacity} seats` : '')));
      hero.append(sessionActions(next, d, locked));
    } else hero.append(pill('Weekly agenda', 'sh-pill-acc'), el('h4', '', d.agenda ? 'This week' : 'Nothing scheduled yet'), el('p', '', d.agenda?.body || 'When your mentor adds a session or an agenda it appears here.'));
    sections.append(hero);
    if (next && d.agenda) sections.append(group('Weekly agenda', 'all', el('p', 'mt-prose', d.agenda.body)));

    if (d.welcome || d.rules || d.announcements.length) {
      const g = group('From your mentor', 'all');
      if (d.welcome) g.append(el('p', 'mt-prose', d.welcome));
      for (const a of d.announcements.slice(0, 4)) { const r = el('article', 'sh-row'); r.append(el('div', 'sh-row-main', ''), el('small', '', `${a.pinned ? 'Pinned · ' : ''}${dt(a.publish_at)}`)); r.firstChild.append(el('p', 'mt-prose', a.body)); g.append(r); }
      if (d.rules) { const det = el('details', 'sh-rules'); det.append(el('summary', '', 'House rules'), el('p', 'mt-prose', d.rules)); g.append(det); }
      sections.append(g);
    }

    if (d.sessions.length > 1) {
      const g = group('More sessions', 'sessions');
      for (const s of d.sessions.slice(1)) { const r = el('article', 'sh-row'); const main = el('div', 'sh-row-main'); main.append(el('strong', '', s.title), el('small', '', dt(s.starts_at)), sessionActions(s, d, locked)); r.append(scribble(s.title), main); g.append(r); }
      sections.append(g);
    }

    const work = group('Assignments', 'work');
    if (!d.assignments.length) work.append(el('p', 'mt-note mt-empty', 'No assignments yet.'));
    const assignmentTargets = new Map();
    for (const a of d.assignments) { const row = assignmentRow(a, d, locked); assignmentTargets.set(a, row); work.append(row); }
    sections.append(work);

    const res = group('Resources', 'resources');
    if (!d.resources.length) res.append(el('p', 'mt-note mt-empty', 'No resources yet.'));
    const folders = groupResources(d.resources);
    for (const [folder, items] of folders) {
      for (const r of items) {
        let href = null; try { const u = new URL(r.url); if (u.protocol === 'https:') href = u.toString(); } catch { /* skip */ }
        if (!href) continue;
        const a = el('a', 'sh-row sh-link'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow';
        const main = el('div', 'sh-row-main'); main.append(el('strong', '', r.title), el('small', '', folder)); a.append(scribble(r.title), main); res.append(a);
      }
    }
    sections.append(res);

    const fb = group('Feedback on your process', 'feedback');
    if (!d.feedback.length) fb.append(el('p', 'mt-note mt-empty', 'No feedback yet. Your mentor scores the process, never the outcome.'));
    const feedbackTargets = new Map();
    for (const f of d.feedback) {
      const card = el('article', 'sh-feedback'); card.append(el('small', '', dt(f.created_at)));
      for (const [key, label] of SCALE) { const v = Number(f[key]); if (!Number.isFinite(v)) continue; const row = el('div', 'sh-meter'); const track = el('span', 'sh-track'); track.setAttribute('aria-hidden', 'true'); const fill = el('span', 'sh-fill'); fill.style.setProperty('--v', (v / 5 * 100) + '%'); track.append(fill); row.append(el('span', '', label), track, el('strong', '', v + ' / 5')); card.append(row); }
      if (f.note) card.append(el('p', 'mt-prose', f.note));
      fb.append(card); feedbackTargets.set(f, card);
    }
    sections.append(fb);

    const { nextAssignment, latestFeedback } = studentNext(d);
    if (nextAssignment) {
      const row = el('div', 'mt-block');
      row.append(el('h4', '', 'Next assignment'), el('strong', '', nextAssignment.title), el('p', 'mt-note', nextAssignment.due_at ? 'Due ' + dt(nextAssignment.due_at) : 'No due date'));
      row.append(btn('Open assignment', 'btn-secondary', () => {
        filterTo('work');
        const details = assignmentTargets.get(nextAssignment).querySelector('details');
        details.open = true; focusTarget(details.querySelector('summary'));
      }));
      attention.append(row);
    }
    if (latestFeedback) {
      const row = el('div', 'mt-block');
      row.append(el('h4', '', 'Latest feedback'), el('p', 'mt-note', dt(latestFeedback.created_at)), btn('Read feedback', 'btn-secondary', () => { filterTo('feedback'); focusTarget(feedbackTargets.get(latestFeedback)); }));
      attention.append(row);
    }
    attention.hidden = !attention.childElementCount;

    [...sections.children].forEach((s, i) => s.style.setProperty('--i', i));
    apply();
    function filterTo(key) {
      state.filter = key;
      for (const b of bar.children) b.setAttribute('aria-pressed', String(b.dataset.filter === key));
      apply();
    }
    function apply() {
      for (const s of sections.children) { const kind = s.dataset.kind; s.hidden = !(state.filter === 'all' || kind === state.filter || (kind === 'all' && state.filter === 'all')); if (!s.hidden) { s.classList.remove('sh-in'); void s.offsetWidth; s.classList.add('sh-in'); } }
    }
  }

  function sessionActions(s, d, locked) {
    const bt = el('div', 'sh-actions');
    if (readOnlyView) { bt.append(pill(s.is_registered ? 'Registered' : 'Not registered')); return bt; }
    if (!s.is_registered && locked) bt.append(el('small', 'mt-note', 'Registration paused.'));
    else if (!s.is_registered && s.capacity && s.registered >= s.capacity) bt.append(pill('All seats taken'));
    else if (!s.is_registered) bt.append(btn('Register', 'btn-primary', async () => { await request(tp, 'POST', { action: 'register', session_id: s.id }); toast('You are registered. The link opens 15 minutes before the start.'); await reload(); }));
    else {
      const start = new Date(s.starts_at).getTime(), open = Date.now() >= start - 15 * 60000;
      if (locked) bt.append(el('small', 'mt-note', 'Joining is paused.'));
      else bt.append(btn(open ? 'Join the session' : 'Registered · link opens 15 min before', open ? 'btn-primary' : 'btn-secondary', async () => {
        if (!open) { toast(`The link opens at ${new Date(start - 15 * 60000).toLocaleTimeString('en-IN', { timeStyle: 'short' })}.`); return; }
        const r = await request(tp, 'POST', { action: 'join_session', session_id: s.id }); window.open(r.link, '_blank', 'noopener,noreferrer');
      }));
      const g = el('a', 'btn btn-secondary', 'Add to Google Calendar'); g.href = gcal(s); g.target = '_blank'; g.rel = 'noopener noreferrer'; bt.append(g);
      bt.append(btn('Calendar file', 'btn-secondary', async () => download(await request(`${tp}?view=ics&id=${s.id}`, 'GET'))));
      bt.append(btn('Cancel registration', 'btn-secondary', async () => { await request(tp, 'POST', { action: 'unregister', session_id: s.id }); toast('Registration cancelled.'); await reload(); }));
    }
    return bt;
  }

  function assignmentRow(a, d, locked) {
    const status = a.status === 'reviewed' ? ['Reviewed', 'sh-pill-done'] : a.status ? ['Submitted', 'sh-pill-acc'] : ['To do', ''];
    const row = el('article', 'sh-row sh-assignment'); const main = el('div', 'sh-row-main');
    const head = el('div', 'sh-row-head'); head.append(el('strong', '', a.title), pill(status[0], status[1]));
    main.append(head, el('small', '', a.due_at ? 'Due ' + dt(a.due_at) : 'No due date'));
    const det = el('details', 'sh-details'); det.append(el('summary', '', a.status ? 'View' : 'Open'), el('p', 'mt-prose', a.body ?? ''));
    if (a.status === 'reviewed') det.append(el('p', 'n-in mt-banner', `Reviewed: ${a.review_note || 'done'}`));
    if (readOnlyView) { if (a.my_answer) det.append(el('p', 'mt-prose', 'Their answer: ' + a.my_answer)); }
    else if (a.status !== 'reviewed' && !locked) {
      const ans = el('textarea'); ans.rows = 4; ans.value = a.my_answer ?? '';
      det.append(field('Your answer', ans), btn(a.status ? 'Update answer' : 'Submit answer', 'btn-primary', async () => { if (!ans.value.trim()) { toast('Write your answer first.'); return; } await request(tp, 'POST', { action: 'submit', assignment_id: a.id, body: ans.value }); toast('Submitted.'); await reload(); }));
    }
    main.append(det); row.append(scribble(a.title), main); return row;
  }
  const reload = async () => { data = null; await load(); };
  void load();
  return { reload };
}
