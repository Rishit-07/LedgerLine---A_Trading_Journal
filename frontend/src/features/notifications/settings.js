import { node } from '../../pages/workspace-ui.js';
import { disablePushOnThisDevice, enablePush, pushAvailability } from './push.js';
import { moveKnob } from './motion.js';
import './settings-controls.css';

const path = '/api/notification-settings';
const streakPath = '/api/streak/preferences';
const ROWS = [
  ['journal_reminder', 'Journal reminders', 'A nudge to log before the day ends.'],
  ['streak_risk', 'Streak at risk', 'One warning when a streak could end tonight.'],
  ['spaces', 'Spaces and mentors', 'Notes, posts, assignments and sessions.'],
  ['community', 'Community', 'Follows, battles and messages from friends.'],
  ['event_updates', 'Event approvals and changes', 'Approved, waitlist moves and time or place changes.'],
  ['event_reminders', 'Event reminders', 'A day and an hour before an event you are going to.'],
  ['event_messages', 'Messages from event hosts', 'Logistics only: time, place, what to bring.'],
  ['event_hosting', 'Requests for events you host', 'When someone asks to join.'],
  ['rewards', 'Rewards and badges', 'Unlocks and rewards waiting for you.'],
  ['account', 'Account and billing', 'Optional account updates.'],
];
const CHANNELS = [['in_app', 'In-app'], ['push', 'Push'], ['email', 'Email']];
const QUIET = [['off', 'Off'], ['22-07', '10 pm to 7 am'], ['23-06', '11 pm to 6 am']];
const DELIVERY = [['instant', 'Instant'], ['daily', 'Daily summary at 8 pm']];
const REMIND = [['20:00', '8 pm'], ['21:00', '9 pm'], ['', 'Off']];
const el = (tag, className, text) => node(tag, text ?? '', className);

export async function buildSettings(root, { request }) {
  let [data, prefs] = await Promise.all([request(path, 'GET'), request(streakPath, 'GET').catch(() => null)]);
  let busy = false;
  const painters = [];
  const status = el('p', 'notif-settings-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  const tell = (message, error = false) => {
    status.toggleAttribute('data-settings-error', error);
    status.textContent = message;
  };
  const sync = (instant = false) => painters.forEach(fn => fn(instant));
  // Keep one in-flight write: each response contains the entire settings snapshot.
  // Do not show an enabled switch or changed selection until the server saved it.
  async function save(control, action, message) {
    if (busy) return;
    const restoreFocus = control === root.ownerDocument.activeElement;
    const optionGroup = control.closest('.notif-settings-choice');
    if (optionGroup) optionGroup.append(status);
    else readiness.after(status);
    busy = true;
    tell('Saving…');
    sync();
    try {
      await action();
      tell(message);
    } catch (error) {
      const explain = error.status === 409 || error.status === 503 || error.name === 'PushError';
      tell((explain && error.message) || 'Couldn’t save. Your previous setting is unchanged.', true);
    } finally {
      busy = false;
      sync();
      if (restoreFocus && control.isConnected && !control.disabled &&
          root.ownerDocument.activeElement === root.ownerDocument.body) control.focus({ preventScroll: true });
    }
  }
  root.append(el('h2', '', 'Notification settings'), el('p', 'notif-sub', 'Choose where each kind reaches you.'));
  const availability = (channel) => {
    if (channel === 'email' && data.capabilities?.email === false) return 'Email delivery is unavailable on this site.';
    if (channel === 'push') return data.capabilities?.push === false
      ? 'Push delivery is unavailable on this site.' : pushAvailability();
    return '';
  };

  const matrix = el('div', 'notif-matrix');
  const columns = el('div', 'notif-matrix-row notif-matrix-head'); columns.setAttribute('aria-hidden', 'true');
  columns.append(el('div'));
  for (const [, label] of CHANNELS) columns.append(el('div', 'notif-col', label.toUpperCase()));
  matrix.append(columns);
  for (const [kind, title, text] of ROWS) {
    const row = el('div', 'notif-matrix-row'); row.setAttribute('role', 'group');
    const label = el('div', 'notif-label'), name = el('strong', '', title);
    name.id = 'notif-kind-' + kind; row.setAttribute('aria-labelledby', name.id);
    label.append(name, el('span', '', text));
    row.append(label); matrix.append(row);
    for (const [channel, label] of CHANNELS) {
      const cell = el('div', 'notif-cell'), button = el('button', 'notif-switch'); button.type = 'button';
      button.setAttribute('role', 'switch');
      button.setAttribute('aria-label', `${title}: ${label.toLowerCase()}`);
      if (channel !== 'in_app') button.setAttribute('aria-describedby', 'notif-delivery-readiness');
      const knob = el('span', 'notif-knob'); button.append(knob);
      painters.push((instant) => {
        const on = data.matrix[kind][channel];
        if (button.getAttribute('aria-checked') !== String(on)) {
          button.setAttribute('aria-checked', String(on)); moveKnob(knob, on, instant);
        }
        button.disabled = busy || (!on && Boolean(availability(channel)));
      });
      button.addEventListener('click', () => {
        const value = !data.matrix[kind][channel];
        void save(button, async () => {
          if (channel === 'push' && value) await enablePush(request);
          data = await request(path, 'PUT', { kind, channel, value });
          if (channel === 'push' && !value && !Object.values(data.matrix).some((row) => row.push)) {
            data = await disablePushOnThisDevice(request) ?? data;
          }
        }, `${title}: ${label.toLowerCase()} ${value ? 'on' : 'off'}.`);
      });
      const channelName = el('span', 'notif-channel-name', label); channelName.setAttribute('aria-hidden', 'true');
      cell.append(button, channelName); row.append(cell);
    }
  }
  const readiness = el('p', 'notif-push-note');
  readiness.id = 'notif-delivery-readiness';
  painters.push(() => {
    const push = availability('push');
    const pushNote = push || (data.pushDevices > 0
      ? `Push registered on ${data.pushDevices} device${data.pushDevices === 1 ? '' : 's'}. Delivery also needs browser permission on each device.`
      : 'Turn on a push option to register this browser. Your browser may ask for permission.');
    const notes = [pushNote, availability('email')].filter(Boolean).join(' ');
    if (readiness.textContent !== notes) readiness.textContent = notes;
  });
  root.append(matrix, readiness, status);

  const group = (id, title, note, options, current, onPick, available = () => true) => {
    const box = el('div', 'notif-group notif-settings-choice');
    const titleEl = el('h3'), label = el('label', '', title); label.htmlFor = id; titleEl.append(label);
    const description = el('p', 'notif-sub', note); description.id = id + '-help';
    const select = el('select'); select.id = id; select.setAttribute('aria-describedby', description.id);
    for (const [value, name] of options) {
      const option = el('option', '', name); option.value = value;
      option.disabled = !available(value); select.append(option);
    }
    painters.push(() => {
      const value = current();
      select.value = value;
      select.disabled = busy;
    });
    select.addEventListener('change', () => {
      const value = select.value;
      void save(select, () => onPick(value), title + ' saved.');
    });
    box.append(titleEl, description, select);
    root.append(box);
  };
  const tz = data.tz ? ' (' + data.tz + ')' : '';
  group('notif-quiet', 'Quiet hours', 'Optional push and email pause during quiet hours' + tz + '. In-app stays available.', QUIET, () => data.quiet, async (value) => {
    data = await request(path, 'PUT', { quiet: value });
  });
  group('notif-delivery', 'Delivery', 'Routine push and email can arrive together at 8 pm' + tz + '. Scheduled reminders, streak warnings, and always-on alerts keep their own timing.', DELIVERY, () => data.delivery, async (value) => {
    data = await request(path, 'PUT', { delivery: value });
  });
  if (prefs) {
    const options = prefs.reminderTime && !REMIND.some(([v]) => v === prefs.reminderTime)
      ? [...REMIND, [prefs.reminderTime, prefs.reminderTime + ' (from Streak settings)']]
      : REMIND;
    group('notif-reminder', 'Journal reminder', prefs.remindersAvailable === false
      ? 'Scheduled reminders are unavailable right now. You can still turn off a saved reminder.'
      : 'On trading days without a journal entry, review, or recorded rest day. Times use ' + (prefs.timezone || data.tz || 'your profile time zone') + '.', options,
    () => prefs.reminderTime ?? '', async (value) => {
      // Read current Streak settings first so changing this time does not reset newer timezone or exchange choices.
      const latest = await request(streakPath, 'GET');
      await request(streakPath, 'PUT', { timezone: latest.timezone, exchanges: latest.exchanges, reminderTime: value || null });
      prefs = await request(streakPath, 'GET').catch(() => ({ ...latest, reminderTime: value || null }));
    }, (value) => value === '' || prefs.remindersAvailable !== false);
  }

  const always = el('div', 'notif-group notif-always');
  always.append(el('h3', '', 'Always on'), el('p', 'notif-sub', 'These alerts can’t be turned off.'));
  const notes = ['A warning when Dashboard sees you near your daily loss limit.', 'Someone signs in to your account.', 'Receipts and changes to your plan.'];
  data.always.forEach((title, index) => {
    const row = el('div', 'notif-kind'), copy = el('div');
    copy.append(el('strong', '', title), el('p', '', notes[index] ?? ''));
    row.append(copy, el('span', 'notif-on', 'ON'));
    always.append(row);
  });
  root.append(always);
  sync(true);
}
