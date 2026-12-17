import {playHaptic} from '../../haptics.js';
/* One event: what it is, and what you can do about it right now. */
import { playUiSound } from '../../ui-sounds.js';
import { h, icon, iconButton, say, fullWhen, tzName, coverStyle, initials, download } from './ui.js';
import { aLink, eventIconLink, whereLine } from './parts.js';
import { reportEventButton } from './report-event.js';
import { shareEventButton } from './share-event.js';
import { venueMap, venueMapUrls } from './venue.js';
import { eventUpdates } from './event-updates.js';
import { createCoverLoader } from './cover-image.js';
import { loadEventGoogle, eventGoogleCode } from './event-google-client.js';
import { buildMeetingPanel } from './meeting-panel.js';
import { countdownText } from './event-countdown.js';
import { leaveRow } from './event-leave.js';
import { arrive, revealList, burst } from './motion.js';
import { saveButton, followRow, feedbackBlock, detailsBlock, recapBlock, seriesLine } from './event-extras.js';

import { buildBoardingPass, watchTicket } from './boarding-pass.js';
import './boarding-pass-flip.css';

const until = (iso) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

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
  let stopTicket = () => {}, meetingPanel, reapplyTimer, countTimer;
  signal?.addEventListener('abort', () => { clearTimeout(reapplyTimer); clearInterval(countTimer); }, { once: true });
  const paint = (d) => { if (!signal?.aborted && root.isConnected) { data = d; render(); } };
  const refresh = async () => paint(await reload());

  function render() {
    stopTicket(); meetingPanel?.dispose(); clearTimeout(reapplyTimer); clearInterval(countTimer);
    const { event: e, viewer, form, counts } = data;
    const ended = Date.parse(e.endsAt) <= Date.now();
    const when = fullWhen(e);
    const team = Boolean(viewer.role);
    const going = ['going', 'checked_in'].includes(viewer.status);

    meetingPanel = buildMeetingPanel({ event: e, role: viewer.role, config, googleMeet: data.googleMeet, request, refresh, signal });
    const meetingReady = Boolean(e.meetingUrl);
    const online = e.format === 'online';
    const onlineDetail = team && meetingReady
      ? h('a', { class: 'ev-sub', href: e.meetingUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Open host meeting link' })
      : going || meetingPanel ? null
        : team ? h('span', { class: 'ev-sub', text: 'Add the meeting link in Edit when it’s ready.' })
          : h('span', { class: 'ev-lock' }, icon('lock', 16), 'The meeting link appears here once you’re confirmed.');
    const start = new Date(e.startsAt);
    const dateTile = h('span', { class: 'ev-date-tile', 'aria-hidden': 'true' },
      h('small', { text: new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(start) }),
      h('b', { text: String(start.getDate()) }));
    const countdown = h('span', { class: 'ev-sub ev-countdown', 'data-countdown': '' });
    const tickCount = () => { countdown.textContent = e.status === 'live' ? countdownText(e.startsAt, e.endsAt) : ''; countdown.hidden = !countdown.textContent; };
    tickCount(); countTimer = setInterval(tickCount, 30_000);
    const meta = h('ul', { class: 'ev-meta' },
      h('li', {}, dateTile, h('div', {}, h('strong', { text: when.date }), h('span', { class: 'ev-sub', text: `${when.time} · your time (${tzName()})` }), countdown)),
      online
        ? h('li', {}, h('span', { class: 'ev-meta-tile' }, icon('video')), h('div', {}, h('strong', { text: 'Online' }), onlineDetail))
        : h('li', {}, h('span', { class: 'ev-meta-tile' }, icon('pin')), h('div', {}, h('strong', { text: whereLine(e) }), venueMap(e) ?? (e.locked ? h('span', { class: 'ev-lock' }, icon('lock', 16), 'The exact venue is shared once you are going.') : h('span', { class: 'ev-sub', text: 'No venue address added.' })))));
    const hostNames = data.hosts.map((x) => x.name);
    const primaryHost = data.hosts.find((person) => person.role === 'host');
    const avatar = h('span', { class: 'ev-av ev-host-avatar', 'aria-hidden': 'true' });
    const fallback = h('span', { text: initials(primaryHost?.name ?? hostNames[0]) });
    avatar.append(fallback);
    // Profile uploads are resized to JPEG (at most 24 KB of bytes).
    const photo = typeof primaryHost?.avatar === 'string' ? primaryHost.avatar.replace(/\s/g, '') : '';
    if (photo && photo.length <= 32768 && /^[A-Za-z0-9+/]+={0,2}$/.test(photo)) {
      const img = h('img', { alt: '', width: 32, height: 32, decoding: 'async', hidden: true });
      img.addEventListener('load', () => { fallback.hidden = true; img.hidden = false; }, { once: true });
      img.addEventListener('error', () => { img.remove(); fallback.hidden = false; }, { once: true });
      avatar.append(img);
      img.src = 'data:image/jpeg;base64,' + photo;
    }
    const host = h('p', { class: 'ev-hostline' },
      avatar,
      h('span', {}, 'Hosted by ', h('strong', { text: hostNames.join(', ') || 'a LedgerLine member' })),
      followRow(data, request, slug, signal));
    const visibleGuests = data.guests?.slice(0, 4) ?? [];
    const othersGoing = Math.max(0, counts.going - visibleGuests.length);
    const guests = visibleGuests.length
      ? h('section', { class: 'ev-going', 'aria-label': 'Going' },
          h('div', {
            class: 'ev-stacked-people', role: 'group', 'aria-label': 'Visible attendees',
            tabindex: visibleGuests.length > 1 ? 0 : null, 'data-count': visibleGuests.length,
          },
            ...visibleGuests.map((name, index) => h('span', { class: 'ev-av ev-going-avatar', 'data-tone': index, role: 'img', title: name, 'aria-label': name, text: initials(name) }))),
          othersGoing ? h('span', { class: 'ev-going-label', text: `+${othersGoing} ${othersGoing === 1 ? 'other' : 'others'} going` })
            : h('span', { class: 'ev-going-label', text: 'Going' }))
      : null;

    const intro = h('section', { class: 'ev-detail-intro' },
      h('h1', { text: e.title, tabindex: -1, 'data-event-title': '' }), host,
      data.club ? h('p', { class: 'ev-note', text: 'Club: ' + data.club.name }) : null, seriesLine(data), guests, meta);
    const side = h('section', { class: 'ev-detail-register' }, h('div', { class: 'ev-card ev-surface', 'data-side': '' }));
    const about = e.about ? h('section', { class: 'ev-detail-block' }, h('h2', { text: 'About this event' }), h('p', { class: 'ev-about', text: e.about })) : null;
    const cover = h('div', { class: 'ev-cover ev-cover-square', style: coverStyle(e.cover), 'aria-hidden': 'true' },
      h('span', { class: 'ev-cover-mark' }, icon(online ? 'video' : 'cal', 48)));
    const edit = data.permissions?.edit ? eventIconLink(`/events/new?edit=${slug}`, 'sliders', 'Edit event') : null;
    const copy = data.permissions?.edit ? eventIconLink(`/events/new?copy=${slug}`, 'copy', 'Duplicate event') : null;
    const updates = eventUpdates({ slug, viewer, canContactHost: data.canContactHost, request, signal });
    const bookmark = (data.saved || (!ended && e.status === 'live'))
      ? saveButton(data, request, slug, { removeOnly: ended || e.status !== 'live' }) : null;
    const bar = h('div', { class: 'ev-detail-toolbar' }, eventIconLink('/events', 'back', 'All events'),
      h('div', { class: 'ev-actions' }, edit, copy, h('div', { class: 'ev-actions ev-guest-actions' }, bookmark, ...updates),
        shareEventButton(e), reportEventButton(slug, request, signal)));
    const ready = going && e.status === 'live' && !ended ? getReady(e) : null;
    const settings = ready ? h('section', { class: 'ev-detail-block ev-ready', 'aria-labelledby': 'event-settings-heading' },
      h('h2', { id: 'event-settings-heading', text: 'Settings' }),
      h('div', { class: 'ev-ready-item' },
        h('div', {}, h('strong', { text: 'Event reminders' }),
          h('span', { class: 'ev-note', text: 'Manage how LedgerLine sends event reminders.' })),
        h('div', { class: 'ev-ready-actions' }, eventIconLink('/notifications#settings', 'sliders', 'Event reminder settings')))) : null;
    const main = h('div', { class: 'ev-detail-flow' }, intro, meetingPanel?.el, side, ready, recapBlock(data), detailsBlock(data), feedbackBlock(data, request, slug, refresh), about, settings);
    root.replaceChildren(h('div', { class: 'ev-detail' }, bar, h('div', { class: 'ev-detail-layout' }, cover, main)));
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
    if (team) return box.append(h('h2', { text: 'You run this event' }), h('p', { class: 'ev-note', text: 'Guests, check-in and messages are in Manage.' }), aLink(`/e/${slug}/manage`, 'Open Manage', 'btn btn-primary', 'sliders'));
    if (ended) return box.append(h('h2', { text: 'This event has ended' }));
    if (viewer.status === 'pending') {
      const b = h('button', { type: 'button', class: 'btn btn-danger', onclick: () => act(b, { action: 'cancel' }, () => { say('Request withdrawn.'); return refresh(); }) }, icon('back', 16), 'Withdraw request');
      return box.append(h('h2', { text: 'Request sent' }), h('p', { class: 'ev-note', text: 'The host will look at it. We tell you as soon as they decide.' }), b, fail);
    }
    if (viewer.status === 'waitlisted') {
      const b = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => act(b, { action: 'cancel' }, () => { say('You left the waitlist.'); return refresh(); }) }, icon('back', 16), 'Leave waitlist');
      return box.append(h('h2', { text: 'You are on the waitlist' }), h('p', { class: 'ev-note', text: (viewer.position ? `You are number ${viewer.position} in line. ` : '') + 'If a place opens you get 12 hours to confirm it.' }), b, fail);
    }
    if (viewer.status === 'offered') {
      const yes = h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => { const err = await act(yes, { action: 'confirmOffer' }, async () => { if (!signal?.aborted) { playHaptic('eventAccepted'); void playUiSound('success'); } await refresh(); }); if (err?.status === 409) refresh().catch(() => {}); } }, icon('check', 16), 'Confirm my place');
      const no = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => act(no, { action: 'cancel' }, () => { say('Place released.'); return refresh(); }) }, icon('x', 16), 'No thanks');
      return box.append(h('h2', { text: 'A place opened for you' }), h('p', { class: 'ev-note', text: `Confirm by ${until(viewer.offerExpiresAt)} or it goes to the next person.` }), h('div', { class: 'ev-actions' }, yes, no), fail);
    }
    const reapplying = viewer.status === 'declined';
    const retryAt = Date.parse(viewer.reapplyAt);
    if (reapplying && retryAt > Date.now()) {
      const canReapply = retryAt < Date.parse(e.endsAt);
      const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(retryAt);
      const note = canReapply ? `You can reapply on ${date} (your local time).` : 'This event ends before you can reapply.';
      const refreshAt = Math.min(retryAt, Date.parse(e.endsAt));
      reapplyTimer = setTimeout(() => {
        if (!signal?.aborted && root.isConnected) { box.replaceChildren(); paintSide(box, { e, viewer, form, ended: Date.parse(e.endsAt) <= Date.now(), going, team }); }
      }, Math.max(0, refreshAt - Date.now()) + 50);
      return box.append(h('h2', { text: 'Request declined' }), h('p', { class: 'ev-note', text: note }));
    }
    const approval = e.requireApproval || reapplying;
    const full = e.full;
    const label = reapplying ? 'Request again' : approval ? 'Request to join' : full ? (e.waitlist ? 'Join waitlist' : 'Event is full') : 'Register';
    const ff = formFields(form);
    const submit = h('button', { type: 'submit', class: 'btn btn-primary', disabled: full && !e.waitlist && !approval }, icon(approval ? 'mail' : full ? 'clock' : 'check', 16), label);
    const f = h('form', { class: 'ev-form', novalidate: true, onsubmit: async (ev) => {
      ev.preventDefault(); ff.problems({});
      const err = await act(submit, { action: 'register', answers: ff.answers() }, async (r) => {
        const cue = {going:'eventJoined',pending:'eventRequested',waitlisted:'eventWaitlist'}[r.status];
        if (!r.already && !signal?.aborted && cue) { playHaptic(cue); void playUiSound('success'); }
        say(r.status === 'going' ? 'You are going.' : r.status === 'pending' ? 'Request sent.' : 'You are on the waitlist.');
        await refresh();
        if (r.status === 'going') burst(root.querySelector('[data-qr]') ?? root.firstChild);
      });
      if (err?.problems) ff.problems(err.problems);
    } }, ff.el, submit, fail);
    const countOnly = !e.capacity && !data.guests?.length && data.counts.going > 0
      ? h('div', { class: 'ev-going' }, h('span', { class: 'ev-av', 'aria-hidden': 'true' }, icon('users', 16)),
          h('span', { class: 'ev-going-label', text: `${data.counts.going} going` })) : null;
    const note = (e.capacity ? `${data.counts.going} of ${e.capacity} places taken. ` : '') +
      (approval ? 'The host reviews each request.' : full && e.waitlist ? 'It is full. You can join the waitlist.' : '');
    box.append(h('h2', { text: reapplying ? 'Request declined' : approval ? 'Ask to join' : 'Register' }));
    if (countOnly) box.append(countOnly);
    if (note) box.append(h('p', { class: 'ev-note', text: note }));
    box.append(f);
  }

  function getReady(e) {
    const feedback = h('p', { class: 'ev-note ev-ready-feedback', role: 'status', hidden: true });
    const report = (text, error = false) => {
      feedback.toggleAttribute('data-error', error);
      feedback.hidden = false; feedback.textContent = text;
    };
    const controls = (title, detail, ...actions) => h('li', { class: 'ev-ready-item' },
      h('div', {}, h('strong', { text: title }), h('span', { class: 'ev-note', text: detail })),
      h('div', { class: 'ev-ready-actions' }, ...actions));
    const ics = iconButton('download', 'Download calendar file', async () => {
      ics.disabled = true;
      try {
        const r = await request(`/api/events?slug=${encodeURIComponent(slug)}&ics=1`, 'GET');
        download(r.filename, r.text);
        report('Calendar file downloaded. Open it in your calendar to add the event.');
      } catch (error) { report(error.message, true); }
      finally { ics.disabled = false; }
    }, { 'data-no-icon': '' });
    const calendar = [ics];
    if (config?.googleCalendar && config.googleClientId) {
      let connected = data.calendar?.connected === true;
      let synced = data.calendar?.synced === true;
      const label = () => synced ? 'Update Google Calendar event' : 'Add to Google Calendar';
      const g = iconButton('cal', label(), async () => {
        g.disabled = true;
        try {
          if (!connected) {
            await loadEventGoogle();
            const code = await eventGoogleCode(config.googleClientId);
            await request('/api/events', 'POST', { action: 'googleConnect', code });
            connected = true;
          }
          const r = await request('/api/events', 'POST', { action: 'syncCalendar', slug });
          if (r.synced !== true) throw new Error('Google Calendar did not confirm the event. Try again or download the calendar file.');
          synced = true; g.setAttribute('aria-label', label()); g.title = label();
          report('Saved to Google Calendar.');
        } catch (error) {
          report(error.message, true);
          // When Google revokes a token the server deletes it. Refresh only
          // the connection hint, not the ticket or the guest's place on screen.
          try {
            const latest = await request(`/api/events?slug=${encodeURIComponent(slug)}`, 'GET');
            connected = latest.calendar?.connected === true;
          } catch {}
        } finally { g.disabled = false; }
      }, { 'data-no-icon': '' });
      calendar.push(g);
    }
    const venue = venueMapUrls(e);
    const travel = venue
      ? controls('Directions', venue.address, eventIconLink(venue.directions, 'forward', 'Open venue directions', { target: '_blank', rel: 'noopener noreferrer' }))
      : e.format === 'in_person' ? controls('Venue', 'The host hasn’t added the exact venue yet.') : null;
    return h('section', { class: 'ev-detail-block ev-ready', 'aria-labelledby': 'event-get-ready' },
      h('h2', { id: 'event-get-ready', text: 'Get ready' }),
      h('ul', { class: 'ev-ready-list' },
        travel,
        venue && config?.routing && Date.parse(e.startsAt) > Date.now() ? leaveRow({ event: e, request, signal }) : null,
        controls('Calendar', 'Download a calendar file' + (calendar.length > 1 ? ' or save straight to Google Calendar.' : '. Open it in Apple Calendar, Outlook or another calendar app.'), ...calendar),
        controls('Invite a friend', 'Share the event page, not your ticket or private details.', shareEventButton(e))),
      feedback);
  }

  function onlineSide(box, e, fail, act) {
    const leave = h('button', { type: 'button', class: 'ev-text-action', onclick: () => {
      if (confirm('Cancel your registration?')) act(leave, { action: 'cancel' }, () => { say('Registration cancelled.'); return refresh(); });
    } }, icon('x', 16), 'Cancel registration');
    const join = e.meetingUrl ? h('a', { class: 'btn btn-primary', href: e.meetingUrl, target: '_blank', rel: 'noopener noreferrer', 'data-no-icon': '' }, icon('video', 18), 'Join meeting') : null;
    box.append(h('h2', { text: 'You’re in' }));
    if (join) box.append(h('div', { class: 'ev-actions' }, join));
    else box.append(h('p', { class: 'ev-note', text: 'The host hasn’t added the meeting link yet. It will appear here when ready.' }));
    box.append(leave, fail);
  }

  async function ticketSide(box, e, fail, act) {
    const pass = buildBoardingPass({
      event: e, ticket: data.ticket, viewer: data.viewer,
      loadCover: (slot) => covers(slot, e, 'full'),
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
    const leave = h('button', { type: 'button', class: 'btn btn-secondary', 'data-after': '', onclick: () => { if (confirm('Cancel your registration? Your ticket stops working.')) act(leave, { action: 'cancel' }, () => { say('Registration cancelled.'); return refresh(); }); } }, icon('x', 16), 'Cancel registration');
    if (data.viewer.status !== 'checked_in') box.append(leave);
    box.append(fail);
  }

  render();
  return () => { stopTicket(); meetingPanel?.dispose(); };
}
