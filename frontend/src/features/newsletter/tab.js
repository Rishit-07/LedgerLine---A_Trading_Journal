import { node } from '../../pages/workspace-ui.js';
import { toast } from '../notifications/toast.js';
import { pressFeel } from '../notifications/motion.js';
import './newsletter.css';

const path = '/api/newsletter/me';
const TOPICS = ['Market wrap', 'Process lessons', 'Journal and sizing tips', 'Product updates'];
const FREQ = [['weekly', 'Weekly'], ['weekdays', 'Weekdays'], ['monthly', 'Monthly']];
const PROMISES = ['One email per issue, never more than your chosen frequency.', 'No trade tips, no profit or loss claims.', 'We do not track opens or clicks, and never sell or share your email.', 'One tap to unsubscribe, any time.'];
const el = (tag, className, text) => node(tag, text ?? '', className);

function chipGroup(label, items, selected, multi, onChange) {
  const group = el('div', 'nl-chips'); group.setAttribute('role', 'group'); group.setAttribute('aria-label', label);
  const picked = new Set(selected);
  const paint = () => group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(picked.has(b.dataset.value))));
  for (const [value, text] of items) {
    const b = el('button', 'btn btn-secondary', text); b.type = 'button'; b.dataset.value = value;
    b.addEventListener('click', () => {
      if (multi) { if (picked.has(value)) { if (picked.size === 1) { toast('Keep at least one topic.'); return; } picked.delete(value); } else picked.add(value); }
      else { picked.clear(); picked.add(value); }
      paint(); onChange([...picked]);
    });
    pressFeel?.(b);
    group.append(b);
  }
  paint();
  return group;
}

export async function buildNewsletter(root, { request }) {
  const [me, list] = await Promise.all([request(path, 'GET'), fetch('/api/newsletter/issues').then((r) => (r.ok ? r.json() : { unavailable: true })).catch(() => ({ unavailable: true }))]);
  const grid = el('div', 'nl-grid');
  const left = el('div'); const right = el('div');
  grid.append(left, right); root.append(grid);

  const card = el('section', 'n-out ws-card nl-card nl-rise');
  left.append(card);
  let topics = me.topics, frequency = me.frequency;
  let busy = false;
  const status = el('p', 'nl-status'); status.setAttribute('role', 'status');
  const control = (label, variant, action, onClick) => {
    const b = el('button', 'btn ' + variant, label); b.type = 'button'; b.dataset.nlAction = action;
    b.addEventListener('click', onClick);
    return b;
  };
  const run = async (body, done) => {
    if (busy) return;
    busy = true; card.setAttribute('aria-busy', 'true');
    const restoreFocus = card.contains(document.activeElement) ? document.activeElement : null;
    const buttons = [...card.querySelectorAll('button')].map((b) => [b, b.disabled]);
    for (const [b] of buttons) b.disabled = true;
    status.textContent = 'Working…';
    try {
      Object.assign(me, await request(path, 'POST', body));
      const returnFocus = restoreFocus && [restoreFocus, document.body].includes(document.activeElement);
      if (body.action === 'send_latest') {
        for (const [b, wasDisabled] of buttons) b.disabled = wasDisabled;
        if (returnFocus) restoreFocus.focus({ preventScroll: true });
        status.textContent = done;
        return;
      }
      paint();
      if (returnFocus) {
        const candidates = [...card.querySelectorAll('[data-nl-action]:not(:disabled)')];
        const next = candidates.find((b) => b.dataset.nlAction === restoreFocus.dataset.nlAction)
          ?? (restoreFocus.dataset.nlAction === 'preferences' ? null : candidates[0]);
        (next ?? card.querySelector('h2'))?.focus({ preventScroll: true });
      }
      status.textContent = done;
    } catch (error) {
      for (const [b, wasDisabled] of buttons) b.disabled = wasDisabled;
      if (restoreFocus && document.activeElement === document.body) restoreFocus.focus({ preventScroll: true });
      status.textContent = error?.message || 'Could not do that. Try again.';
    } finally { busy = false; card.removeAttribute('aria-busy'); }
  };
  function paint() {
    topics = me.topics; frequency = me.frequency;
    const heading = el('h2', '', 'Ledgerline newsletter'); heading.tabIndex = -1;
    card.replaceChildren(heading, el('p', '', 'Process notes for traders. Confirm once, change or stop any time.'));
    const email = el('div', 'n-in nl-email', me.email); email.setAttribute('aria-label', 'Your account email');
    card.append(email);
    if (me.status === 'pending') {
      card.append(el('p', '', 'Check your inbox and tap the link to confirm. Nothing is sent until you do.'));
      const row = el('div', 'btn-row');
      const resend = control('Resend email', 'btn-primary', 'resend', () => run({ action: 'resend' }, 'Sent again. Check spam too.'));
      const cancel = control('Cancel signup', 'btn-secondary', 'cancel', () => run({ action: 'cancel' }, 'Signup cancelled.'));
      row.append(resend, cancel); card.append(row, status); return;
    }
    const subscribed = me.status === 'subscribed';
    const preferencesChanged = () => frequency !== me.frequency || topics.length !== me.topics.length || topics.some((topic) => !me.topics.includes(topic));
    const save = control('Save preferences', 'btn-primary', 'preferences', () => run({ action: 'update', topics, frequency }, 'Preferences saved.'));
    save.disabled = true;
    const changeTopics = (v) => { topics = v; save.disabled = !preferencesChanged(); };
    const changeFrequency = (v) => { frequency = v[0]; save.disabled = !preferencesChanged(); };
    card.append(el('strong', '', 'Topics'), chipGroup('Topics', TOPICS.map((t) => [t, t]), topics, true, changeTopics));
    card.append(el('strong', '', 'How often'), chipGroup('Frequency', FREQ, [frequency], false, changeFrequency));
    const row = el('div', 'btn-row');
    if (subscribed) {
      card.append(el('p', '', 'Save any changes to update what you receive.'));
      const latest = control('Send me the latest issue', 'btn-secondary', 'latest', () => run({ action: 'send_latest' }, 'On its way.'));
      const stop = control('Unsubscribe', 'btn-ghost', 'unsubscribe', () => { if (confirm('Unsubscribe from the newsletter?')) run({ action: 'unsubscribe' }, 'You are unsubscribed.'); });
      row.append(save, latest, stop);
    } else {
      if (me.status === 'unsubscribed') card.append(el('p', '', 'You are unsubscribed. You can sign up again any time.'));
      const join = control('Subscribe', 'btn-primary', 'subscribe', () => run({ action: 'subscribe', topics, frequency }, 'Check your inbox to confirm.'));
      row.append(join);
    }
    card.append(row, status);
  }
  paint();

  const issues = list.items ?? [];
  const sample = el('section', 'n-out ws-card nl-card');
  sample.append(el('h3', '', issues.length ? `Latest: #${issues[0].number} ${issues[0].title}` : 'Sample issue'));
  const box = el('div', 'n-in nl-sample');
  const sections = issues.length ? issues[0].sections : [{ title: 'Market wrap', text: 'How the week moved, without calls to buy or sell.' }, { title: 'Process lessons', text: 'One habit worth keeping this week.' }];
  const ul = el('ul'); for (const s of sections) { const li = el('li'); li.append(el('strong', '', s.title + ': '), s.text); ul.append(li); }
  if (ul.childElementCount) box.append(ul);
  if (issues.length && !ul.childElementCount) {
    const read = el('a', 'btn btn-secondary', 'Read this issue'); read.href = '/newsletter/' + issues[0].slug;
    box.append(read);
  }
  if (!issues.length) box.append(el('small', '', 'Sample only. Real issues will look like this.'));
  sample.append(box); left.append(sample);

  const past = el('section', 'n-out ws-card nl-card');
  past.append(el('h3', '', 'Past issues'));
  const wrap = el('div', 'nl-past');
  if (!issues.length) wrap.append(el('p', '', list.unavailable ? 'Past issues could not load. Refresh the page to try again.' : 'No issues yet.'));
  for (const issue of issues) {
    const row = el('div', 'n-in nl-past-row'); row.append(el('span', '', `#${issue.number} ${issue.title}`));
    const read = el('a', 'btn btn-secondary', 'Read'); read.setAttribute('aria-label', 'Read ' + issue.title); read.href = '/newsletter/' + issue.slug; row.append(read); wrap.append(row);
  }
  past.append(wrap); left.append(past);

  const promises = el('section', 'n-out ws-card nl-card');
  promises.append(el('h3', '', 'Our promises'));
  const pl = el('ul', 'nl-promises'); for (const p of PROMISES) pl.append(el('li', '', p));
  promises.append(pl); right.append(promises);
}
