import {playHaptic} from '../../haptics.js';
import { createUploadStamp, uploadFileProblem } from '../../components/upload-stamp.js';
import { playUiSound } from '../../ui-sounds.js';
/* Create an event, or edit one you run. */
import { h, icon, iconButton, say, tzName, COVERS, coverStyle } from './ui.js';
import { eventIconLink, go } from './parts.js';
import { COVER_ACCEPT, coverFileProblem, createCoverLoader, encodeCover } from './cover-image.js';
import { eventFormProblems } from './create-validation.js';
import { revealList, press, gsap, calm } from './motion.js';
import '../../styles/mobile-form-actions.css';

import { choiceInputs } from './choice-inputs.js';
import { choiceValues } from './choice-values.js';

const TYPES = [['short', 'Short answer'], ['long', 'Long answer'], ['choice', 'Choice'], ['link', 'Link'], ['checkbox', 'Checkbox']];
const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export async function loadCreate(request) {
  const query = new URLSearchParams(location.search);
  const edit = query.get('edit'), copy = edit ? null : query.get('copy');
  const [config, owned, current] = await Promise.all([
    request('/api/events?config=1', 'GET'),
    request('/api/events?scope=clubs', 'GET').catch(() => ({ clubs: [] })),
    (edit || copy) ? request(`/api/events?slug=${encodeURIComponent(edit || copy)}&manage=1`, 'GET') : null,
  ]);
  return { config, clubs: owned.clubs, edit, copy, current };
}

const toggle = (name, label, sub, on) => h('label', { class: 'ev-switch' },
  h('input', { type: 'checkbox', name, checked: on, 'aria-labelledby': 'ev-opt-name-' + name, 'aria-describedby': sub ? 'ev-opt-help-' + name : null }),
  h('span', { class: 'ev-switch-copy' }, h('span', { id: 'ev-opt-name-' + name, text: label }), sub ? h('small', { id: 'ev-opt-help-' + name, text: sub }) : null));

export function buildCreate(root, { data, request, signal }) {
  const cur = data.current?.event;
  const copying = Boolean(cur) && Boolean(data.copy);
  const editing = Boolean(cur) && !copying;
  const hostControlsMeeting = !editing || data.current?.role === 'host';
  // A copy starts one week after the original, or the next week that is still ahead.
  let start = cur ? new Date(cur.startsAt) : (() => { const d = new Date(Date.now() + 2 * 864e5); d.setMinutes(0, 0, 0); return d; })();
  const length = cur ? +new Date(cur.endsAt) - +new Date(cur.startsAt) : 2 * 36e5;
  if (copying) { start = new Date(+start + 7 * 864e5); while (start < Date.now()) start = new Date(+start + 7 * 864e5); }
  const end = new Date(+start + length);
  let cover = cur?.cover ?? 'minimal';
  const cityKey = cur?.city ? data.config.cities.find((c) => c.name === cur.city && c.country === cur.country)?.key : '';

  const covers = h('div', { class: 'ev-covers', role: 'group', 'aria-label': 'Theme' });
  const preview = h('div', { class: 'ev-cover ev-cover-square', style: coverStyle(cover) }, h('span', { class: 'ev-cover-mark', 'aria-hidden': 'true' }, icon('cal', 48)), h('p', { class: 'ev-cover-title', text: cur?.title ?? 'Your event' }));
  for (const [key, [, , name]] of Object.entries(COVERS)) {
    covers.append(h('button', { type: 'button', class: 'ev-cv', style: coverStyle(key), 'aria-label': name, title: name, 'aria-pressed': String(key === cover), 'data-key': key, onclick: (ev) => {
      cover = key; for (const b of covers.children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
      preview.setAttribute('style', coverStyle(key)); press(ev.currentTarget);
    } }));
  }

  const validation = new Map();
  function setupError(key, control, surface, parent) {
    const note = h('small', { class: 'ev-error ev-field-error', id: 'ev-error-' + key, hidden: true });
    parent.append(note);
    const descriptions = control.getAttribute('aria-describedby');
    const show = (message) => {
      parent.classList.toggle('bad', Boolean(message));
      surface.classList.toggle('ev-invalid', Boolean(message));
      if (message) {
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute('aria-describedby', [descriptions, note.id].filter(Boolean).join(' '));
      } else {
        control.removeAttribute('aria-invalid');
        if (descriptions) control.setAttribute('aria-describedby', descriptions);
        else control.removeAttribute('aria-describedby');
      }
      note.textContent = message || ''; note.hidden = !message;
    };
    validation.set(key, { show, surface, control });
    control.addEventListener('input', () => show());
    control.addEventListener('change', () => show());
    return show;
  }
  function field(label, control, hint, key = control.name) {
    const id = 'ev-create-' + key;
    control.id = id;
    const wrap = h('span', { class: 'n-in ev-input-shell' }, control);
    const desc = hint ? h('small', { id: id + '-help', class: 'ev-note', text: hint }) : null;
    if (desc) control.setAttribute('aria-describedby', desc.id);
    const row = h('div', { class: 'ev-f' }, h('label', { for: id, text: label }), wrap, desc);
    setupError(key, control, wrap, row);
    return row;
  }
  function highlight(problems, form) {
    const invalid = [];
    for (const [key, v] of validation) {
      v.show(problems[key]);
      if (problems[key] && form.contains(v.control) && !v.control.closest('[hidden]')) invalid.push(v);
    }
    invalid.sort((a, b) => a.control.compareDocumentPosition(b.control) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    for (const { surface } of invalid) {
      if (!calm() && surface.animate) surface.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 280 });
    }
    const first = invalid[0]?.control;
    if (first?.closest('details')) first.closest('details').open = true;
    if (first) {
      first.focus({ preventScroll: true });
      first.scrollIntoView({ block: 'center', behavior: calm() ? 'instant' : 'smooth' });
    }
    return Boolean(first);
  }

  let coverDraft, localUrl = '', coverProblem = '', revision = 0;
  const fileInput = h('input', { type: 'file', accept: COVER_ACCEPT, hidden: true });
  const stamp = createUploadStamp({ compact: true });
  const coverRules = 'Use JPEG, PNG or WebP up to 2 MB.';
  const pickImage = iconButton('image', 'Add cover image', () => fileInput.click(), { 'aria-describedby': 'ev-cover-help' });
  const removeImage = iconButton('x', 'Remove cover image', () => {
    if (!coverProblem) coverDraft = null;
    coverProblem = ''; fileInput.value = ''; stamp.clear(); setCoverError(); showPreview(); pickImage.focus();
  }, { hidden: true });
  const coverName = h('span', { class: 'ev-cover-name', text: 'Cover image', 'aria-live': 'polite' });
  const coverControls = h('div', { class: 'ev-image-controls' }, pickImage, coverName, removeImage, fileInput);
  preview.append(coverControls);
  const coverField = h('div', { class: 'ev-f ev-editor-art' }, preview,
    h('small', { class: 'ev-note', id: 'ev-cover-help', text: 'Optional. JPG, PNG or WebP, up to 2 MB.' }), stamp.root);
  const setCoverError = setupError('coverImage', pickImage, coverControls, coverField);
  const loadCover = createCoverLoader(request, signal);
  function showPreview() {
    revision++;
    if (localUrl) URL.revokeObjectURL(localUrl);
    preview.querySelector('img')?.remove();
    localUrl = coverDraft ? URL.createObjectURL(coverDraft) : '';
    const hasCover = Boolean(coverDraft || (coverDraft === undefined && editing && cur?.coverImageVersion));
    coverName.textContent = coverDraft?.name || (hasCover ? 'Current cover image' : 'Add a cover image');
    removeImage.hidden = !hasCover;
    removeImage.title = 'Remove cover image'; removeImage.setAttribute('aria-label', removeImage.title);
    const label = hasCover ? 'Replace cover image' : 'Add cover image';
    pickImage.setAttribute('aria-label', label); pickImage.title = label;
    if (localUrl) {
      const file = coverDraft;
      const img = h('img', { class: 'ev-cover-photo', src: localUrl, alt: '', 'aria-hidden': 'true' });
      img.addEventListener('load', () => {
        if (img.parentNode === preview && coverDraft === file && !coverProblem && !pickImage.disabled) {
          stamp.show({ phase: 'accepted', file, title: 'Cover image accepted', detail: 'Ready to save with this event.' });
        }
      }, { once: true });
      img.addEventListener('error', () => {
        if (img.parentNode !== preview) return;
        coverProblem = 'Could not read that image. Choose another file.';
        coverDraft = undefined; showPreview();
        removeImage.hidden = false; removeImage.title = 'Dismiss invalid image'; removeImage.setAttribute('aria-label', removeImage.title);
        setCoverError(coverProblem);
        stamp.show({ phase: 'rejected', file, title: 'Cover image rejected', detail: coverProblem, rules: coverRules });
      }, { once: true });
      preview.prepend(img);
    } else if (hasCover) {
      const rev = revision;
      loadCover(preview, cur, 'full', () => revision === rev);
    }
  }
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0]; if (!file) return;
    const problem = coverFileProblem(file);
    stamp.clear();
    if (!problem) { coverDraft = file; showPreview(); }
    coverProblem = problem;
    if (problem) {
      const detail = uploadFileProblem(file, { accept: COVER_ACCEPT, maxBytes: 2 * 1024 * 1024 }) || problem;
      stamp.show({ phase: 'rejected', file, title: 'Cover image rejected', detail, rules: coverRules });
      removeImage.hidden = false; removeImage.title = 'Dismiss invalid image'; removeImage.setAttribute('aria-label', removeImage.title);
    }
    setCoverError(problem); fileInput.value = '';
  });
  signal?.addEventListener('abort', () => { if (localUrl) URL.revokeObjectURL(localUrl); }, { once: true });

  const title = h('input', { name: 'title', maxlength: 120, required: true, value: cur?.title ?? '', placeholder: 'Event name' });
  title.addEventListener('input', () => { preview.querySelector('.ev-cover-title').textContent = title.value || 'Your event'; });
  const format = h('select', { name: 'format' }, h('option', { value: 'in_person', text: 'In person' }), h('option', { value: 'online', text: 'Online' }));
  format.value = cur?.format ?? 'in_person';
  const formatLocked = !hostControlsMeeting && format.value === 'online' && Boolean(cur.meetingUrl);
  format.disabled = formatLocked;
  const city = h('select', { name: 'cityKey' }, h('option', { value: '', text: 'Choose a city' }), ...data.config.cities.map((c) => h('option', { value: c.key, text: `${c.name}, ${c.country}` })));
  city.value = cityKey ?? '';
  let venuePin = cur?.venuePin ?? null;
  const venue = h('input', { name: 'venue', maxlength: 300, value: cur?.venue ?? '', placeholder: 'Venue or street address' });
  const meeting = h('input', { name: 'meetingUrl', type: 'url', value: cur?.meetingUrl ?? '', placeholder: 'https://', maxlength: 500 });
  meeting.readOnly = !hostControlsMeeting;
  const publicVenueRow = toggle('venuePublic', 'Show venue in Discover', 'Anyone who can see the public event can see its exact pin and address. Leave off for a private venue.', cur?.venuePublic ?? false);
  const publicVenue = publicVenueRow.querySelector('input');
  const pinNote = h('p', { class: 'ev-note', 'aria-live': 'polite', id: 'ev-pin-note' });
  const editPin = iconButton('pin', 'Pick location on map', async () => {
    editPin.disabled = true;
    try {
      const { openVenuePicker } = await import('./venue-picker.js');
      if (signal?.aborted) return;
      openVenuePicker({
        city: data.config.cities.find((c) => c.key === city.value), currentPin: venuePin, currentAddress: venue.value,
        searchEnabled: data.config.venueSearch, request, signal, onClose: () => editPin.focus(),
        onSelect: ({ pin, address }) => {
          venuePin = pin;
          if (address) venue.value = address;
          syncPin();
          validation.get('venue')?.show(); validation.get('venuePin')?.show();
        },
      });
    } catch {
      validation.get('venuePin')?.show('The map couldn’t load. Try again or enter an address.');
    } finally { editPin.disabled = false; }
  }, { 'aria-describedby': pinNote.id, 'data-no-icon': '' });
  const removePin = iconButton('x', 'Remove map pin', () => { venuePin = null; syncPin(); editPin.focus(); }, { 'data-no-icon': '' });
  const pinRow = h('div', { class: 'ev-picker-entry' }, editPin, pinNote, removePin);
  const pinField = h('div', { class: 'ev-f' }, pinRow);
  setupError('venuePin', editPin, pinRow, pinField);
  function syncPin() {
    pinNote.textContent = venuePin ? 'Exact map pin selected. Tap to adjust it.' : 'Drop a pin for the exact venue.';
    const label = venuePin ? 'Adjust location on map' : 'Pick location on map';
    editPin.setAttribute('aria-label', label); editPin.title = label;
    removePin.hidden = !venuePin;
  }
  syncPin();
  let priorCity = city.value;
  city.addEventListener('change', () => {
    if (venuePin && priorCity && priorCity !== city.value) {
      venuePin = null; syncPin();
      pinNote.textContent = 'City changed. Drop a new pin and check the address.';
    }
    priorCity = city.value;
  });
  const inPerson = h('div', { class: 'ev-form' }, field('City', city, 'The globe shows the city, not the exact pin.'), pinField,
    field('Venue address', venue, 'Optional if you have a pin. Add entrance details if needed.'), publicVenueRow);
  const online = h('div', {}, field('Meeting link', meeting, !hostControlsMeeting ? 'Only the host can change this link. Confirmed guests can see it.' : 'Guests see this only after they’re confirmed. You can also create a Google Meet after saving, if Google Calendar is set up. Share the event page for RSVPs.'));
  const syncFormat = () => {
    inPerson.hidden = format.value !== 'in_person'; online.hidden = format.value !== 'online';
    publicVenueRow.hidden = visibility.value !== 'public'; publicVenue.disabled = inPerson.hidden || publicVenueRow.hidden;
    for (const key of inPerson.hidden ? ['cityKey', 'venue', 'venuePin'] : ['meetingUrl']) validation.get(key)?.show();
    if (publicVenue.disabled) publicVenue.checked = false;
  };
  format.addEventListener('change', syncFormat);
  publicVenue.addEventListener('change', () => validation.get('venue')?.show());

  const starts = h('input', { name: 'startsAt', type: 'datetime-local', required: true, value: local(start) });
  const ends = h('input', { name: 'endsAt', type: 'datetime-local', required: true, value: local(end) });
  const about = h('textarea', { name: 'about', maxlength: 4000, rows: 5, placeholder: 'What is it, who is it for, what to bring. Keep it to logistics and ideas; no signals or results.' });
  about.value = cur?.about ?? '';
  const det = data.current?.details;
  const agenda = h('textarea', { name: 'agenda', maxlength: 2000, rows: 4, placeholder: '18:00 Doors open\n18:30 Weekly review round\n19:15 Open discussion' });
  agenda.value = det?.agenda ?? '';
  const resources = h('textarea', { name: 'resources', rows: 3, placeholder: 'Worksheet | https://example.com/sheet' });
  resources.value = (det?.resources ?? []).map((r) => `${r.label} | ${r.url}`).join('\n');
  const readResources = () => resources.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.lastIndexOf('|'); return { label: (i < 0 ? '' : l.slice(0, i)).trim(), url: (i < 0 ? l : l.slice(i + 1)).trim() }; });
  const capacity = h('input', { name: 'capacity', type: 'number', min: 1, max: 10000, value: cur?.capacity ?? '', placeholder: 'No limit' });
  const visibility = h('select', { name: 'visibility' }, h('option', { value: 'public', text: 'Public, shown in Discover' }), h('option', { value: 'unlisted', text: 'Unlisted, only people with the link' }), ...(data.clubs.length || data.current?.club ? [h('option', { value: 'club', text: 'Club only' })] : []));
  visibility.value = cur?.visibility ?? 'public';
  visibility.addEventListener('change', syncFormat);
  const host = h('select', { name: 'hostClubId', disabled: editing }, h('option', { value: '', text: 'Me' }), ...data.clubs.map((c) => h('option', { value: c.id, text: 'Club: ' + c.name })));
  if (copying && data.current?.club && data.clubs.some((c) => c.id === data.current.club.id)) host.value = data.current.club.id;
  if (editing && data.current?.club) {
    const { id, name } = data.current.club;
    if (![...host.options].some((o) => o.value === id)) host.append(h('option', { value: id, text: 'Club: ' + name }));
    host.value = id;
  }
  host.addEventListener('change', () => validation.get('visibility')?.show());
  const toggles = h('div', {}, toggle('requireApproval', 'Approve each guest', 'People request to join and you decide.', cur?.requireApproval ?? false), toggle('waitlist', 'Waitlist when full', 'The oldest waiting guest gets the next free place.', cur?.waitlist ?? true), toggle('showGuests', 'Show who is going', 'Names only, never answers.', cur?.showGuests ?? false), data.config.googleCalendar && !editing ? toggle('hostCalendar', 'Add to my Google Calendar', null, false) : null);

  // Repeat: separate events are created, one per date. Editing one later never changes the others.
  const repeatEvery = h('select', { name: 'repeatEvery', 'aria-label': 'Repeat' }, h('option', { value: '', text: 'Does not repeat' }), h('option', { value: 'week', text: 'Every week' }), h('option', { value: 'month', text: 'Every month' }));
  const repeatCount = h('input', { name: 'repeatCount', type: 'number', min: 2, max: 12, value: 4, 'aria-label': 'Number of events' });
  const repeatRow = h('div', { class: 'ev-f' }, h('label', { text: 'Repeat' }), h('div', { class: 'ev-two' }, h('span', { class: 'n-in' }, repeatEvery), h('span', { class: 'n-in', hidden: true }, repeatCount)),
    h('small', { class: 'ev-note', id: 'ev-repeat-note', text: 'Each date becomes its own event with the same details, so you can edit or cancel one without touching the rest.' }));
  repeatEvery.addEventListener('change', () => { repeatCount.parentElement.hidden = !repeatEvery.value; });
  setupError('repeat', repeatCount, repeatCount.parentElement, repeatRow);

  // The registration form
  let questions = (data.current?.form ?? []).map((q) => ({ type: q.type, label: q.label, options: q.options ?? [], required: q.required }));
  const qBox = h('div', { class: 'ev-form' });
  const addQ = h('button', { type: 'button', class: 'btn btn-secondary ev-ib', title: 'Add a question', 'aria-label': 'Add a question', 'data-no-icon': '', onclick: () => { if (questions.length >= 12) return; questions.push({ type: 'short', label: '', options: [], required: false }); paintQ(); const last = qBox.lastChild; if (!calm()) gsap.from(last, { y: 12, opacity: 0, duration: 0.4, ease: 'power3.out', clearProps: 'transform,opacity' }); last.querySelector('input')?.focus(); } }, icon('plus'));
  function paintQ() {
    for (const key of validation.keys()) if (key.startsWith('q')) validation.delete(key);
    qBox.replaceChildren(...questions.map((q, i) => {
      const type = h('select', { 'aria-label': 'Question type' }, ...TYPES.map(([v, t]) => h('option', { value: v, text: t })));
      type.value = q.type; type.addEventListener('change', () => { q.type = type.value; paintQ(); qBox.children[i].querySelector(q.type === 'choice' ? '.ev-choice-row input' : 'select')?.focus(); });
      const label = h('input', { value: q.label, maxlength: 200, placeholder: 'Question', 'aria-label': 'Question' }); label.addEventListener('input', () => { q.label = label.value; });
      const req = h('input', { type: 'checkbox', checked: q.required }); req.addEventListener('change', () => { q.required = req.checked; });
      const options = q.type === 'choice' ? choiceInputs(q) : null;
      if (options) validation.set(`q${i}-options`, options);
      const rm = h('button', { type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': 'Remove question', title: 'Remove question', onclick: () => { questions.splice(i, 1); paintQ(); } }, icon('x'));
      return h('div', { class: 'ev-fq' }, h('div', { class: 'ev-two' }, field('Question ' + (i + 1), label, null, `q${i}-label`), h('span', { class: 'n-in' }, type)), options?.el, h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:12px' }, h('label', { class: 'ev-check' }, req, 'Required'), rm));
    }));
    addQ.hidden = questions.length >= 12;
  }
  paintQ();

  const status = h('p', { class: 'ev-error', role: 'alert', tabindex: -1, hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary ev-publish' }, editing ? 'Save changes' : 'Create event');
  const form = h('form', { class: 'ev-form', novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    if (submit.disabled) return;
    status.hidden = true;
    const fd = new FormData(form), on = (k) => fd.get(k) === 'on';
    const dates = { starts: new Date(starts.value), ends: new Date(ends.value) };
    const shareVenue = !publicVenue.disabled && publicVenue.checked;
    const problems = eventFormProblems({
      title: title.value, ...dates, format: format.value, city: city.value, venue: venue.value, venuePin: format.value === 'in_person' ? venuePin : null, venuePublic: shareVenue,
      meeting: hostControlsMeeting ? meeting.value.trim() : '', capacity: capacity.value, capacityBad: capacity.validity.badInput,
      visibility: visibility.value, hostClub: editing ? data.current?.club?.id : host.value, questions, coverProblem,
    });
    if (highlight(problems, form)) return;
    const body = {
      action: editing ? 'update' : 'create', slug: cur?.slug, title: title.value.trim(), about: about.value, cover, format: format.value,
      cityKey: format.value === 'in_person' ? city.value : undefined, venue: venue.value, venuePin: format.value === 'in_person' ? venuePin : null, venuePublic: shareVenue,
      ...(hostControlsMeeting ? { meetingUrl: format.value === 'online' ? meeting.value.trim() : '' } : {}),
      startsAt: dates.starts.toISOString(), endsAt: dates.ends.toISOString(), tz: tzName(),
      capacity: capacity.value ? Number(capacity.value) : null, visibility: visibility.value, form: questions.map((q) => ({ ...q, options: q.type === 'choice' ? choiceValues(q.options) : [] })),
      agenda: agenda.value, resources: readResources(),
      requireApproval: on('requireApproval'), waitlist: on('waitlist'), showGuests: on('showGuests'),
    };
    if (!editing && repeatEvery.value) {
      const count = Number(repeatCount.value);
      if (!Number.isInteger(count) || count < 2 || count > 12) { validation.get('repeat')?.show('Enter a number from 2 to 12.'); repeatCount.focus(); return; }
      body.repeat = { every: repeatEvery.value, count };
    }
    if (!editing) { body.hostClubId = host.value || undefined; body.hostCalendar = on('hostCalendar'); }
    submit.disabled = true; pickImage.disabled = true; removeImage.disabled = true;
    const isUpload = Boolean(coverDraft);
    const submitText = editing ? 'Save changes' : 'Create event';
    submit.textContent = isUpload ? 'Checking cover…' : editing ? 'Saving…' : 'Creating…';
    try {
      if (coverDraft !== undefined) body.coverImage = isUpload ? await encodeCover(coverDraft) : null;
      if (signal?.aborted) return;
      if (isUpload) stamp.show({ phase: 'uploading', file: coverDraft, title: 'Saving cover image…' });
      const r = await request('/api/events' + (isUpload ? '?coverUpload=1' : ''), 'POST', body);
      if (signal?.aborted) return;
      if (isUpload) stamp.show({ phase: 'uploaded', file: coverDraft, title: 'Cover image saved' });
      playHaptic(editing ? 'eventEdited' : 'eventCreated');
      void playUiSound('success');
      say(editing ? 'Saved.' : r.count > 1 ? `${r.count} events created.` : 'Event created.');
      go(r.count > 1 ? '/events/mine' : '/e/' + (r.slug ?? cur.slug));
    } catch (error) {
      if (signal?.aborted) return;
      pickImage.disabled = false; removeImage.disabled = false;
      if (isUpload) {
        const imageProblem = error.problems?.coverImage;
        if (imageProblem) stamp.show({ phase: 'rejected', file: coverDraft, title: 'Cover image rejected', detail: imageProblem, rules: coverRules });
        else stamp.show({ phase: 'accepted', file: coverDraft, title: 'Cover image retained', detail: 'Saving wasn’t confirmed. Your selected file is still here.' });
      }
      if (!highlight(error.problems ?? {}, form)) {
        status.textContent = error.message; status.hidden = false; status.focus();
      }
      submit.disabled = false; submit.textContent = submitText;
    }
  } },
  h('div', { class: 'ev-editor-artwork' }, coverField,
    h('div', { class: 'ev-f' }, h('span', { text: 'Cover theme' }), covers)),
  h('div', { class: 'ev-editor-fields' },
    h('div', { class: 'ev-two ev-editor-context' }, field('Hosted by', host, editing ? 'The host cannot change after creating.' : null), field('Visibility', visibility, 'Club only needs a club you own as host.')),
    field('Event name', title),
    h('div', { class: 'ev-editor-when ev-surface' },
      field('Start', starts), field('End', ends),
      h('p', { class: 'ev-note' }, icon('globe', 16), ` ${tzName()} · Guests see their local time`), editing ? null : repeatRow),
    h('section', { class: 'ev-editor-section ev-surface' },
      h('h2', {}, icon('pin', 18), ' Location'), field('Event format', format, formatLocked ? 'Only the host can change the format while a meeting link is set.' : null), inPerson, online),
    field('About this event', about),
    h('section', { class: 'ev-editor-section' }, h('h2', { text: 'Event options' }),
      h('div', { class: 'ev-surface ev-editor-options' }, field('Capacity', capacity, 'Leave empty for no limit.'), toggles)),
    h('details', { class: 'ev-editor-section ev-editor-questions', open: Boolean(agenda.value || resources.value) },
      h('summary', { text: 'Agenda and links for guests' }),
      h('p', { class: 'ev-note', text: 'Only people who are going, and your team, can see these. One link per line as Name | https://address, up to 6.' }),
      field('Agenda', agenda), field('Links', resources)),
    h('details', { class: 'ev-editor-section ev-editor-questions', open: questions.length > 0 },
      h('summary', { text: 'Registration questions' }),
      h('p', { class: 'ev-note', text: 'Ask guests up to 12 questions before they register.' }), qBox, addQ),
    status),
  h('div', { class: 'ev-actions ev-editor-actions mobile-form-actions' }, submit, eventIconLink(editing ? '/e/' + cur.slug : '/events', 'x', 'Cancel')));
  setupError('cover', covers.firstElementChild, covers, covers.parentElement);
  syncFormat();
  root.replaceChildren(h('div', { class: 'ev-top' }, h('div', {}, h('h1', { text: editing ? 'Edit event' : 'Create event' }), h('p', { text: copying ? 'A copy of your event. Check the date, then create it.' : 'Choose what guests can see before they RSVP.' }))), form);
  form.classList.add('ev-editor-layout');
  root.firstChild.classList.add('ev-editor-top');
  showPreview();
  revealList(form, ':scope > :not(.ev-editor-actions)', { stagger: 0.03, y: 12 });
}
