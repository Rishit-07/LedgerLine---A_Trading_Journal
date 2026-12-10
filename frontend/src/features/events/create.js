/* Create an event, or edit one you run. */
import { h, icon, say, tzName, COVERS, coverStyle } from './ui.js';
import { aLink, go } from './parts.js';
import { revealList, press, gsap, calm } from './motion.js';

const TYPES = [['short', 'Short answer'], ['long', 'Long answer'], ['choice', 'Choice'], ['link', 'Link'], ['checkbox', 'Checkbox']];
const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export async function loadCreate(request) {
  const edit = new URLSearchParams(location.search).get('edit');
  const [config, owned, current] = await Promise.all([
    request('/api/events?config=1', 'GET'),
    request('/api/events?scope=clubs', 'GET').catch(() => ({ clubs: [] })),
    edit ? request(`/api/events?slug=${encodeURIComponent(edit)}&manage=1`, 'GET') : null,
  ]);
  return { config, clubs: owned.clubs, edit, current };
}

const field = (label, control, hint) => h('label', { class: 'ev-f' }, h('span', { text: label }), h('span', { class: 'n-in' }, control), hint ? h('small', { class: 'ev-note', text: hint }) : null);
const toggle = (name, label, sub, on) => h('label', { class: 'ev-switch' }, h('span', {}, label, sub ? h('small', { text: sub }) : null), h('input', { type: 'checkbox', name, checked: on, style: 'width:22px;height:22px' }));

export function buildCreate(root, { data, request }) {
  const cur = data.current?.event;
  const editing = Boolean(cur);
  const start = cur ? new Date(cur.startsAt) : (() => { const d = new Date(Date.now() + 2 * 864e5); d.setMinutes(0, 0, 0); return d; })();
  const end = cur ? new Date(cur.endsAt) : new Date(+start + 2 * 36e5);
  let cover = cur?.cover ?? 'minimal';
  const cityKey = cur?.city ? data.config.cities.find((c) => c.name === cur.city && c.country === cur.country)?.key : '';

  const covers = h('div', { class: 'ev-covers', role: 'group', 'aria-label': 'Theme' });
  const preview = h('div', { class: 'ev-cover', style: coverStyle(cover) + ';min-height:120px' }, h('h1', { style: 'font-size:22px', text: cur?.title ?? 'Your event' }));
  for (const [key, [, , name]] of Object.entries(COVERS)) {
    covers.append(h('button', { type: 'button', class: 'ev-cv', style: coverStyle(key), 'aria-label': name, title: name, 'aria-pressed': String(key === cover), 'data-key': key, onclick: (ev) => {
      cover = key; for (const b of covers.children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
      preview.setAttribute('style', coverStyle(key) + ';min-height:120px'); press(ev.currentTarget);
    } }));
  }

  const title = h('input', { name: 'title', maxlength: 120, required: true, value: cur?.title ?? '', placeholder: 'Event name' });
  title.addEventListener('input', () => { preview.firstChild.textContent = title.value || 'Your event'; });
  const format = h('select', { name: 'format' }, h('option', { value: 'in_person', text: 'In person' }), h('option', { value: 'online', text: 'Online' }));
  format.value = cur?.format ?? 'in_person';
  const city = h('select', { name: 'cityKey' }, h('option', { value: '', text: 'Choose a city' }), ...data.config.cities.map((c) => h('option', { value: c.key, text: `${c.name}, ${c.country}` })));
  city.value = cityKey ?? '';
  const venue = h('input', { name: 'venue', maxlength: 300, value: cur?.venue ?? '', placeholder: 'Address, shared only with going guests' });
  const meeting = h('input', { name: 'meetingUrl', type: 'url', value: cur?.meetingUrl ?? '', placeholder: 'https://', maxlength: 500 });
  const inPerson = h('div', { class: 'ev-two' }, field('City', city, 'Only the city shows on the globe.'), field('Venue', venue, 'Private until someone is going.'));
  const online = h('div', {}, field('Meeting link', meeting, 'Shared only with going guests.'));
  const syncFormat = () => { inPerson.hidden = format.value !== 'in_person'; online.hidden = format.value !== 'online'; };
  format.addEventListener('change', syncFormat);

  const starts = h('input', { name: 'startsAt', type: 'datetime-local', required: true, value: local(start) });
  const ends = h('input', { name: 'endsAt', type: 'datetime-local', required: true, value: local(end) });
  const about = h('textarea', { name: 'about', maxlength: 4000, rows: 5, placeholder: 'What is it, who is it for, what to bring. Keep it to logistics and ideas; no signals or results.' });
  about.value = cur?.about ?? '';
  const capacity = h('input', { name: 'capacity', type: 'number', min: 1, max: 10000, value: cur?.capacity ?? '', placeholder: 'No limit' });
  const visibility = h('select', { name: 'visibility' }, h('option', { value: 'public', text: 'Public, shown in Discover' }), h('option', { value: 'unlisted', text: 'Unlisted, only people with the link' }), ...(data.clubs.length ? [h('option', { value: 'club', text: 'Club only' })] : []));
  visibility.value = cur?.visibility ?? 'public';
  const host = h('select', { name: 'hostClubId', disabled: editing }, h('option', { value: '', text: 'Me' }), ...data.clubs.map((c) => h('option', { value: c.id, text: 'Club: ' + c.name })));
  const toggles = h('div', {}, toggle('requireApproval', 'Approve each guest', 'People request to join and you decide.', cur?.requireApproval ?? false), toggle('waitlist', 'Waitlist when full', 'The oldest waiting guest gets the next free place.', cur?.waitlist ?? true), toggle('showGuests', 'Show who is going', 'Names only, never answers.', cur?.showGuests ?? false), data.config.googleCalendar && !editing ? toggle('hostCalendar', 'Add to my Google Calendar', null, false) : null);

  // The registration form
  let questions = (data.current?.form ?? []).map((q) => ({ type: q.type, label: q.label, options: q.options ?? [], required: q.required }));
  const qBox = h('div', { class: 'ev-form' });
  const addQ = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => { if (questions.length >= 12) return; questions.push({ type: 'short', label: '', options: [], required: false }); paintQ(); const last = qBox.lastChild; if (!calm()) gsap.from(last, { y: 12, opacity: 0, duration: 0.4, ease: 'power3.out', clearProps: 'transform,opacity' }); last.querySelector('input')?.focus(); } }, icon('plus'), 'Add a question');
  function paintQ() {
    qBox.replaceChildren(...questions.map((q, i) => {
      const type = h('select', { 'aria-label': 'Question type' }, ...TYPES.map(([v, t]) => h('option', { value: v, text: t })));
      type.value = q.type; type.addEventListener('change', () => { q.type = type.value; paintQ(); });
      const label = h('input', { value: q.label, maxlength: 200, placeholder: 'Question', 'aria-label': 'Question' }); label.addEventListener('input', () => { q.label = label.value; });
      const req = h('input', { type: 'checkbox', checked: q.required }); req.addEventListener('change', () => { q.required = req.checked; });
      const opts = h('textarea', { rows: 2, placeholder: 'One option per line', 'aria-label': 'Options' }); opts.value = q.options.join('\n'); opts.addEventListener('input', () => { q.options = opts.value.split('\n').map((s) => s.trim()).filter(Boolean); });
      const rm = h('button', { type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': 'Remove question', title: 'Remove question', onclick: () => { questions.splice(i, 1); paintQ(); } }, icon('x'));
      return h('div', { class: 'ev-fq' }, h('div', { class: 'ev-two' }, h('span', { class: 'n-in' }, label), h('span', { class: 'n-in' }, type)), q.type === 'choice' ? h('span', { class: 'n-in' }, opts) : null, h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:12px' }, h('label', { class: 'ev-check' }, req, 'Required'), rm));
    }));
    addQ.hidden = questions.length >= 12;
  }
  paintQ();

  const status = h('p', { class: 'ev-error', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, editing ? 'Save changes' : 'Create event');
  const form = h('form', { class: 'ev-form', novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault(); status.hidden = true;
    const fd = new FormData(form), on = (k) => fd.get(k) === 'on';
    const body = {
      action: editing ? 'update' : 'create', slug: cur?.slug, title: title.value.trim(), about: about.value, cover, format: format.value,
      cityKey: format.value === 'in_person' ? city.value : undefined, venue: venue.value, meetingUrl: format.value === 'online' ? meeting.value.trim() : '',
      startsAt: new Date(starts.value).toISOString(), endsAt: new Date(ends.value).toISOString(), tz: tzName(),
      capacity: capacity.value ? Number(capacity.value) : null, visibility: visibility.value,
      requireApproval: on('requireApproval'), waitlist: on('waitlist'), showGuests: on('showGuests'),
    };
    if (!editing) { body.hostClubId = host.value || undefined; body.hostCalendar = on('hostCalendar'); body.form = questions; }
    if (Number.isNaN(+new Date(starts.value)) || Number.isNaN(+new Date(ends.value))) { status.textContent = 'Check the start and end time.'; status.hidden = false; return; }
    submit.disabled = true;
    try {
      const r = await request('/api/events', 'POST', body);
      if (editing) await request('/api/events', 'POST', { action: 'form', slug: cur.slug, fields: questions });
      say(editing ? 'Saved.' : 'Event created.');
      go('/e/' + (r.slug ?? cur.slug));
    } catch (error) { status.textContent = error.message; status.hidden = false; submit.disabled = false; }
  } },
  field('Name', title),
  h('div', { class: 'ev-f' }, h('span', { text: 'Theme' }), covers),
  h('div', { class: 'ev-two' }, field('Starts', starts), field('Ends', ends)),
  h('p', { class: 'ev-note', text: `Times are in your time zone (${tzName()}). Guests see them in theirs.` }),
  h('div', { class: 'ev-two' }, field('Format', format), field('Hosted by', host, editing ? 'The host cannot change after creating.' : null)),
  inPerson, online, field('About', about),
  h('div', { class: 'ev-two' }, field('Capacity', capacity, 'Leave empty for no limit.'), field('Who can see it', visibility, 'Club only needs a club you own as host.')),
  toggles,
  h('h2', { text: 'Registration questions', style: 'font-size:18px;margin:8px 0 0' }),
  h('p', { class: 'ev-note', text: 'Asked before someone registers. Up to 12.' }), qBox, addQ,
  status, h('div', { class: 'ev-actions' }, submit, aLink(editing ? '/e/' + cur.slug : '/events', 'Cancel')));
  syncFormat();
  root.replaceChildren(h('div', { class: 'ev-top' }, h('div', {}, h('h1', { text: editing ? 'Edit event' : 'Create event' }), h('p', { text: 'Venue and meeting link stay private until someone is going.' }))), h('div', { class: 'ev-cols' }, form, h('aside', {}, preview)));
  revealList(form, ':scope > *', { stagger: 0.03, y: 12 });
}
