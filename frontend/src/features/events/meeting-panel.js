import { h, icon, say } from './ui.js';
import { eventGoogleCode, loadEventGoogle } from './event-google-client.js';

export const meetingDetails = (e) => ({ title: e.title, about: e.about ?? '', startsAt: e.startsAt, endsAt: e.endsAt, tz: e.tz });

export function manualMeetingLink(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  if (!/^https:\/\//i.test(trimmed) || /\s/.test(trimmed) || trimmed.length > 500) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? trimmed : null;
  } catch { return null; }
}

export function canEditMeeting(event, role, now = Date.now()) {
  return role === 'host' && event?.format === 'online' && event.status === 'live' && Date.parse(event.endsAt) > now;
}

export function buildMeetingPanel({ event, role, googleMeet, config, request, refresh, signal }) {
  if (!canEditMeeting(event, role)) return null;
  let dialog, disposed = false, manualBusy = false, connected = googleMeet?.connected === true;
  const feedback = h('p', { class: 'ev-note ev-meeting-feedback', id: 'ev-meeting-feedback', role: 'status', hidden: true });
  const hint = h('p', { class: 'ev-note', id: 'ev-meeting-link-help', text: 'The link is only shared with guests once they’re confirmed.' });
  const field = h('input', { id: 'ev-host-meeting-link', name: 'meetingUrl', type: 'url', inputmode: 'url', value: event.meetingUrl ?? '',
    placeholder: 'https://…', maxlength: 500, autocomplete: 'off', 'aria-describedby': hint.id });
  const original = event.meetingUrl ?? '';
  const manual = h('button', { type: 'submit', class: 'btn btn-secondary', text: 'Save link', disabled: true });
  const generate = googleMeet?.available && config?.googleClientId ? h('button', { type: 'button', class: 'btn btn-primary', 'data-no-icon': '',
    onclick: () => reviewMeet() }, icon('video', 18), 'Create Google Meet') : null;
  function report(message, error = false) {
    feedback.textContent = message;
    feedback.classList.toggle('ev-error', error);
    feedback.hidden = false;
  }
  function update() {
    const draft = field.value.trim();
    manual.disabled = manualBusy || draft === original;
    manual.textContent = original && !draft ? 'Remove link' : 'Save link';
    if (generate) generate.disabled = manualBusy || Boolean(draft);
  }
  field.addEventListener('input', () => { field.removeAttribute('aria-invalid'); field.setAttribute('aria-describedby', hint.id); feedback.hidden = true; update(); });
  const form = h('form', { class: 'ev-meeting-manual', novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    if (manual.disabled) return;
    const link = manualMeetingLink(field.value);
    if (link === null) {
      report('Enter a valid link starting with https://, without a username or password.', true);
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', hint.id + ' ' + feedback.id);
      field.focus();
      return;
    }
    if (!link && original && !window.confirm('Remove this meeting link from the event? Confirmed guests will no longer see it.')) return;
    manualBusy = true; update();
    try {
      await request('/api/events', 'POST', { action: 'setMeetingLink', slug: event.slug, meetingUrl: link, expectedLink: original });
      if (!disposed && !signal?.aborted) { say(link ? 'Meeting link saved.' : 'Meeting link removed.'); await refresh(); }
    } catch (error) { if (!disposed) report(error.message, true); }
    finally { manualBusy = false; update(); }
  } }, h('div', { class: 'ev-f' }, h('label', { for: field.id, text: 'Meeting link' }), h('span', { class: 'n-in' }, field)), manual);

  function reviewMeet() {
    if (dialog?.open || disposed || signal?.aborted) return;
    const expected = meetingDetails(event);
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: expected.tz });
    const time = `${date.format(new Date(expected.startsAt))} – ${date.format(new Date(expected.endsAt))} (${expected.tz})`;
    const busyNote = h('p', { class: 'ev-note', role: 'status' });
    const alert = h('p', { class: 'ev-error', role: 'alert', hidden: true });
    const cancel = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Cancel', onclick: () => dialog?.close() });
    let busy = false, googlePrepared = connected, poll = false;
    const accept = h('button', { type: 'button', class: 'btn btn-primary', text: 'Create Meet', disabled: !googlePrepared, onclick: async () => {
      if (busy || signal?.aborted) return;
      busy = true; accept.disabled = cancel.disabled = true; alert.hidden = true;
      busyNote.textContent = poll ? 'Checking for the meeting link…' : 'Creating the meeting…';
      try {
        if (!connected) {
          // Called from the confirm click, with Google’s library already loaded.
          const code = await eventGoogleCode(config.googleClientId);
          if (disposed || signal?.aborted) return;
          await request('/api/events', 'POST', { action: 'googleConnect', code });
          connected = true;
        }
        if (disposed || signal?.aborted) return;
        const result = await request('/api/events', 'POST', { action: 'createGoogleMeet', slug: event.slug, confirm: true, expected });
        if (disposed || signal?.aborted) return;
        if (result.status === 'pending') {
          poll = true; cancel.textContent = 'Close'; accept.textContent = 'Check for link';
          busyNote.textContent = 'Google is still creating the link. Check again in a moment.';
          return;
        }
        if (result.status === 'needs_connection') {
          connected = false; googlePrepared = false;
          await loadEventGoogle(); googlePrepared = true;
          accept.textContent = 'Connect and create Meet';
          busyNote.textContent = 'Reconnect your Google Calendar to finish.';
          return;
        }
        if (result.status !== 'ready' || !result.meetingUrl) throw Error('Google didn’t return a meeting link. Try again or paste a link.');
        dialog?.close();
        say('Google Meet created and added to the event.');
        await refresh();
      } catch (error) {
        if (disposed || signal?.aborted) return;
        busyNote.textContent = '';
        if ([401, 403, 409].includes(error?.status) && /connect/i.test(error.message)) {
          connected = false; googlePrepared = false;
          try { await loadEventGoogle(); googlePrepared = true; accept.textContent = 'Connect and create Meet'; } catch { alert.textContent = 'Google sign-in could not load. Close this and paste a link instead.'; alert.hidden = false; return; }
        }
        alert.textContent = error.message; alert.hidden = false;
      } finally {
        busy = false; accept.disabled = !googlePrepared; cancel.disabled = false;
      }
    } });
    dialog = h('dialog', { class: 'dash-dialog ev ev-meeting-dialog', role: 'alertdialog', 'aria-labelledby': 'ev-meet-confirm',
      'aria-describedby': 'ev-meet-explanation' },
      h('h2', { id: 'ev-meet-confirm', text: 'Create a Google Meet?' }),
      h('p', { id: 'ev-meet-explanation', text: 'Google Calendar will use these event details to create the meeting. LedgerLine adds the Meet link for confirmed guests. Google Calendar won’t send guest invitations.' }),
      h('dl', { class: 'ev-meeting-preview' }, h('dt', { text: 'Title' }), h('dd', { text: expected.title }),
        h('dt', { text: 'Schedule' }), h('dd', { text: time }), h('dt', { text: 'About this event' }),
        h('dd', { class: 'ev-meeting-about', text: expected.about || 'No description added.' })),
      busyNote, alert, h('div', { class: 'ev-actions' }, cancel, accept));
    const opened = dialog;
    opened.addEventListener('cancel', (ev) => { if (busy) ev.preventDefault(); });
    opened.addEventListener('close', () => {
      opened.remove();
      if (dialog === opened) dialog = null;
      if (!disposed && !signal?.aborted && generate?.isConnected) generate.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(opened); opened.showModal(); cancel.focus();
    if (!connected) {
      accept.textContent = 'Connect and create Meet';
      busyNote.textContent = 'You’ll be asked to connect Google Calendar before the meeting is created.';
      void loadEventGoogle().then(() => {
        if (opened.open && !disposed) { googlePrepared = true; accept.disabled = false; }
      }).catch((error) => {
        if (opened.open && !disposed) { busyNote.textContent = ''; alert.textContent = error.message; alert.hidden = false; }
      });
    }
  }

  function dispose() { disposed = true; dialog?.close(); dialog?.remove(); }
  return { el: h('section', { class: 'ev-surface ev-card ev-meeting-panel', 'aria-label': 'Online meeting' },
    h('h2', { text: 'Online meeting' }), form, hint, feedback,
    generate ? h('div', { class: 'ev-meeting-alternative' }, h('span', { class: 'ev-note', text: 'Or create a new link' }), generate) : null), dispose };
}
