import { el, btn, field, check, path, fail, copyText, connectTabs } from './ui.js';
import { consentFlow, tokenFrom } from './join.js';
import { swapPanels, popIn } from '../notifications/motion.js';
import { toast } from '../notifications/toast.js';
import { mentorTools } from './tools.js';
import { studentHome } from './student-home.js';
import { openStudentView } from './student-view.js';
import { mentorProfileCard, mentorProfileEditor } from './mentor-profile.js';
import { openMentorInvite } from './invite-card.js';
import './overview.css';

const HEADS = (s) => {
  if (s.role === 'none') return ['Work on your trading process', 'Get feedback on your journal or lead a space for traders who want to build better habits.', 'Choose a role', 'One role at a time'];
  if (s.role === 'student') return s.membership
    ? [s.membership.space_name, s.membership.status === 'waitlist' ? 'Check your invitation status and manage what you share.' : 'See assignments, live sessions, and feedback from your mentor.', 'Student', s.membership.status === 'waitlist' ? 'On the waitlist' : s.membership.status === 'paused' ? 'Coaching paused' : 'Led by ' + (s.membership.mentor_name ?? 'your mentor')]
    : ['Join your mentor', 'Open the link your mentor sent you, then review the rules and choose what to share.', 'Student', 'An invite is required'];
  if (s.checklist?.space) return [s.space.name, 'Manage invites, review member progress, and run your cohort.', 'Mentor', s.space?.status === 'active' ? 'Space active' : 'Space read-only'];
  return ['Set up your mentor space', 'Get verified, activate the Mentor plan, then open your space.', 'Mentor', 'Setup in progress'];
};
const planLink = (label, plan, variant = 'primary') => {
  const a = el('a', 'btn btn-' + variant, label);
  a.href = '/subscriptions?plan=' + plan + '&from=mentorship';
  return a;
};
const when = (v) => new Date(v).toLocaleDateString('en-IN', { dateStyle: 'medium' });

export const mentorshipPage = {
  title: 'Mentorship',
  description: 'Join a mentor, or become one.',
  endpoint: path,
  content: '<section class="n-out ws-card mt-overview" data-mt-head></section><div class="mt-view" data-mt-body></div>',
  bind(page, { data, request }) {
    let s = data;
    let studentTab = '', mentorTab = 'tools';
    const head = page.querySelector('[data-mt-head]');
    const body = page.querySelector('[data-mt-body]');
    const act = async (payload) => { const out = await request(path, 'POST', payload); s = out.state; render(); if (['choose_role','create_space'].includes(payload.action)) { const h = head.querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true }); } return out; };
    const reload = async () => { s = await request(path, 'GET'); render(); };

    function header() {
      const [title, sub, role, context] = HEADS(s);
      head.replaceChildren();
      const row = el('div', 'mt-overview-inner');
      const left = el('div', 'mt-overview-copy');
      left.append(el('p', 'mt-kicker', role), el('h2', '', title), el('p', '', sub));
      const aside = el('div', 'mt-overview-aside');
      const actions = el('div', 'mt-overview-actions');
      const browse = el('a', 'btn btn-secondary', 'Browse spaces'); browse.href = '/spaces'; actions.append(browse);
      aside.append(el('p', 'mt-context', context), actions);
      row.append(left, aside);
      if (s.role !== 'none') {
        const rc = s.role_change ?? { state: 'free' };
        const label = rc.state === 'cooldown' ? `Change role in ${rc.days} days` : rc.state === 'cancel_plan' ? 'Cancel mentor plan' : 'Change role';
        const b = btn(label, 'btn-secondary', async () => {
          if (rc.state === 'cancel_plan') { if (confirm('Cancel your mentor plan? It ends at the end of the period you paid for.')) await act({ action: 'cancel_plan' }); return; }
          if (rc.state === 'close') {
            if (!confirm('Close your space and change role? Members get 30 days of read-only access, new joiners stop, and your plan ends at the end of the paid period with no refund. You stay verified.')) return;
            await act({ action: 'change_role', confirm: true }); return;
          }
          if (s.role === 'student' && s.membership) { toast('Leave your mentor first.'); return; }
          await act({ action: 'change_role' });
        });
        if (rc.state === 'cooldown') { b.disabled = true; b.setAttribute('aria-disabled', 'true'); b.title = 'Your space was created recently. This unlocks on ' + when(rc.unlocks_at); }
        b.dataset.keepDisabled = rc.state === 'cooldown' ? '1' : '';
        actions.append(b);
      }
      head.append(row);
    }

    function noneState() {
      const section = el('section', 'mt-choice');
      section.append(el('h3', '', 'How do you want to use Mentorship?'));
      const grid = el('div', 'mt-two mt-role-grid');
      const card = ({ title, detail, requirement, steps, label, role }) => {
        const article = el('article', 'n-out ws-card mt-card mt-role-card');
        article.append(el('h4', '', title), el('p', '', detail));
        const list = el('ol', 'mt-role-steps');
        for (const step of steps) list.append(el('li', '', step));
        const action = el('div', 'mt-role-action');
        action.append(el('span', 'mt-plan-note', requirement), btn(label, role === 'student' ? 'btn-primary' : 'btn-secondary', () => act({ action: 'choose_role', role })));
        article.append(list, action);
        return article;
      };
      grid.append(
        card({title:'Learn with a mentor',detail:'Join live sessions, practice with assignments, and get feedback on your trading process.',requirement:'Requires Pro and a mentor invite',steps:['Open a personal invite link','Review the rules and choose what to share','Get feedback on your process'],label:'Join a mentor',role:'student'}),
        card({title:'Lead a mentor space',detail:'Run sessions, review assignments, and coach from the progress students choose to share.',requirement:'Requires verification and the Mentor plan',steps:['Submit your teaching experience','Activate the Mentor plan after approval','Create your space and invite students'],label:'Become a mentor',role:'mentor'}),
      );
      section.append(grid, el('p', 'mt-privacy-note', 'Your journal stays yours. Mentors only see the information you choose to share.'));
      return section;
    }

    /* ---- student ---- */
    function studentState() {
      const wrap = el('div', 'mt-view-stack'); const tabs = el('div', 'mt-tabs'); const panels = {};
      const m = s.membership;
      const hasFeed = m && ['active', 'paused'].includes(m.status);
      const names = m ? [...(hasFeed ? [['mentor', 'My learning']] : []), ['sharing', 'Sharing & privacy'], ['join', 'Switch mentor']] : [['join', 'Join a mentor']];
      let cur = names.some(([k]) => k === studentTab) ? studentTab : names[0][0];
      const buttons = {};
      for (const [key, label] of names) {
        const b = el('button', 'btn btn-secondary', label); b.type = 'button'; b.setAttribute('role', 'tab');
        b.addEventListener('click', () => { if (key === cur) return; swapPanels(panels[cur], panels[key]); cur = studentTab = key; selectTab(cur); });
        buttons[key] = b; tabs.append(b);
        panels[key] = el('section', 'n-out ws-card mt-card'); panels[key].hidden = key !== cur;
      }
      const selectTab = connectTabs(tabs, buttons, panels, 'student', cur);
      if (m?.status === 'waitlist' || m?.status === 'paused') wrap.append(el('p', 'n-in mt-banner', m.status === 'waitlist' ? 'You’re on the waitlist. Your mentor can let you in when a seat opens.' : 'Coaching is paused. Turn process sharing back on in Sharing & privacy when you’re ready.'));
      if (names.length > 1) wrap.append(tabs);
      else { panels.join.removeAttribute('role'); panels.join.removeAttribute('aria-labelledby'); panels.join.removeAttribute('tabindex'); }
      wrap.append(...Object.values(panels));
      // join panel
      const jp = panels.join; jp.append(el('h3', '', m ? 'Switch to another mentor' : 'Find your mentor space'), el('p', '', m ? 'Paste a new invite to review the space. Your current membership won’t change until you confirm.' : 'Paste the link your mentor sent you. You’ll review their rules and choose what to share before joining.'));
      if (s.needs_pro && !s.membership) {
        const gate = el('div', 'n-in mt-join-gate');
        gate.append(el('p', '', 'You can review an invite now. You’ll need Pro before joining.'), planLink('View Pro plan', 'pro', 'secondary'));
        jp.append(gate);
      }
      const input = el('input'); input.placeholder = 'Paste your link'; input.setAttribute('aria-label', 'Your mentor link');
      const flow = el('div', 'mt-view-stack mt-invite-result');
      jp.append(field('Your link', input, true), btn('Find space', 'btn-primary', async () => { const t = tokenFrom(input.value); if (!t) { input.closest('label').check(); toast('That does not look like a mentor link.'); return; } await consentFlow(flow, { token: t, request, onDone: () => reload() }); }), flow);
      const urlToken = new URLSearchParams(location.search).get('token');
      if (urlToken && !s.membership) { input.value = urlToken; void consentFlow(flow, { token: urlToken, request, onDone: () => reload() }); }
      if (m) void sharing(panels.sharing);
      if (hasFeed) studentHome(panels.mentor, { request, membership: m });
      return wrap;
    }
    async function sharing(root) {
      const m = s.membership;
      root.append(el('h3', '', 'What your mentor can see'), el('p', '', 'You control what is shared. Your journal stays yours.'));
      const levelsList = el('div', 'mt-stack');
      root.append(levelsList);
      const levels = [[1, 'Level 1: your process', 'Rules kept, journaling, streak and mistake tags. No prices, no account size. Required to be coached.', m.status !== 'paused'], [2, 'Level 2: results in R', 'Win rate, risk to reward and cumulative R.', m.level2], [3, 'Level 3: your full journal', 'Every trade with its symbol and setup, your journal notes, mood and tags. Results in R only if Level 2 is on too.', m.level3]];
      for (const [level, title, text, on] of levels) {
        const c = check('', Boolean(on)); c.classList.add('n-in', 'mt-sharing-level');
        c.lastElementChild.append(el('strong', '', title), el('small', '', text));
        c.box.dataset.shareLevel = level;
        c.box.addEventListener('change', async () => {
          const enabled = c.box.checked;
          for (const input of levelsList.querySelectorAll('input')) input.disabled = true;
          try {
            await act({ action: 'share', level, enabled });
            body.querySelector(`[data-share-level="${level}"]`)?.focus({ preventScroll: true });
            toast(enabled ? 'Sharing turned on.' : 'Sharing turned off. Your mentor stops seeing it now.');
          } catch (e) { c.box.checked = !enabled; fail(e); }
          finally { for (const input of levelsList.querySelectorAll('input')) input.disabled = false; }
        }); levelsList.append(c);
      }
      root.append(el('p', 'mt-note', m.reconfirm_at ? `We will ask you again on ${when(m.reconfirm_at)}.` : 'Levels above 1 are asked again every 90 days.'));
      const actions = el('div', 'btn-row');
      actions.append(btn('Leave space', 'btn-secondary', async () => { if (confirm(`Leave ${m.space_name}? Your mentor stops seeing your data right away. Your journal stays yours.`)) { await act({ action: 'leave' }); toast('You left the space.'); } }));
      actions.append(btn('Report a problem', 'btn-secondary', async () => {
        const cats = ['Not teaching well', 'Not showing up', 'Asked for trades or signals', 'Asked for money outside Ledgerline', 'Pressure or rude behaviour', 'Something else'];
        const pick = prompt('What is the problem? Type the number:\n' + cats.map((c, i) => `${i + 1}. ${c}`).join('\n'));
        const category = cats[Number(pick) - 1]; if (!category) { toast('Choose what happened first.'); return; }
        await act({ action: 'report', category, details: prompt('What happened? (optional)') ?? '' }); toast('Report sent. A reviewer reads it. Your mentor will not see who sent it.');
      }));
      const audit = el('div', 'mt-block'); root.append(audit, actions);
      const views = el('div', 'mt-stack'); audit.append(el('h4', '', 'Who looked at your data'), views);
      try {
        const a = await request(path + '?view=audit', 'GET');
        if (!a.views.length) views.append(el('p', 'mt-note', 'No one has looked yet.'));
        for (const v of a.views.slice(0, 10)) views.append(el('p', 'mt-note', `${v.mentor} viewed your ${v.what === 'profile' ? 'profile' : 'summary'} on ${when(v.at)}`));
      } catch { views.append(el('p', 'mt-note', 'The view log is unavailable right now.')); }
    }

    /* ---- mentor ---- */
    function mentorState() {
      const wrap = el('div', 'mt-view-stack');
      if (!s.checklist.space) { wrap.append(checklist()); return wrap; }
      if (s.space.status !== 'active') wrap.append(el('p', 'n-in mt-row', s.space.status === 'closing' ? `Your space is closed to new members and read-only until ${when(s.space.closing_until)}.` : 'Your mentor plan is not active, so your space is read-only. Members keep their journals.'));
      const tabs = el('div', 'mt-tabs'); tabs.setAttribute('role', 'tablist');
      const panels = { tools: el('section', 'n-out ws-card mt-card'), members: el('section', 'n-out ws-card mt-card'), space: el('section', 'n-out ws-card mt-card'), profile: el('section', 'n-out ws-card mt-card') };
      const openProgress = (studentId) => {
        const out = panels[cur]; cur = mentorTab = 'tools'; selectTab(cur); swapPanels(out, panels.tools);
        mentorTools(panels.tools, { request, readOnly: s.space.status !== 'active', studentId });
        panels.tools.focus();
      };
      const labels = { space: 'My space', members: 'Members', profile: 'My profile', tools: 'Mentor tools' }; let cur = mentorTab; const bs = {};
      for (const k of Object.keys(panels)) {
        const b = el('button', 'btn btn-secondary', labels[k]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(k === cur));
        b.addEventListener('click', async () => { if (k === cur) return; const out = panels[cur]; cur = mentorTab = k; selectTab(cur); swapPanels(out, panels[k]); if (k === 'space' && !panels.space.childElementCount) void space(panels.space); if (k === 'members') await members(panels.members, openProgress); if (k === 'profile') profileTab(panels.profile); if (k === 'tools') mentorTools(panels.tools, { request, readOnly: s.space.status !== 'active' }); });
        bs[k] = b; tabs.append(b); panels[k].hidden = k !== cur;
      }
      const selectTab = connectTabs(tabs, bs, panels, 'mentor', cur);
      wrap.append(tabs, ...Object.values(panels));
      if (cur === 'space') void space(panels.space);
      if (cur === 'profile') profileTab(panels.profile);
      if (cur === 'members') void members(panels.members, openProgress);
      if (cur === 'tools') mentorTools(panels.tools, { request, readOnly: s.space.status !== 'active' });
      return wrap;
    }
    function checklist() {
      const c = s.checklist; const box = el('section', 'n-out ws-card mt-card mt-setup');
      const next = !c.verified ? 1 : !c.plan ? 2 : 3;
      box.append(el('h3', '', 'Your setup checklist'), el('p', 'mt-kicker', 'Step ' + next + ' of 3'));
      const steps = el('ol', 'mnt-steps');
      const step = (n, done, title, text, action) => {
        const r = el('li', 'n-in mnt-step'); r.dataset.done = String(done);
        if (n === next) r.setAttribute('aria-current', 'step');
        const l = el('div', 'mt-step-main');
        const t = el('div'); t.append(el('strong', '', title), el('p', 'mt-note', text));
        const mark = el('span', 'mt-mark', done ? '✓' : String(n)); mark.setAttribute('aria-hidden', 'true');
        l.append(mark, t); r.append(l);
        if (done) r.append(el('span', 'mt-step-state', 'Complete'));
        if (action && !done) r.append(action); steps.append(r); return r;
      };
      const link = (text, href, primary) => { const a = el('a', 'btn ' + (primary ? 'btn-primary' : 'btn-secondary'), text); a.href = href; return a; };
      const status = s.verification;
      step(1, c.verified, 'Get verified', status === 'pending' ? 'Your application is in review. Check its status on the application page.' : status === 'rejected' ? 'Your last application was not approved. You can read the reason and reapply after 14 days.' : 'We check this once, by hand, before you can create a space.', link(status === 'none' || status === 'draft' ? 'Start verification' : 'Open application', '/mentor-verification', !c.verified));
      step(2, c.plan, 'Activate your mentor plan', c.verified ? 'Run live sessions, review assignments and use student progress charts when students choose to share. Students need LedgerLine Pro to join.' : 'Unlocks after you are verified.', c.verified ? planLink('View Mentor plan', 'mentor') : null);
      const third = step(3, c.space, 'Create your space', c.verified && c.plan ? 'You lead it, you approve how students join, and you see how each student grows.' : 'Unlocks after steps 1 and 2.');
      if (c.verified && c.plan) {
        const form = el('form', 'ws-form'); form.noValidate = true; form.classList.add('mt-create-form');
        const name = el('input'); name.maxLength = 60; const about = el('textarea'); about.maxLength = 400; about.rows = 3;
        const focus = el('input'); focus.maxLength = 100; const lim = el('input'); lim.type = 'number'; lim.min = 1; lim.max = 50; lim.value = 30;
        const f1 = field('Space name', name, true), f2 = field('About', about, true);
        form.append(f1, f2, field('Focus', focus), field('Member limit', lim));
        const go = btn('Create space', 'btn-primary', async () => {
          const ok = [f1.check(), f2.check()].every(Boolean); if (!ok) { (f1.dataset.invalid === 'true' ? name : about).focus(); return; }
          await act({ action: 'create_space', name: name.value, about: about.value, focus: focus.value, member_limit: Number(lim.value) }); toast('Space created.');
        });
        form.append(go); third.append(form);
      }
      box.append(steps); return box;
    }
    async function space(root) {
      root.replaceChildren(el('h3', '', 'Invite students'), el('p', '', s.space.focus || 'Create personal or open-seat links for your space.'));
      const inviteGrid = el('div', 'mt-invites');
      const personal = el('section', 'mt-block');
      const open = el('section', 'mt-block');
      const writable = s.space.status === 'active';
      const hasLinks = el('div'); hasLinks.style.display = 'grid'; hasLinks.style.gap = '10px';
      personal.append(el('h4', '', 'Personal link'), el('p', 'mt-note', 'For one student. The first account to open it claims it. Unused links expire in 7 days.'));
      if (writable) {
        root.append(inviteGrid);
        inviteGrid.append(personal);
        const label = el('input'); label.placeholder = 'Student name'; const email = el('input'); email.type = 'email'; email.placeholder = 'Email (optional lock)';
        const out = el('div', 'mt-stack mt-invite-result');
        const row = el('div', 'mt-grid'); row.append(field('Name', label), field('Email lock', email));
        personal.append(row, btn('Make a personal link', 'btn-primary', async () => { const r = await request(path, 'POST', { action: 'create_link', kind: 'personal', label: label.value, email: email.value }); label.value = email.value = ''; showNewLink(out, r); await refreshLinks(); }), out);
        inviteGrid.append(open);
        open.append(el('h4', '', 'Open-seat link'), el('p', 'mt-note', 'For a workshop or group. Creating a new link stops your existing open-seat link.'));
        const days = el('select'); for (const d of [7, 14, 30]) { const o = el('option', '', d + ' days'); o.value = d; days.append(o); }
        const seats = el('select'); for (const n of [5, 10, 25]) { const o = el('option', '', n + ' seats'); o.value = n; seats.append(o); }
        const r2 = el('div', 'mt-grid'); r2.append(field('Expires after', days), field('Seat limit', seats));
        const out2 = el('div', 'mt-stack mt-invite-result'); open.append(r2, btn('Make an open-seat link', 'btn-secondary', async () => { const r = await request(path, 'POST', { action: 'create_link', kind: 'open', expires_days: Number(days.value), seat_limit: Number(seats.value) }); showNewLink(out2, r); await refreshLinks(); }), out2);
        root.append(btn(s.space.links_paused ? 'Resume all links' : 'Pause all links', 'btn-secondary', async () => { await act({ action: 'pause_links', paused: !s.space.links_paused }); toast(s.space.links_paused ? 'All links paused. Members stay.' : 'Links are working again.'); }));
      }
      const linkSection = el('section', 'mt-block');
      root.append(linkSection);
      linkSection.append(el('h4', '', 'Your links'), hasLinks);
      async function refreshLinks() {
        const d = await request(path + '?view=dashboard', 'GET');
        hasLinks.replaceChildren();
        if (!d.links?.length) hasLinks.append(el('p', 'mt-note', writable ? 'No links yet. Create a personal invite to get started.' : 'No links to show.'));
        for (const l of d.links ?? []) {
          const row = el('div', 'n-in mt-row'); const t = el('div');
          const state = l.revoked ? 'Stopped' : new Date(l.expires_at) < new Date() ? 'Expired' : l.claimed ? `Claimed ${l.claimed_at ? when(l.claimed_at) : ''}` : l.kind === 'open' ? `${l.uses} of ${l.seat_limit} seats used` : 'Waiting to be opened';
          t.append(el('strong', '', (l.kind === 'open' ? 'Open: ' : '') + l.label), el('small', '', ' ' + state + (l.email_locked ? ' · email locked' : '') + ' · expires ' + when(l.expires_at))); row.append(t);
          if (writable && !l.revoked && !l.claimed) {
            const bt = el('div', 'btn-row');
            if (l.kind === 'personal') bt.append(btn('Make a new link', 'btn-secondary', async () => { const r = await request(path, 'POST', { action: 'resend_link', id: l.id }); showNewLink(out2Holder(), r); await refreshLinks(); }));
            bt.append(btn('Stop link', 'btn-secondary', async () => { await request(path, 'POST', { action: 'revoke_link', id: l.id }); await refreshLinks(); }));
            row.append(bt);
          }
          hasLinks.append(row);
        }
      }
      const holder = el('div', 'mt-stack mt-invite-result'); linkSection.prepend(holder); const out2Holder = () => holder;
      function showNewLink(out, r) {
        out.setAttribute('role', 'status');
        const url = location.origin + r.path;
        out.replaceChildren(el('p', 'mt-note', 'Copy it now. For safety the link is shown only once.'));
        const row = el('div', 'n-in mt-row'); row.append(el('small', '', url)); row.append(btn('Copy link', 'btn-primary', () => copyText(url)), btn('QR and share card', 'btn-secondary', () => openMentorInvite({ name: s.space?.name || 'a mentor space', link: url, copy: copyText }))); out.append(row);
      }
      try { await refreshLinks(); } catch (e) { hasLinks.append(el('p', 'mt-msg', e.message)); }
    }
    function profileTab(root) {
      root.replaceChildren(el('h3', '', 'Your mentor profile'), el('p', 'mt-note', 'Students read this before they join and after they are accepted. Describe your process and experience. Never promise profit.'));
      const preview = el('div', 'n-in mp-preview');
      const paint = () => preview.replaceChildren(el('strong', '', 'What students see'), mentorProfileCard(s.profile, { name: 'You', spaceFocus: s.space?.focus }));
      paint();
      root.append(mentorProfileEditor(s.profile, { save: async (profile) => { const out = await request(path, 'POST', { action: 'save_profile', profile }); s = out.state; paint(); } }), preview);
    }
    async function members(root, openProgress) {
      root.replaceChildren(el('h3', '', 'Members'), el('p', 'mt-note', 'Manage the waitlist and see the progress each student has chosen to share.'));
      let d; try { d = await request(path + '?view=dashboard', 'GET'); } catch (e) { root.append(el('p', 'mt-msg', e.message)); return; }
      if (d.frozen) { root.append(el('p', '', 'Your space is read-only, so student data is hidden.')); return; }
      const t = d.totals; const grid = el('div', 'mt-metrics');
      for (const [k, v] of [['Students', t.students], ['New this week', t.new_this_week], ['Waitlist', t.waitlist], ['Gone quiet', t.quiet]]) { const c = el('div', 'n-in mt-stat'); c.append(el('small', '', k), el('strong', '', String(v))); grid.append(c); }
      root.append(grid);
      if (!d.students.length) { root.append(el('p', 'mt-note', 'No students yet. Make a personal link in My space and send it to your first student.')); return; }
      for (const st of d.students) {
        const row = el('div', 'n-in mt-row'); const info = el('div', 'mt-row-copy');
        info.append(el('strong', '', st.name));
        const sx = st.stats;
        if (st.status === 'waitlist') info.append(el('small', '', ' On the waitlist'));
        else if (sx === 'not_sharing') info.append(el('small', '', ' Not sharing'));
        else if (sx === 'pro_ended') info.append(el('small', '', ' Pro ended. No data is shown.'));
        else if (sx) {
          const r = typeof sx.rules_followed_pct === 'number' ? sx.rules_followed_pct + '%' : 'Not enough data';
          info.append(el('small', '', ` Rules kept ${r} · Journaled ${sx.journal_days_30} of 30 days · Streak ${sx.streak.current}`));
          info.append(el('small', '', ` · Results ${sx.results === 'not_shared' ? 'Not shared' : sx.results === 'not_enough_data' ? 'Not enough data' : `win ${sx.results.win_rate_pct}%, avg ${sx.results.avg_r}R`}`));
          if (sx.mistakes_30d.length) info.append(el('small', '', ` · Top mistake: ${sx.mistakes_30d[0].kind}`));
        }
        row.append(info);
        const bt = el('div', 'btn-row');
        if (sx && typeof sx === 'object') bt.append(btn('View progress', 'btn-secondary', () => openProgress(st.id)), btn('View as student', 'btn-secondary', () => openStudentView(root, { request, membershipId: st.id, mentorName: s.mentor_name, spaceName: s.space?.name, onBack: () => members(root, openProgress) })));
        if (st.status === 'waitlist') bt.append(btn('Let in', 'btn-primary', async () => { await request(path, 'POST', { action: 'let_in', membership_id: st.id }); toast('Let in.'); await members(root, openProgress); }));
        if (st.remove_after) bt.append(el('small', '', 'Removal on ' + when(st.remove_after)));
        else bt.append(btn('Remove', 'btn-secondary', async () => { const reason = prompt('Why are you removing this student? They get 7 days notice.'); if (!reason?.trim()) { toast('Choose a reason first.'); return; } await request(path, 'POST', { action: 'remove', membership_id: st.id, reason }); toast('The student has been told.'); await members(root, openProgress); }));
        row.append(bt); root.append(row);
      }
      root.append(el('p', 'mt-note', 'Everything you see is only what each student chose to share, and every view is logged where the student can read it. Win rate and risk to reward are for coaching only.'));
    }

    function render() {
      header(); body.replaceChildren();
      const view = s.role === 'none' ? noneState() : s.role === 'student' ? studentState() : mentorState();
      body.append(view); popIn(view);
    }
    render();
  },
};

/** The page a link opens: /mentor/join?token=... */
export const mentorJoinPage = {
  title: 'Join a mentor',
  description: 'Review what you will share, then join.',
  endpoint: path,
  content: '<section class="n-out ws-card mt-card mt-consent" data-join></section>',
  bind(page, { data, request }) {
    const root = page.querySelector('[data-join]');
    const token = new URLSearchParams(location.search).get('token') ?? '';
    const go = async () => {
      if (data.role === 'mentor') { root.replaceChildren(el('h3', '', 'You are a mentor'), el('p', '', 'A user cannot be a student and a mentor at once. Change your role first.')); return; }
      if (data.role === 'none') await request(path, 'POST', { action: 'choose_role', role: 'student' });
      await consentFlow(root, { token, request, onDone: () => { location.href = '/mentorship'; } });
    };
    void go().catch((e) => root.replaceChildren(el('p', 'mt-msg', e.message)));
  },
};
