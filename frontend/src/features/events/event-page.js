/* One event: what it is, and what you can do about it right now. */
import { h, icon, iconButton, say, fullWhen, tzName, coverStyle, initials, download } from './ui.js';
import { aLink, whereLine } from './parts.js';
import { shareEventButton } from './share-event.js';
import { venueMap } from './venue.js';
import { createCoverLoader } from './cover-image.js';
import { arrive, revealList, burst } from './motion.js';

import { buildBoardingPass, watchTicket } from './boarding-pass.js';

const until = (iso) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
let gisPromise;
const loadGis = () => (gisPromise ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = () => { gisPromise = undefined; no(Error('Google sign-in could not load.')); }; document.head.append(s); }));

/** Field inputs for the host's registration form. Returns the element and a reader for the answers. */
export function formFields(fields) {
  const readers = [], wrap = h('div', { class: 'ev-form' });
  for (const f of fields) {
    const id = 'evf-' + f.id;
    let control, read;
    if (f.type === 'checkbox') {
      control = h('input', { type: 'checkbox', id }); read = () => control.checked;
      wrap.append(h('div', { class: 'ev-f', 'data-id': f.id }, h('label', { class: 'ev-check', for: id }, control, h('span', { text: f.label + (f.required ? '' : ' (optional)') })), h('small', { class: 'ev-error', hidden: true })));
    } else {
      if (f.type === 'long') control = h('textarea', { id, maxlength: 2000 });
      else if (f.type === 'choice') control = h('select', { id }, h('option', { value: '', text: 'Choose one' }), ...f.options.map((o) => h('option', { value: o, text: o })));
      else control = h('input', { id, type: f.type === 'link' ? 'url' : 'text', maxlength: f.type === 'link' ? 300 : 200, placeholder: f.type === 'link' ? 'https://' : '' });
      read = () => control.value;
      wrap.append(h('div', { class: 'ev-f', 'data-id': f.id }, h('label', { for: id, class: 'ev-f' }, h('span', { text: f.label + (f.required ? '' : ' (optional)') }), h('span', { class: 'n-in' }, control)), h('small', { class: 'ev-error', hidden: true })));
    }
    readers.push([f.id, read]);
  }
  return {
    el: wrap,
    answers: () => Object.fromEntries(readers.map(([id, read]) => [id, read()])),
    problems(map = {}) {
      for (const row of wrap.querySelectorAll('.ev-f[data-id]')) {
        const msg = map[row.dataset.id], note = row.querySelector('.ev-error');
        row.classList.toggle('bad', Boolean(msg)); note.hidden = !msg; note.textContent = msg ?? '';
      }
      wrap.querySelector('.bad input, .bad textarea, .bad select')?.focus();
    },
  };
}

export function buildEventPage(root, { data, request, reload, config, signal }) {
  const slug = data.event.slug;
  const covers = createCoverLoader(request, signal);
  let stopTicket = () => {};
  const paint = (d) => { if (!signal?.aborted && root.isConnected) { data = d; render(); } };
  const refresh = async () => paint(await reload());

  function render() {
    stopTicket();
    const { event: e, viewer, form, counts } = data;
    const ended = new Date(e.endsAt) < new Date();
    const when = fullWhen(e);
    const team = Boolean(viewer.role);
    const going = ['going', 'checked_in'].includes(viewer.status);

    const meetingReady = Boolean(e.meetingUrl);
    const online = e.format === 'online';
    const onlineDetail = team && meetingReady
      ? h('a', { class: 'ev-sub', href: e.meetingUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Open host meeting link' })
      : going ? null
        : team ? h('span', { class: 'ev-sub', text: 'Add the meeting link in Edit when it’s ready.' })
          : h('span', { class: 'ev-lock' }, icon('lock', 16), 'The meeting link appears here once you’re confirmed.');
    const meta = h('ul', { class: 'ev-meta' },
      h('li', {}, icon('clock'), h('div', {}, h('strong', { text: when.date }), h('span', { class: 'ev-sub', text: `${when.time} · your time (${tzName()})` }))),
      online
        ? h('li', {}, icon('video'), h('div', {}, h('strong', { text: 'Online' }), onlineDetail))
        : h('li', {}, icon('pin'), h('div', {}, h('strong', { text: whereLine(e) }), venueMap(e) ?? (e.locked ? h('span', { class: 'ev-lock' }, icon('lock', 16), 'The exact venue is shared once you are going.') : h('span', { class: 'ev-sub', text: 'No venue address added.' })))));
    const hosts = h('div', {}, h('strong', { text: 'Hosted by ' + (data.hosts.map((x) => x.name).join(', ') || 'a Ledgerline member') }), data.club ? h('p', { class: 'ev-note', text: 'Club: ' + data.club.name }) : null);
    const guests = data.guests?.length ? h('section', {}, h('h2', { text: `${counts.going} going`, style: 'font-size:18px;margin:0 0 8px' }), h('div', { class: 'ev-people' }, ...data.guests.slice(0, 40).map((n) => h('span', { class: 'ev-av', title: n, 'aria-label': n, text: initials(n) })))) : null;

    const teamBar = team ? h('div', { class: 'ev-actions' }, aLink(`/e/${slug}/manage`, 'Manage', 'btn btn-primary'), data.permissions?.edit ? aLink(`/events/new?edit=${slug}`, 'Edit') : null) : null;

    const main = h('div', { class: 'ev-main', style: 'display:grid;gap:24px' }, meta, e.about ? h('p', { class: 'ev-about', text: e.about }) : null, hosts, guests);
    const side = h('aside', {}, h('div', { class: 'n-out ev-card', 'data-side': '' }));
    const cover = h('div', { class: 'ev-cover', style: coverStyle(e.cover) }, h('h1', { text: e.title, tabindex: -1, 'data-event-title': '' }));
    root.replaceChildren(h('div', { class: 'ev-hero' }, h('div', { class: 'ev-actions' }, aLink('/events', 'All events'), shareEventButton(e)), cover, teamBar), h('div', { class: 'ev-cols' }, main, side));
    covers(cover, e, 'full');
    paintSide(side.firstChild, { e, viewer, form, ended, going, team });
    arrive(cover, { y: 16 });
    revealList(main, ':scope > *', { delay: 0.1 });
    arrive(side, { y: 24, delay: 0.15 });
  }

  function paintSide(box, { e, viewer, form, ended, going, team }) {
    const fail = h('p', { class: 'ev-error', role: 'alert', hidden: true });
    const act = async (button, body, done) => {
      button.disabled = true; fail.hidden = true;
      try { const r = await request('/api/events', 'POST', { slug, ...body }); await done?.(r); }
      catch (error) { fail.textContent = error.message; fail.hidden = false; button.disabled = false; return error; }
    };
    if (e.status === 'cancelled') return box.append(h('h2', { text: 'Cancelled' }), h('p', { class: 'ev-note', text: 'The host cancelled this event.' }));
    if (going && e.format === 'online') return onlineSide(box, e, fail, act);
    if (going && data.ticket) return ticketSide(box, e, fail, act);
    if (team) return box.append(h('h2', { text: 'You run this event' }), h('p', { class: 'ev-note', text: 'Guests, check-in and messages are in Manage.' }), aLink(`/e/${slug}/manage`, 'Open Manage', 'btn btn-primary'));
    if (ended) return box.append(h('h2', { text: 'This event has ended' }));
    if (viewer.status === 'pending') {
      const b = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => act(b, { action: 'cancel' }, () => { say('Request withdrawn.'); return refresh(); }) }, 'Withdraw request');
      return box.append(h('h2', { text: 'Request sent' }), h('p', { class: 'ev-note', text: 'The host will look at it. We tell you as soon as they decide.' }), b, fail);
    }
    if (viewer.status === 'waitlisted') {
      const b = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => act(b, { action: 'cancel' }, () => { say('You left the waitlist.'); return refresh(); }) }, 'Leave waitlist');
      return box.append(h('h2', { text: 'You are on the waitlist' }), h('p', { class: 'ev-note', text: 'If a place opens you get 12 hours to confirm it.' }), b, fail);
    }
    if (viewer.status === 'offered') {
      const yes = h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => { const err = await act(yes, { action: 'confirmOffer' }, async () => { await refresh(); }); if (err?.status === 409) refresh().catch(() => {}); } }, 'Confirm my place');
      const no = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => act(no, { action: 'cancel' }, () => { say('Place released.'); return refresh(); }) }, 'No thanks');
      return box.append(h('h2', { text: 'A place opened for you' }), h('p', { class: 'ev-note', text: `Confirm by ${until(viewer.offerExpiresAt)} or it goes to the next person.` }), h('div', { class: 'ev-actions' }, yes, no), fail);
    }
    // Not registered. The form comes first, the venue after.
    const full = e.full;
    const label = e.requireApproval ? 'Request to join' : full ? (e.waitlist ? 'Join waitlist' : 'Event is full') : 'Register';
    const ff = formFields(form);
    const submit = h('button', { type: 'submit', class: 'btn btn-primary', disabled: full && !e.waitlist && !e.requireApproval }, label);
    const f = h('form', { class: 'ev-form', novalidate: true, onsubmit: async (ev) => {
      ev.preventDefault(); ff.problems({});
      const err = await act(submit, { action: 'register', answers: ff.answers() }, async (r) => {
        say(r.status === 'going' ? 'You are going.' : r.status === 'pending' ? 'Request sent.' : 'You are on the waitlist.');
        await refresh();
        if (r.status === 'going') burst(root.querySelector('[data-qr]') ?? root.firstChild);
      });
      if (err?.problems) ff.problems(err.problems);
    } }, ff.el, submit, fail);
    box.append(h('h2', { text: e.requireApproval ? 'Ask to join' : 'Register' }),
      h('p', { class: 'ev-note', text: (e.capacity ? `${data.counts.going} of ${e.capacity} places taken. ` : `${data.counts.going} going. `) + (e.requireApproval ? 'The host approves each request.' : full && e.waitlist ? 'It is full. You can join the waitlist.' : '') }), f);
  }

  function calendarActions() {
    const ics = iconButton('download', 'Download calendar file', async () => {
      try {
        const r = await request(`/api/events?slug=${encodeURIComponent(slug)}&ics=1`, 'GET');
        download(r.filename, r.text);
      } catch (error) { say(error.message); }
    }, { 'data-no-icon': '' });
    const actions = [ics];
    if (config?.googleCalendar && config.googleClientId) {
      const g = iconButton('cal', 'Add to Google Calendar', async () => {
        g.disabled = true;
        try {
          await loadGis();
          const code = await new Promise((ok, no) => google.accounts.oauth2.initCodeClient({ client_id: config.googleClientId, scope: 'https://www.googleapis.com/auth/calendar.events', ux_mode: 'popup', callback: (r) => r.code ? ok(r.code) : no(Error('Google did not connect.')), error_callback: () => no(Error('Google did not connect.')) }).requestCode());
          await request('/api/events', 'POST', { action: 'googleConnect', code });
          await request('/api/events', 'POST', { action: 'syncCalendar', slug });
          say('Added to your Google Calendar.');
        } catch (error) { say(error.message); } finally { g.disabled = false; }
      }, { 'data-no-icon': '' });
      actions.push(g);
    }
    return actions;
  }

  function onlineSide(box, e, fail, act) {
    const leave = h('button', { type: 'button', class: 'ev-text-action', onclick: () => {
      if (confirm('Cancel your registration?')) act(leave, { action: 'cancel' }, () => { say('Registration cancelled.'); return refresh(); });
    } }, 'Cancel registration');
    const join = e.meetingUrl ? h('a', { class: 'btn btn-primary', href: e.meetingUrl, target: '_blank', rel: 'noopener noreferrer', 'data-no-icon': '' }, icon('video', 18), 'Join meeting') : null;
    box.append(h('h2', { text: 'You’re going' }),
      !join ? h('p', { class: 'ev-note', text: 'The host hasn’t added the meeting link yet. It will appear here when ready.' }) : null,
      h('div', { class: 'ev-actions' }, join, ...calendarActions()), leave, fail);
  }

  async function ticketSide(box, e, fail, act) {
    const row = h('div', { class: 'ev-actions' });
    const pass = buildBoardingPass({
      event: e, ticket: data.ticket, viewer: data.viewer,
      onContinue: () => {
        const title = root.querySelector('[data-event-title]');
        title?.focus({ preventScroll: true });
        title?.scrollIntoView({ block: 'start' });
      },
      onAccepted: () => { leave.remove(); },
    });
    box.append(pass.el);
    const close = e.format === 'online' || Date.now() > Date.parse(e.endsAt) + 2 * 3600_000
      ? () => {}
      : watchTicket({ request, slug, viewer: data.viewer, expiresAt: Date.parse(e.endsAt) + 2 * 3600_000,
          onConfirmed: (at) => pass.accept(at),
          onChanged: () => refresh(),
        });
    stopTicket = () => { close(); pass.dispose(); };
    row.append(...calendarActions());
    const leave = h('button', { type: 'button', class: 'btn btn-secondary', 'data-after': '', onclick: () => { if (confirm('Cancel your registration? Your ticket stops working.')) act(leave, { action: 'cancel' }, () => { say('Registration cancelled.'); return refresh(); }); } }, 'Cancel registration');
    box.append(row, data.viewer.status === 'checked_in' ? null : leave, fail);
  }

  render();
  return () => stopTicket();
}
