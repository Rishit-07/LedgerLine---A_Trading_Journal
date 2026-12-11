/* Small controls on the event page: save, follow, and post-event feedback. */
import { h, say, iconButton } from './ui.js';

/** Bookmark toggle. The server keeps the truth; the button only reflects it. */
export function saveButton(data, request, slug) {
  let saved = data.saved === true;
  const b = iconButton('bookmark', '', async () => {
    b.disabled = true;
    try { const r = await request('/api/events', 'POST', { action: 'save', slug, on: !saved }); saved = r.saved; paint(); say(saved ? 'Saved to My events.' : 'Removed from saved.'); }
    catch (e) { say(e.message); } finally { b.disabled = false; }
  });
  function paint() {
    const label = saved ? 'Remove from saved' : 'Save event';
    b.setAttribute('aria-label', label); b.title = label; b.setAttribute('aria-pressed', String(saved));
  }
  paint();
  return b;
}

/** "Follow host" and "Follow club" as quiet text buttons beside the host line. Hidden for your own events. */
export function followRow(data, request, slug, signal) {
  const f = data.follow ?? {};
  const targets = [['host', 'host', f.host], ['club', 'club', f.club]].filter(([, , state]) => typeof state === 'boolean');
  if (!targets.length || data.viewer?.role) return null;
  const row = h('span', { class: 'ev-follow' });
  for (const [target, word, initial] of targets) {
    let on = initial;
    const b = h('button', { type: 'button', class: 'ev-text-action ev-follow-btn', onclick: async () => {
      b.disabled = true;
      try { const r = await request('/api/events', 'POST', { action: 'follow', slug, target, on: !on }); if (signal?.aborted) return; on = r.following; paint(); say(on ? `Following this ${word}.` : `Unfollowed this ${word}.`); }
      catch (e) { say(e.message); } finally { b.disabled = false; }
    } });
    const paint = () => { b.textContent = on ? `Following ${word}` : `Follow ${word}`; b.setAttribute('aria-pressed', String(on)); };
    paint(); row.append(b);
  }
  return row;
}

/** After the event, a guest who checked in can rate it. Rating and an optional short comment about the event, never about results. */
export function feedbackBlock(data, request, slug, refresh) {
  if (!data.feedback) return null;
  let rating = data.feedback.mine?.rating ?? 0;
  const comment = h('textarea', { rows: 2, maxlength: 300, placeholder: 'Optional: what worked, what to change. Venue, time and format only.', 'aria-label': 'Comment' });
  comment.value = data.feedback.mine?.comment ?? '';
  const error = h('p', { class: 'ev-error', role: 'alert', hidden: true });
  const group = h('div', { class: 'ev-rate', role: 'group', 'aria-label': 'Rating from 1 to 5' });
  const buttons = [1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', class: 'ev-chip', 'aria-pressed': String(n === rating), 'aria-label': `${n} out of 5`, text: String(n), onclick: () => { rating = n; for (const [i, x] of buttons.entries()) x.setAttribute('aria-pressed', String(i + 1 === n)); } }));
  group.append(...buttons);
  const send = h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
    if (!rating) { error.textContent = 'Pick a rating from 1 to 5.'; error.hidden = false; return; }
    send.disabled = true; error.hidden = true;
    try { await request('/api/events', 'POST', { action: 'feedback', slug, rating, comment: comment.value }); say('Thanks. The host sees your rating without your name.'); await refresh?.(); }
    catch (e) { error.textContent = e.message; error.hidden = false; send.disabled = false; }
  } }, data.feedback.mine ? 'Update feedback' : 'Send feedback');
  return h('section', { class: 'ev-detail-block ev-feedback' }, h('h2', { text: 'How was it?' }),
    h('p', { class: 'ev-note', text: 'The host sees ratings and comments without names.' }), group, comment, h('div', { class: 'ev-actions' }, send), error);
}
