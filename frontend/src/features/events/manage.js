/* Manage one event. Which tabs you see depends on your role; the server decides what each one may do. */
import { h, icon, iconButton, say, initials, fullWhen, coverStyle } from './ui.js';
import { aLink, empty } from './parts.js';
import { formFields } from './event-page.js';
import { buildScanner } from './scanner.js';
import { slidePill, swap, countUp, revealList, gsap, calm, arrive } from './motion.js';

const STATUS = { going: ['Going', 'go'], checked_in: ['Checked in', 'go'], pending: ['Pending', 'wait'], waitlisted: ['Waitlist', 'wait'], offered: ['Seat offered', 'wait'], declined: ['Declined', 'stop'] };
// The same table the server enforces, shown so a co-host or staff member can see what they may do.
const MATRIX = [
  ['See guest names', 'Yes', 'Yes', 'Yes'], ['Read registration answers', 'Yes', 'Yes', 'No'], ['See the full guest list', 'Yes', 'Yes', 'Switch'],
  ['Approve or decline', 'Yes', 'Yes', 'No'], ['Check guests in', 'Yes', 'Yes', 'Yes'], ['Edit event and form', 'Yes', 'Yes', 'No'],
  ['Message guests', 'Yes', 'Yes', 'No'], ['Invite team', 'Yes', 'Switch', 'No'], ['Change roles and switches', 'Yes', 'No', 'No'], ['Cancel the event', 'Yes', 'Switch', 'No'], ['Permanently delete the event', 'Yes', 'No', 'No'],
];

export function buildManage(root, { data, request, reload, signal }) {
  const slug = data.event.slug, p = data.permissions;
  const role = data.role;
  const lead = role === 'host' || role === 'co_host';
  const tabs = [lead && ['overview', 'Overview'], ['guests', 'Guests'], p.scan && ['checkin', 'Check-in'], p.edit && ['form', 'Form'], lead && ['permissions', 'Permissions'], p.message && ['messages', 'Messages']].filter(Boolean);
  let current = tabs[0][0], cleanup = null;
  const panel = h('div', { role: 'tabpanel' });
  const bar = h('div', { class: 'ev-tabs', role: 'tablist', 'aria-label': 'Manage' });
  const pill = h('span', { class: 'ev-pill', 'aria-hidden': 'true' });
  bar.append(pill);
  const call = (body) => request('/api/events', 'POST', { slug, ...body });
  const guard = async (button, fn) => { button.disabled = true; try { await fn(); } catch (e) { say(e.message); } finally { button.disabled = false; } };

  function deleteConfirmation(trigger) {
    const error = h('p', { class: 'ev-error', role: 'alert', hidden: true });
    const back = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => dialog.close() }, 'Keep event');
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
    } }, 'Delete permanently');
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
      const c = data.counts;
      const stat = (label, n) => { const s = h('strong', { text: '0' }); countUp(s, n); return h('div', { class: 'ev-stat' }, s, h('span', { text: label })); };
      const days = data.perDay ?? [], max = Math.max(1, ...days.map((d) => d.n));
      const bars = h('div', { class: 'ev-bars', role: 'img', 'aria-label': 'Registrations in the last 10 days: ' + (days.map((d) => `${d.day} ${d.n}`).join(', ') || 'none') }, ...days.map((d) => h('i', { style: `height:${Math.max(4, (d.n / max) * 100)}%`, title: `${d.day}: ${d.n}` })));
      if (!calm() && days.length) gsap.from(bars.children, { scaleY: 0, duration: 0.7, ease: 'power3.out', stagger: 0.04 });
      return h('div', { class: 'ev-form' }, h('div', { class: 'ev-stats' }, stat('Going', c.going), stat('Checked in', c.checkedIn), stat('Waiting for approval', c.pending), stat('On waitlist', c.waitlist)),
        days.length ? h('div', { class: 'n-out ev-card' }, h('h2', { text: 'New registrations, last 10 days' }), bars) : h('p', { class: 'ev-note', text: 'No registrations yet.' }),
        h('div', { class: 'ev-actions' }, aLink('/e/' + slug, 'View event page'), p.edit ? aLink('/events/new?edit=' + slug, 'Edit event') : null,
          p.cancel && data.event.status === 'live' ? (() => { const b = h('button', { type: 'button', class: 'btn btn-danger', onclick: () => { if (confirm('Cancel this event? Everyone registered is told.')) guard(b, async () => { await call({ action: 'cancelEvent' }); say('Event cancelled.'); await refresh(); }); } }, 'Cancel event'); return b; })() : null));
    },
    guests() {
      const box = h('div', { class: 'ev-form' });
      const list = h('div', { 'aria-live': 'polite' });
      const paint = (guests) => {
        list.replaceChildren(...(guests.length ? guests.map(guestRow) : [empty(data.fullList ? 'No guests yet' : 'No matches', data.fullList ? 'Registrations show up here.' : 'Type at least two letters of a name.')]));
        revealList(list, '.ev-guest', { y: 8, stagger: 0.025 });
      };
      if (!data.fullList) {
        const q = h('input', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search guests', maxlength: 40 });
        let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { try { paint((await request(`/api/events?slug=${encodeURIComponent(slug)}&manage=1&q=${encodeURIComponent(q.value)}`, 'GET')).guests); } catch (e) { say(e.message); } }, 250); });
        box.append(h('label', { class: 'ev-f' }, h('span', { text: 'Find a guest' }), h('span', { class: 'n-in' }, q)));
      } else box.append(h('p', { class: 'ev-note', text: `${data.guests.length} on the list.` }));
      box.append(list); paint(data.guests); return box;
    },
    checkin() {
      const box = h('div');
      cleanup = buildScanner(box, { request, slug, onCheckedIn: () => {} });
      return box;
    },
    form() {
      const fields = data.form ?? [];
      let items = fields.map((f) => ({ ...f }));
      const wrap = h('div', { class: 'ev-form' });
      const paint = () => {
        wrap.replaceChildren(...items.map((q, i) => {
          const label = h('input', { value: q.label, maxlength: 200, 'aria-label': 'Question' }); label.addEventListener('input', () => { q.label = label.value; });
          const type = h('select', { 'aria-label': 'Type' }, ...[['short', 'Short answer'], ['long', 'Long answer'], ['choice', 'Choice'], ['link', 'Link'], ['checkbox', 'Checkbox']].map(([v, t]) => h('option', { value: v, text: t }))); type.value = q.type; type.addEventListener('change', () => { q.type = type.value; if (q.type === 'choice' && !q.options?.length) q.options = ['Yes', 'No']; paint(); });
          const opts = h('textarea', { rows: 2, 'aria-label': 'Options', placeholder: 'One option per line' }); opts.value = (q.options ?? []).join('\n'); opts.addEventListener('input', () => { q.options = opts.value.split('\n').map((s) => s.trim()).filter(Boolean); });
          const req = h('input', { type: 'checkbox', checked: q.required }); req.addEventListener('change', () => { q.required = req.checked; });
          return h('div', { class: 'ev-fq' }, h('div', { class: 'ev-two' }, h('span', { class: 'n-in' }, label), h('span', { class: 'n-in' }, type)), q.type === 'choice' ? h('span', { class: 'n-in' }, opts) : null,
            h('div', { style: 'display:flex;justify-content:space-between;gap:12px;align-items:center' }, h('label', { class: 'ev-check' }, req, 'Required'), h('button', { type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': 'Remove question', title: 'Remove question', onclick: () => { items.splice(i, 1); paint(); } }, icon('x'))));
        }));
      };
      paint();
      const add = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => { if (items.length < 12) { items.push({ type: 'short', label: '', options: [], required: false }); paint(); } } }, icon('plus'), 'Add a question');
      const save = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => guard(save, async () => { await call({ action: 'form', fields: items.map(({ type, label, options, required }) => ({ type, label, options, required })) }); say('Form saved. Guests already registered keep their answers.'); }) }, 'Save form');
      return h('div', { class: 'ev-form' }, h('p', { class: 'ev-note', text: 'Changes apply to people who register from now on.' }), wrap, h('div', { class: 'ev-actions' }, add, save));
    },
    permissions() {
      const canSwitch = p.setPermissions;
      const sw = data.switches ?? {};
      const mk = (key, label, sub) => { const i = h('input', { type: 'checkbox', checked: sw[key], disabled: !canSwitch, style: 'width:22px;height:22px', 'aria-label': label }); i.addEventListener('change', () => guard(i, async () => { await call({ action: 'switches', [key]: i.checked }); sw[key] = i.checked; say('Saved.'); })); return h('label', { class: 'ev-switch' }, h('span', {}, label, h('small', { text: sub })), i); };
      const team = h('div', {}, ...(data.team ?? []).map((m) => h('div', { class: 'ev-guest' }, h('span', { class: 'ev-av', 'aria-hidden': 'true', text: initials(m.name) }), h('span', {}, h('b', { text: m.name }), h('small', { style: 'display:block;color:var(--mut)', text: { host: 'Host', co_host: 'Co-host', checkin: 'Check-in staff' }[m.role] })),
        m.role !== 'host' && p.changeRoles ? (() => { const b = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => guard(b, async () => { await call({ action: 'removeRole', userId: m.userId }); await refresh(); }) }, 'Remove'); return b; })() : h('span'))));
      const email = h('input', { type: 'email', placeholder: 'their@email.com', 'aria-label': 'Email of a Ledgerline member', maxlength: 200 });
      const roleSel = h('select', { 'aria-label': 'Role' }, h('option', { value: 'checkin', text: 'Check-in staff' }), h('option', { value: 'co_host', text: 'Co-host' }));
      const add = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => guard(add, async () => { await call({ action: 'setRole', email: email.value.trim(), role: roleSel.value }); say('Added to the team.'); await refresh(); }) }, 'Add to team');
      const table = h('table', { class: 'ev-matrix' }, h('thead', {}, h('tr', {}, ...['What they can do', 'Host', 'Co-host', 'Check-in'].map((t) => h('th', { scope: 'col', text: t })))), h('tbody', {}, ...MATRIX.map((r) => h('tr', {}, h('th', { scope: 'row', style: 'font-weight:500', text: r[0] }), ...r.slice(1).map((v) => h('td', { text: v }))))));
      return h('div', { class: 'ev-form' }, h('h2', { text: 'Team', style: 'font-size:18px;margin:0' }), team,
        p.invite ? h('div', { class: 'ev-two', style: 'align-items:end' }, h('label', { class: 'ev-f' }, h('span', { text: 'Add by email' }), h('span', { class: 'n-in' }, email)), h('label', { class: 'ev-f' }, h('span', { text: 'Role' }), h('span', { class: 'n-in' }, roleSel))) : null, p.invite ? add : h('p', { class: 'ev-note', text: 'Only the host can invite people to the team.' }),
        h('h2', { text: 'Host switches', style: 'font-size:18px;margin:12px 0 0' }),
        mk('cohostCanInvite', 'Co-hosts can invite team', 'Off by default.'), mk('cohostCanCancel', 'Co-hosts can cancel the event', 'Off by default.'), mk('staffSeeList', 'Check-in staff can see the full list', 'Otherwise they search by name at the door.'),
        !canSwitch ? h('p', { class: 'ev-note', text: 'Only the host can change these.' }) : null,
        h('h2', { text: 'What each role can do', style: 'font-size:18px;margin:12px 0 0' }), h('div', { class: 'ev-matrixwrap' }, table));
    },
    messages() {
      const body = h('textarea', { rows: 4, maxlength: 1000, placeholder: 'Doors open at 6. Bring a laptop if you like.', 'aria-label': 'Message' });
      const aud = h('select', { 'aria-label': 'Who gets it' }, h('option', { value: 'going', text: 'People who are going' }), h('option', { value: 'waitlist', text: 'People on the waitlist' }), h('option', { value: 'pending', text: 'People waiting for approval' }));
      const note = h('p', { class: 'ev-error', role: 'alert', hidden: true });
      const send = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { note.hidden = true; guard(send, async () => { try { const r = await call({ action: 'message', audience: aud.value, body: body.value }); say(`Sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}.`); body.value = ''; } catch (e) { note.textContent = e.message; note.hidden = false; } }); } }, icon('mail'), 'Send message');
      return h('div', { class: 'ev-form' }, h('p', { class: 'ev-note', text: 'Logistics only: time, place, what to bring. No trade calls, signals or results.' }), h('label', { class: 'ev-f' }, h('span', { text: 'Send to' }), h('span', { class: 'n-in' }, aud)), h('label', { class: 'ev-f' }, h('span', { text: 'Message' }), h('span', { class: 'n-in' }, body)), note, h('div', { class: 'ev-actions' }, send));
    },
  };

  function guestRow(g) {
    const [label, tone] = STATUS[g.status] ?? [g.status, ''];
    const btns = h('div', { class: 'ev-gbtns' });
    const act = (text, fn, cls = 'btn btn-secondary') => { const b = h('button', { type: 'button', class: cls, onclick: () => guard(b, async () => { await fn(); await refresh(); }) }, text); btns.append(b); };
    if (g.status === 'pending' && p.decide) { act('Approve', () => call({ action: 'decide', registrationId: g.id, approve: true }), 'btn btn-primary'); act('Decline', () => call({ action: 'decide', registrationId: g.id, approve: false })); }
    if (g.status === 'going' && p.scan) act('Check in', () => call({ action: 'checkin', registrationId: g.id }));
    if (g.status === 'checked_in' && p.scan) act('Undo', () => call({ action: 'checkin', registrationId: g.id, undo: true }));
    const answers = (g.answers ?? []).filter((a) => a.value !== '' && a.value !== false);
    return h('div', { class: 'ev-guest' }, h('span', { class: 'ev-av', 'aria-hidden': 'true', text: initials(g.name) }), h('span', {}, h('b', { text: g.name }), ' ', h('span', { class: 'ev-tag ' + tone, text: label })), btns,
      answers.length ? h('dl', {}, ...answers.flatMap((a) => [h('dt', { text: a.label }), h('dd', { text: a.value === true ? 'Yes' : String(a.value) })])) : null);
  }

  async function refresh() {
    const keep = current;
    data = await reload();
    if (signal?.aborted) return;
    show(keep, false);
  }
  function show(key, animate = true) {
    cleanup?.(); cleanup = null; current = key;
    for (const b of bar.querySelectorAll('button')) { const on = b.dataset.key === key; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on) slidePill(pill, b, { first: !animate }); }
    const put = () => panel.replaceChildren(views[key]());
    if (animate) swap(panel, put); else put();
  }
  for (const [key, label] of tabs) bar.append(h('button', { type: 'button', role: 'tab', 'data-key': key, onclick: () => key !== current && show(key) }, label));
  bar.addEventListener('keydown', (ev) => {
    const keys = tabs.map((t) => t[0]), i = keys.indexOf(current);
    const next = ev.key === 'ArrowRight' ? keys[(i + 1) % keys.length] : ev.key === 'ArrowLeft' ? keys[(i - 1 + keys.length) % keys.length] : null;
    if (next) { ev.preventDefault(); show(next); bar.querySelector(`[data-key=${next}]`).focus(); }
  });

  const e = data.event, when = fullWhen(e);
  root.replaceChildren(h('div', { class: 'ev-top' }, h('div', {}, h('p', { class: 'ev-mono', text: `${when.date} · ${when.time}` }), h('h1', { text: e.title }), h('p', { text: { host: 'You are the host.', co_host: 'You are a co-host.', checkin: 'You are on the check-in team.' }[role] })), h('div', { class: 'ev-actions' }, aLink('/e/' + slug, 'Event page'),
    p.delete ? iconButton('trash', 'Delete event', (ev) => deleteConfirmation(ev.currentTarget), { class: 'btn btn-secondary ev-ib ev-delete-trigger', 'data-no-icon': '' }) : null)), bar, panel);
  requestAnimationFrame(() => { show(current, false); revealList(root, ':scope > *', { y: 14 }); });
  signal?.addEventListener('abort', () => cleanup?.(), { once: true });
}
