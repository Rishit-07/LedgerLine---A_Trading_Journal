/* Manage one event. Which tabs you see depends on your role; the server decides what each one may do. */
import { h, icon, iconButton, say, initials, fullWhen, download } from './ui.js';
import { paintAvatarPhoto } from '../../pages/profile-picture.js';
import { choiceInputs } from './choice-inputs.js';
import { choiceValues } from './choice-values.js';
import { aLink, empty } from './parts.js';
import { buildScanner } from './scanner.js';
import { buildMeetingPanel } from './meeting-panel.js';
import { countUp, revealList, gsap, calm } from './motion.js';

const STATUS = { going: ['Going', 'go'], checked_in: ['Checked in', 'go'], pending: ['Pending', 'wait'], waitlisted: ['Waitlist', 'wait'], offered: ['Seat offered', 'wait'], declined: ['Declined', 'stop'] };
// The same table the server enforces, shown so a co-host or staff member can see what they may do.
const MATRIX = [
  ['See guest names', 'Yes', 'Yes', 'Yes'], ['Read registration answers', 'Yes', 'Yes', 'No'], ['See the full guest list', 'Yes', 'Yes', 'Switch'],
  ['Approve or decline', 'Yes', 'Yes', 'No'], ['Check guests in', 'Yes', 'Yes', 'Yes'], ['Remove confirmed guests', 'Yes', 'No', 'No'], ['Edit event and form', 'Yes', 'Yes', 'No'],
  ['Message guests', 'Yes', 'Yes', 'No'], ['Invite team', 'Yes', 'Switch', 'No'], ['Change roles and switches', 'Yes', 'No', 'No'], ['Cancel the event', 'Yes', 'Switch', 'No'], ['Permanently delete the event', 'Yes', 'No', 'No'],
];

export function buildManage(root, { data, request, reload, signal, uid, viewer }) {
  const slug = data.event.slug, p = data.permissions;
  const role = data.role;
  const lead = role === 'host' || role === 'co_host';
  const tabs = [lead && ['overview', 'Overview'], ['guests', 'Guests'], p.scan && ['checkin', 'Check-in'], p.edit && ['form', 'Form'], lead && data.insights && ['insights', 'Insights'], lead && ['permissions', 'Permissions'], p.message && ['messages', 'Messages'], p.message && new Date(data.event.endsAt) < new Date() && data.event.status === 'live' && ['recap', 'Recap']].filter(Boolean);
  const requested = new URLSearchParams(location.search).get('tab');
  const openCheckIn = requested === 'checkin' && p.scan && data.event.status === 'live' && data.event.format === 'in_person' && Date.parse(data.event.endsAt) >= Date.now();
  let current = openCheckIn ? 'checkin' : tabs[0][0], cleanup = null, requestId = 0, dirtyGuests = false;
  let formDraft = null, messageDraft = '', audience = 'going';
  let savedQuestionCount = data.form?.length ?? 0;
  const query = { search: '', filter: '', page: 1 };
  const panel = h('div', { id: 'event-manage-panel', role: 'tabpanel', tabindex: '0' });
  const bar = h('div', { class: 'ev-tabs ev-manage-tabs', role: 'tablist', 'aria-label': 'Manage event' });
  const call = (body) => request('/api/events', 'POST', { slug, ...body });
  const guard = async (button, fn) => { button.disabled = true; try { await fn(); } catch (e) { say(e.message); } finally { button.disabled = false; } };

  function deleteConfirmation(trigger) {
    const error = h('p', { class: 'ev-error', role: 'alert', hidden: true });
    const back = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => dialog.close() }, icon('back', 16), 'Keep event');
    const remove = h('button', { type: 'button', class: 'btn btn-danger', onclick: async () => {
      back.disabled = remove.disabled = true;
      remove.textContent = 'Deleting…';
      error.hidden = true;
      try {
        await call({ action: 'deleteEvent', confirm: true });
        dialog.close();
        if (!signal?.aborted) location.replace('/events/mine');
      } catch (e) {
        if (signal?.aborted) return;
        error.hidden = false;
        error.textContent = e.message;
        back.disabled = remove.disabled = false;
        remove.textContent = 'Delete permanently';
        remove.focus();
      }
    } }, icon('trash', 16), 'Delete permanently');
    const dialog = h('dialog', { class: 'n-out dash-dialog ev ev-delete-dialog', 'aria-labelledby': 'event-delete-title', 'aria-describedby': 'event-delete-description' },
      h('h2', { id: 'event-delete-title', text: 'Delete this event?' }),
      h('p', { id: 'event-delete-description', text: `“${data.event.title}” will be permanently removed from LedgerLine for everyone. Guest registrations and tickets will be deleted, and shared links will stop working. This can’t be undone.` }),
      h('p', { class: 'ev-note', text: 'Already-sent emails and copies saved outside LedgerLine can’t be taken back.' }), error,
      h('div', { class: 'ev-actions' }, back, remove));
    const abort = () => dialog.close();
    dialog.addEventListener('cancel', (event) => { if (remove.disabled) event.preventDefault(); });
    dialog.addEventListener('close', () => {
      signal?.removeEventListener('abort', abort);
      dialog.remove();
      if (!signal?.aborted) trigger.focus();
    }, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    back.focus();
  }

  const views = {
    overview() {
      const meeting = buildMeetingPanel({ event: data.event, role, config: data.config, googleMeet: data.googleMeet, request, refresh, signal });
      if (meeting) cleanup = meeting.dispose;
      const c = data.counts;
      const stat = (label, n) => { const s = h('strong', { text: '0' }); countUp(s, n); return h('div', { class: 'ev-stat' }, s, h('span', { text: label })); };
      const days = data.perDay ?? [], max = Math.max(1, ...days.map((d) => d.n));
      const bars = h('div', { class: 'ev-bars', role: 'img', 'aria-label': 'Registrations in the last 10 days: ' + (days.map((d) => `${d.day} ${d.n}`).join(', ') || 'none') }, ...days.map((d) => h('i', { style: `height:${Math.max(4, (d.n / max) * 100)}%`, title: `${d.day}: ${d.n}` })));
      if (!calm() && days.length) gsap.from(bars.children, { scaleY: 0, duration: 0.7, ease: 'power3.out', stagger: 0.04 });
      return h('div', { class: 'ev-form' }, h('div', { class: 'ev-stats' }, stat('Going', c.going), stat('Checked in', c.checkedIn), stat('Waiting for approval', c.pending), stat('On waitlist', c.waitlist)), meeting?.el,
        days.length ? h('div', { class: 'n-out ev-card' }, h('h2', { text: 'New registrations, last 10 days' }), bars) : h('p', { class: 'ev-note', text: 'No registrations yet.' }),
        h('div', { class: 'ev-actions' }, aLink('/e/' + slug, 'View event page', undefined, 'forward'), p.edit ? aLink('/events/new?edit=' + slug, 'Edit event', undefined, 'sliders') : null, p.edit ? aLink('/events/new?copy=' + slug, 'Duplicate', undefined, 'copy') : null,
          p.cancel && data.event.status === 'live' ? (() => { const b = h('button', { type: 'button', class: 'btn btn-danger', onclick: () => { if (confirm('Cancel this event? Everyone registered is told.')) guard(b, async () => { await call({ action: 'cancelEvent' }); say('Event cancelled.'); await refresh(); }); } }, icon('x', 16), 'Cancel event'); return b; })() : null));
    },
    insights() {
      const i = data.insights, pct = (v) => (v == null ? 'n/a' : Math.round(v * 100) + '%');
      const kpi = (label, value) => h('div', { class: 'ev-kpi' }, h('strong', { text: String(value) }), h('span', { text: label }));
      // Running total of sign-ups over 30 days as a plain SVG line; no chart library needed.
      const W = 600, H = 150, max = Math.max(1, ...i.days.map((d) => d.total)), x = (k) => (k / (i.days.length - 1)) * W, y = (v) => H - 18 - (v / max) * (H - 36);
      const pts = i.days.map((d, k) => `${x(k).toFixed(1)},${y(d.total).toFixed(1)}`);
      const NS = 'http://www.w3.org/2000/svg', mk = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
      const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'ev-chart' });
      const area = mk('path', { class: 'area', d: `M0,${H - 18} L${pts.join(' L')} L${W},${H - 18} Z` }), line = mk('path', { class: 'line', d: `M${pts.join(' L')}` });
      svg.append(area, line);
      const chart = h('div', { role: 'img', 'aria-label': `Sign-ups over the last 30 days, ${i.signups} in total` }, svg);
      if (!calm()) { gsap.from(area, { opacity: 0, duration: 0.9, ease: 'power2.out' }); const len = line.getTotalLength?.() ?? 0; if (len) gsap.fromTo(line, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 1.1, ease: 'power2.out', clearProps: 'strokeDasharray,strokeDashoffset' }); }
      const order = [['going', 'Going'], ['checked_in', 'Checked in'], ['pending', 'Waiting for approval'], ['waitlisted', 'Waitlist'], ['offered', 'Seat offered'], ['declined', 'Declined'], ['cancelled', 'Cancelled']];
      const top = Math.max(1, ...order.map(([k]) => i.funnel[k] ?? 0));
      const bar = (label, n, of) => h('div', { class: 'ev-fbar' }, h('span', { text: label }), h('i', {}, h('u', { style: `width:${Math.max(3, (n / of) * 100)}%` })), h('span', { text: String(n) }));
      const funnel = h('div', { class: 'ev-funnel' }, ...order.filter(([k]) => i.funnel[k]).map(([k, label]) => bar(label, i.funnel[k], top)));
      if (!calm()) gsap.from(funnel.querySelectorAll('u'), { scaleX: 0, duration: 0.8, ease: 'power3.out', stagger: 0.06 });
      return h('div', { class: 'ev-ins' },
        h('div', { class: 'ev-kpis' }, kpi('People who viewed', i.views ?? 'n/a'), kpi('Sign-ups', i.signups), kpi('Viewed, then signed up', pct(i.rates.conversion)), kpi('Checked in of going', pct(i.rates.checkIn)), data.event.capacity ? kpi('Places filled', pct(i.rates.fill)) : null),
        h('section', { class: 'ev-ins-sec' }, h('h3', { text: 'Sign-ups, last 30 days' }), chart),
        Object.keys(i.funnel).length ? h('section', { class: 'ev-ins-sec' }, h('h3', { text: 'Where everyone is' }), funnel) : h('p', { class: 'ev-note', text: 'Nothing to chart yet. Share the link to get the first sign-up.' }),
        ...i.choices.filter((c) => c.options.some((o) => o.n)).map((c) => h('section', { class: 'ev-ins-sec' }, h('h3', { text: c.label }), h('div', { class: 'ev-funnel' }, ...c.options.map((o) => bar(o.option, o.n, Math.max(1, ...c.options.map((x2) => x2.n))))))),
        data.feedback?.count ? h('section', { class: 'ev-ins-sec' }, h('h3', { text: 'Feedback' }),
          h('p', { class: 'ev-note', text: `${data.feedback.average.toFixed(1)} out of 5 from ${data.feedback.count} ${data.feedback.count === 1 ? 'guest' : 'guests'} who checked in. Shown without names.` }),
          h('div', { class: 'ev-funnel' }, ...[5, 4, 3, 2, 1].map((n) => bar(`${n} out of 5`, data.feedback.distribution[n - 1], Math.max(1, ...data.feedback.distribution)))),
          ...data.feedback.comments.map((c) => h('p', { class: 'ev-feedback-note', text: `${c.rating}/5 · ${c.text}` }))) : null,
        h('p', { class: 'ev-note', text: 'Views count signed-in people once per day and leave out the team. Answers only appear here as totals.' }));
    },
    guests() {
      const box = h('div', { class: 'ev-form' });
      const list = h('div', { 'aria-live': 'polite' });
      const result = h('p', { class: 'ev-note', role: 'status' });
      const error = h('p', { class: 'ev-error', role: 'alert', hidden: true });
      const pages = h('div', { class: 'ev-actions' });
      const input = h('input', { type: 'search', value: query.search, placeholder: 'Search by name', 'aria-label': 'Search guests', maxlength: 40 });
      const filter = h('select', { 'aria-label': 'Registration status' }, ...[['', 'All registrations'], ['pending', 'Pending review'], ['going', 'Going or checked in'], ['checked_in', 'Checked in'], ['waitlist', 'Waitlist or offered'], ['declined', 'Declined']].map(([value, text]) => h('option', { value, text })));
      filter.value = query.filter;
      let timer, sequence = 0, alive = true;
      cleanup = () => { alive = false; clearTimeout(timer); };
      const paint = (d) => {
        const guests = d.guests;
        query.page = d.guestPage;
        const totalPages = Math.ceil(d.guestTotal / d.guestPageSize);
        const searching = query.search.trim().length >= 2;
        result.textContent = d.fullList ? `${d.guestTotal} ${d.guestTotal === 1 ? 'registration' : 'registrations'}` : searching ? `${guests.length} matches shown (up to 8). Add more of the name to narrow it down.` : 'Enter at least two letters of an attendee’s name.';
        list.replaceChildren(...(guests.length ? guests.map((g) => guestRow(g, fetchGuests)) : [empty(!d.fullList && !searching ? 'Find an attendee' : 'No matches', !d.fullList && !searching ? 'Search by name to check someone in.' : 'No registrations match this view.')]));
        pages.replaceChildren();
        if (d.fullList && totalPages > 1) {
          const prev = iconButton('back', 'Previous guest page', () => { query.page--; void fetchGuests(); }, { disabled: d.guestPage <= 1 });
          const next = iconButton('forward', 'Next guest page', () => { query.page++; void fetchGuests(); }, { disabled: d.guestPage >= totalPages });
          pages.append(prev, h('span', { class: 'ev-note', text: `Page ${d.guestPage} of ${totalPages}` }), next);
        }
        revealList(list, '.ev-guest', { y: 8, stagger: 0.02 });
      };
      async function fetchGuests() {
        clearTimeout(timer);
        const id = ++sequence;
        error.hidden = true;
        list.setAttribute('aria-busy', 'true');
        const params = new URLSearchParams({ slug, manage: '1', panel: 'guests', q: query.search, filter: query.filter, page: String(query.page) });
        try {
          const d = await request('/api/events?' + params, 'GET');
          if (alive && id === sequence) { dirtyGuests = false; paint(d); }
        } catch (e) {
          if (alive && id === sequence) { error.textContent = e.message; error.hidden = false; }
        } finally { if (alive && id === sequence) list.removeAttribute('aria-busy'); }
      }
      input.addEventListener('input', () => { query.search = input.value; query.page = 1; sequence++; clearTimeout(timer); timer = setTimeout(fetchGuests, 225); });
      filter.addEventListener('change', () => { query.filter = filter.value; query.page = 1; void fetchGuests(); });
      const exportBtn = p.seeAnswers && data.fullList ? h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => guard(exportBtn, async () => { const r = await request(`/api/events?slug=${encodeURIComponent(slug)}&export=guests`, 'GET'); download(r.filename, r.text, 'text/csv'); }) }, icon('download', 18), 'Export CSV') : null;
      box.append(exportBtn, h('div', { class: 'ev-two' }, h('label', { class: 'ev-f' }, h('span', { text: 'Find a guest' }), h('span', { class: 'n-in' }, input)),
        data.fullList ? h('label', { class: 'ev-f' }, h('span', { text: 'Status' }), h('span', { class: 'n-in' }, filter)) : null), result, error, list, pages);
      if (dirtyGuests || query.search || query.filter || query.page > 1) void fetchGuests();
      else paint(data);
      return box;
    },
    checkin() {
      const box = h('div');
      cleanup = buildScanner(box, { request, slug, onCheckedIn: () => {
        dirtyGuests = true;
        void refresh({ render: false }).catch(() => {});
      } });
      return box;
    },
    form() {
      const fields = data.form ?? [];
      const items = formDraft ??= fields.map((f) => ({ ...f }));
      const wrap = h('div', { class: 'ev-form' });
      const editors = [];
      const paint = () => {
        editors.length = 0;
        wrap.replaceChildren(...items.map((q, i) => {
          const label = h('input', { value: q.label, maxlength: 200, 'aria-label': 'Question' }); label.addEventListener('input', () => { q.label = label.value; });
          const type = h('select', { 'aria-label': 'Type' }, ...[['short', 'Short answer'], ['long', 'Long answer'], ['choice', 'Choice'], ['link', 'Link'], ['checkbox', 'Checkbox']].map(([v, t]) => h('option', { value: v, text: t }))); type.value = q.type; type.addEventListener('change', () => { q.type = type.value; paint(); wrap.children[i].querySelector(q.type === 'choice' ? '.ev-choice-row input' : 'select')?.focus(); });
          const options = q.type === 'choice' ? choiceInputs(q) : null;
          editors[i] = options;
          const req = h('input', { type: 'checkbox', checked: q.required }); req.addEventListener('change', () => { q.required = req.checked; });
          return h('div', { class: 'ev-fq' }, h('div', { class: 'ev-two' }, h('span', { class: 'n-in' }, label), h('span', { class: 'n-in' }, type)), options?.el,
            h('div', { style: 'display:flex;justify-content:space-between;gap:12px;align-items:center' }, h('label', { class: 'ev-check' }, req, 'Required'), h('button', { type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': 'Remove question', title: 'Remove question', onclick: () => { items.splice(i, 1); paint(); } }, icon('x'))));
        }));
      };
      paint();
      const feedback = h('p', { role: 'status', class: 'ev-note' });
      const problem = h('p', { role: 'alert', class: 'ev-error', hidden: true });
      const add = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => {
        if (items.length < 12) { items.push({ type: 'short', label: '', required: false }); paint(); wrap.lastElementChild.querySelector('input').focus(); }
        else { problem.textContent = 'You can add up to 12 questions.'; problem.hidden = false; }
      } }, icon('plus'), 'Add a question');
      const save = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => guard(save, async () => {
        problem.hidden = true; feedback.textContent = '';
        for (const editor of editors) editor?.show();
        const invalid = items.findIndex((f) => !f.label.trim() || (f.type === 'choice' && choiceValues(f.options).length < 2));
        if (invalid >= 0) {
          const f = items[invalid];
          const missingLabel = !f.label.trim();
          if (missingLabel) {
            problem.textContent = `Question ${invalid + 1}: enter a question.`;
            problem.hidden = false;
          } else editors[invalid]?.show('Enter at least two different options.');
          (missingLabel ? wrap.children[invalid].querySelector('input') : editors[invalid]?.control)?.focus();
          return;
        }
        try {
          await call({ action: 'form', fields: items.map(({ type, label, options, required }) => ({ type, label, options: type === 'choice' ? choiceValues(options) : [], required })) });
          savedQuestionCount = items.length;
          syncTabBadges();
          feedback.textContent = 'Form saved. Existing answers are unchanged.';
        } catch (e) { problem.textContent = e.message; problem.hidden = false; }
      }) }, icon('check', 16), 'Save form');
      return h('div', { class: 'ev-form' }, h('p', { class: 'ev-note', text: 'Changes apply to people who register from now on.' }), wrap, problem, feedback, h('div', { class: 'ev-actions' }, add, save));
    },
    permissions() {
      const canSwitch = p.setPermissions;
      const sw = data.switches ?? {};
      const mk = (key, label, sub) => { const i = h('input', { type: 'checkbox', checked: sw[key], disabled: !canSwitch, 'aria-label': label, 'aria-describedby': 'ev-switch-help-' + key }); i.addEventListener('change', () => guard(i, async () => {
        const checked = i.checked;
        try { await call({ action: 'switches', [key]: checked }); sw[key] = checked; say('Permissions saved.'); }
        catch (e) { i.checked = Boolean(sw[key]); throw e; }
      })); return h('label', { class: 'ev-switch' }, i, h('span', { class: 'ev-switch-copy' }, label, h('small', { id: 'ev-switch-help-' + key, text: sub }))); };
      function teamAvatar(member) {
        const fallback = h('span', { text: initials(member.name) });
        const avatar = h('span', { class: 'ev-av ev-host-avatar', 'aria-hidden': 'true' }, fallback);
        // The management response deliberately contains names and roles, not team photos.
        // Use exactly the signed-in viewer's own photo shown in the workspace header.
        const photoUrl = uid && member.userId === uid ? viewer?.photoUrl : null;
        if (typeof photoUrl === 'string' && /^(https:\/\/|data:image\/jpeg;base64,)/i.test(photoUrl)) {
          const photo = h('img', { alt: '', width: 32, height: 32, decoding: 'async', referrerpolicy: 'no-referrer' });
          avatar.append(photo);
          paintAvatarPhoto(photo, photoUrl);
        }
        return avatar;
      }
      const team = h('div', {}, ...(data.team ?? []).map((m) => h('div', { class: 'ev-guest' }, teamAvatar(m), h('span', {}, h('b', { text: m.name }), h('small', { 'data-team-role': '', style: 'display:block;color:var(--mut)', text: { host: 'Host', co_host: 'Co-host', checkin: 'Check-in staff' }[m.role] })),
        m.role !== 'host' && p.changeRoles ? (() => {
          const role = h('select', { 'aria-label': `Role for ${m.name}` }, h('option', { value: 'checkin', text: 'Check-in staff' }), h('option', { value: 'co_host', text: 'Co-host' }));
          role.value = m.role;
          role.addEventListener('change', () => guard(role, async () => {
            try { await call({ action: 'setRole', userId: m.userId, role: role.value }); m.role = role.value;
              role.closest('.ev-guest').querySelector('[data-team-role]').textContent = role.selectedOptions[0].textContent;
              say('Team role updated.'); }
            catch (e) { role.value = m.role; throw e; }
          }));
          const remove = iconButton('x', `Remove ${m.name} from the team`, () => guard(remove, async () => {
            await call({ action: 'removeRole', userId: m.userId }); await refresh(); say('Team access removed.');
          }));
          return h('div', { class: 'ev-gbtns' }, role, remove);
        })() : h('span'))));
      const email = h('input', { type: 'email', placeholder: 'their@email.com', 'aria-label': 'Email of a Ledgerline member', maxlength: 200 });
      const roleSel = h('select', { 'aria-label': 'Role' }, h('option', { value: 'checkin', text: 'Check-in staff' }), h('option', { value: 'co_host', text: 'Co-host' }));
      const add = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => guard(add, async () => { if (!email.value.trim()) { email.focus(); throw new Error('Enter the email of a LedgerLine member.'); }
        if (!email.reportValidity()) return;
        await call({ action: 'setRole', email: email.value.trim(), role: roleSel.value }); say('Added to the team.'); await refresh(); }) }, icon('plus', 16), 'Add to team');
      const table = h('table', { class: 'ev-matrix' }, h('thead', {}, h('tr', {}, ...['What they can do', 'Host', 'Co-host', 'Check-in'].map((t) => h('th', { scope: 'col', text: t })))), h('tbody', {}, ...MATRIX.map((r) => h('tr', {}, h('th', { scope: 'row', style: 'font-weight:500', text: r[0] }), ...r.slice(1).map((v) => h('td', { text: v }))))));
      return h('div', { class: 'ev-form' }, h('h2', { text: 'Team', style: 'font-size:18px;margin:0' }), team,
        p.invite ? h('div', { class: 'ev-two', style: 'align-items:end' }, h('label', { class: 'ev-f' }, h('span', { text: 'Add by email' }), h('span', { class: 'n-in' }, email)), h('label', { class: 'ev-f' }, h('span', { text: 'Role' }), h('span', { class: 'n-in' }, roleSel))) : null, p.invite ? add : h('p', { class: 'ev-note', text: 'The host has not enabled co-host invitations.' }),
        h('h2', { text: 'Host switches', style: 'font-size:18px;margin:12px 0 0' }),
        mk('cohostCanInvite', 'Co-hosts can invite team', 'Off by default.'), mk('cohostCanCancel', 'Co-hosts can cancel the event', 'Off by default.'), mk('staffSeeList', 'Check-in staff can see the full list', 'Otherwise they search by name at the door.'),
        !canSwitch ? h('p', { class: 'ev-note', text: 'Only the host can change these.' }) : null,
        h('h2', { text: 'What each role can do', style: 'font-size:18px;margin:12px 0 0' }), h('div', { class: 'ev-matrixwrap' }, table));
    },
    recap() {
      const body = h('textarea', { rows: 6, maxlength: 1500, 'aria-label': 'Recap' });
      body.value = data.details?.recap ?? '';
      const note = h('p', { class: 'ev-error', role: 'alert', hidden: true }), info = h('p', { class: 'ev-note', role: 'status' });
      const send = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => guard(send, async () => {
        note.hidden = true; info.textContent = '';
        try { await call({ action: 'recap', text: body.value.trim() }); info.textContent = data.details?.recapAt ? 'Recap updated.' : 'Recap posted. Guests who were going are told.'; data.details = { ...data.details, recap: body.value.trim(), recapAt: new Date().toISOString() }; syncTabBadges(); }
        catch (e) { note.textContent = e.message; note.hidden = false; }
      }) }, icon('mail'), data.details?.recapAt ? 'Update recap' : 'Post recap');
      return h('div', { class: 'ev-form' }, h('p', { class: 'ev-note', text: 'What you covered and what comes next. Guests who were going can read it on the event page. No trade calls, signals or results.' }),
        h('label', { class: 'ev-f' }, h('span', { text: 'Recap' }), h('span', { class: 'n-in' }, body)), note, info, h('div', { class: 'ev-actions' }, send));
    },
    messages() {
      const labels = { going: 'Going', waitlist: 'Waitlist', pending: 'Pending approval' };
      const body = h('textarea', { rows: 4, maxlength: 300, placeholder: 'Doors open at 6. Bring a laptop if you like.', 'aria-label': 'Message' });
      body.value = messageDraft;
      body.addEventListener('input', () => { messageDraft = body.value; });
      const aud = h('select', { 'aria-label': 'Who gets it' }, ...Object.entries(labels).map(([value, label]) => h('option', { value, text: label })));
      aud.value = audience;
      aud.addEventListener('change', () => { audience = aud.value; });
      const note = h('p', { class: 'ev-error', role: 'alert', hidden: true });
      const info = h('p', { class: 'ev-note', role: 'status' });
      const history = h('div', { class: 'ev-message-history' });
      function paintHistory() {
        history.replaceChildren(h('h2', { text: 'Message history' }), ...(data.messages?.length ? data.messages.map((m) => h('article', { class: 'n-out ev-card' },
          h('p', { class: 'ev-note', text: `Sent by ${m.sender} · ${m.recipients} ${m.recipients === 1 ? 'guest' : 'guests'} ${({ going: 'in Going', waitlist: 'on the waitlist', pending: 'awaiting approval' })[m.audience] ?? 'in the selected group'} · ${new Date(m.at).toLocaleString()}` }),
          h('p', { class: 'ev-message-body', text: m.body }))) : [h('p', { class: 'ev-note', text: 'No messages yet.' })]));
      }
      const send = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => guard(send, async () => {
        note.hidden = true; info.textContent = '';
        try {
          const text = body.value.trim();
          if (!text) { body.focus(); throw new Error('Write a message first.'); }
          const r = await call({ action: 'message', audience: aud.value, body: text });
          if (messageDraft.trim() === text) { messageDraft = ''; body.value = ''; }
          info.textContent = `Queued for ${r.sent} ${r.sent === 1 ? 'guest' : 'guests'}. Delivery respects their notification settings.`;
          // Keep the saved draft state and confirmation even if the history refresh fails.
          try { await refresh({ render: false }); paintHistory(); }
          catch { info.textContent += ' Reopen this page to refresh history.'; }
        } catch (e) { note.textContent = e.message; note.hidden = false; }
      }) }, icon('mail'), 'Send message');
      paintHistory();
      return h('div', { class: 'ev-form' }, h('p', { class: 'ev-note', text: 'Send event logistics only, such as time, place or what to bring. Messages can be up to 300 characters.' }), h('label', { class: 'ev-f' }, h('span', { text: 'Send to' }), h('span', { class: 'n-in' }, aud)), h('label', { class: 'ev-f' }, h('span', { text: 'Message' }), h('span', { class: 'n-in' }, body)), note, info, h('div', { class: 'ev-actions' }, send), history);
    },
  };

  function guestRow(g, refreshGuests) {
    const [label, tone] = STATUS[g.status] ?? [g.status, ''];
    const btns = h('div', { class: 'ev-gbtns' });
    const act = (text, symbol, fn, cls = 'btn btn-secondary') => { const b = h('button', { type: 'button', class: cls, onclick: () => guard(b, async () => { await fn(); dirtyGuests = true; await Promise.all([refresh({ render: false }), refreshGuests()]); }) }, icon(symbol, 16), text); btns.append(b); };
    if (g.status === 'pending' && p.decide) { act('Approve', 'check', () => call({ action: 'decide', registrationId: g.id, requestAt: g.at, approve: true }), 'btn btn-primary'); act('Decline', 'x', () => call({ action: 'decide', registrationId: g.id, requestAt: g.at, approve: false })); }
    if (g.status === 'going' && p.scan) act('Check in', 'scan', () => call({ action: 'checkin', registrationId: g.id }));
    if (g.status === 'checked_in' && p.scan) act('Undo check-in', 'back', async () => {
      await call({ action: 'checkin', registrationId: g.id, undo: true });
      say('Check-in undone. Registration is still confirmed.');
    });
    const removalVersion = g.status === 'checked_in' && g.checkedInAt ? { checkedInAt: g.checkedInAt }
      : g.status === 'going' && g.registrationUpdatedAt ? { registrationUpdatedAt: g.registrationUpdatedAt } : null;
    if (g.canRemove === true && removalVersion && p.removeGuest) {
      const remove = iconButton('trash', 'Remove registration: ' + g.name, () => {
        if (!confirm(`Cancel ${g.name}’s registration? The guest will no longer count as Going, the ticket will stop working, and the seat may go to someone on the waitlist.`)) return;
        void guard(remove, async () => {
          await call({ action: 'removeGuest', registrationId: g.id, ...removalVersion, confirm: true });
          say('Registration removed.'); dirtyGuests = true;
          await Promise.all([refresh({ render: false }), refreshGuests()]);
        });
      });
      btns.append(remove);
    }
    const answers = (g.answers ?? []).filter((a) => a.value !== '');
    return h('div', { class: 'ev-guest' }, h('span', { class: 'ev-av', 'aria-hidden': 'true', text: initials(g.name) }), h('span', {}, h('b', { text: g.name }), ' ', h('span', { class: 'ev-tag ' + tone, text: label })), btns,
      answers.length ? h('dl', {}, ...answers.flatMap((a) => [h('dt', { text: a.label }), h('dd', { text: typeof a.value === 'boolean' ? (a.value ? 'Yes' : 'No') : String(a.value) })])) : null);
  }

  async function refresh({ render = true } = {}) {
    const view = current;
    const id = ++requestId;
    const next = await reload();
    if (signal?.aborted || id !== requestId) return;
    data = next;
    savedQuestionCount = data.form?.length ?? 0;
    syncTabBadges();
    if ((render && current === view) || (view !== 'overview' && current === 'overview')) show(current, false);
  }
  function show(key, animate = true) {
    if (current === 'checkin' && key !== 'checkin') dirtyGuests = true;
    cleanup?.(); cleanup = null; current = key;
    for (const b of bar.querySelectorAll('button')) {
      const on = b.dataset.key === key;
      b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      if (on) panel.setAttribute('aria-labelledby', b.id);
    }
    panel.replaceChildren(views[key]());
    if (animate) revealList(panel, ':scope > *', { y: 6, stagger: 0 });
  }
  function syncTabBadges() {
    const { pending = 0, checkedIn = 0 } = data.counts ?? {};
    const count = (n, one, many = one + 's', attention = false) => n > 0
      ? { text: n > 99 ? '99+' : String(n), description: `${n} ${n === 1 ? one : many}`, attention }
      : null;
    const dot = (on, description) => on ? { text: '', description } : null;
    const badges = {
      guests: p.decide && pending > 0
        ? count(pending, 'request awaiting approval', 'requests awaiting approval', true)
        : count(data.fullList ? data.guestTotal : 0, 'registration'),
      checkin: count(checkedIn, 'guest checked in', 'guests checked in'),
      form: count(savedQuestionCount, 'saved question'),
      insights: count(data.feedback?.count, 'feedback response'),
      permissions: count(data.team?.filter(m => m.role !== 'host').length, 'additional team member'),
      messages: dot(data.messages?.length, 'Has sent messages'),
      recap: dot(data.details?.recapAt, 'Recap published'),
    };
    for (const tab of bar.querySelectorAll('button')) {
      const badge = badges[tab.dataset.key];
      const mark = tab.querySelector('.ev-tab-badge');
      const description = tab.querySelector('[data-badge-description]');
      mark.hidden = !badge;
      mark.textContent = badge?.text ?? '';
      mark.classList.toggle('is-dot', Boolean(badge && !badge.text));
      mark.classList.toggle('needs-review', Boolean(badge?.attention));
      description.textContent = badge?.description ?? '';
      if (badge) tab.setAttribute('aria-describedby', description.id);
      else tab.removeAttribute('aria-describedby');
    }
  }
  const tabIcons = { overview: 'list', guests: 'users', checkin: 'scan', form: 'list', insights: 'timeline', permissions: 'lock', messages: 'mail', recap: 'check' };
  for (const [key, label] of tabs) {
    const id = 'event-manage-' + key;
    bar.append(h('button', { type: 'button', id, role: 'tab', 'aria-controls': panel.id, 'data-key': key, onclick: () => key !== current && show(key) },
      icon(tabIcons[key], 16), label, h('span', { class: 'ev-tab-badge', 'aria-hidden': 'true', hidden: true }),
      h('span', { id: id + '-badge-description', 'data-badge-description': '', hidden: true })));
  }
  syncTabBadges();
  bar.addEventListener('keydown', (ev) => {
    const keys = tabs.map((t) => t[0]), i = keys.indexOf(current);
    const next = ({ ArrowRight: keys[(i + 1) % keys.length], ArrowLeft: keys[(i - 1 + keys.length) % keys.length], Home: keys[0], End: keys.at(-1) })[ev.key];
    if (next) { ev.preventDefault(); if (current !== next) show(next); bar.querySelector(`[data-key=${next}]`).focus(); }
  });

  const e = data.event, when = fullWhen(e);
  root.replaceChildren(h('div', { class: 'ev-top' }, h('div', {}, h('p', { class: 'ev-mono', text: `${when.date} · ${when.time}` }), h('h1', { text: e.title }), h('p', { text: { host: 'You are the host.', co_host: 'You are a co-host.', checkin: 'You are on the check-in team.' }[role] })), h('div', { class: 'ev-actions' }, aLink('/e/' + slug, 'Event page', undefined, 'forward'),
    p.delete ? iconButton('trash', 'Delete event', (ev) => deleteConfirmation(ev.currentTarget), { class: 'btn btn-secondary ev-ib ev-delete-trigger', 'data-no-icon': '' }) : null)), bar, panel);
  show(current, false);
  revealList(root, ':scope > *', { y: 14 });
  signal?.addEventListener('abort', () => cleanup?.(), { once: true });
}
