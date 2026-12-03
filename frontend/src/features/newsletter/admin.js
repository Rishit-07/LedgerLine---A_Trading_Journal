import { node, button } from '../../pages/workspace-ui.js';
import './newsletter.css';
import {queueCard,queueGrid} from '../admin/queue.js';
import {field,focusHeading} from '../admin/ui.js';

const path = '/api/newsletter-admin';
const TOPICS = ['Market wrap', 'Process lessons', 'Journal and sizing tips', 'Product updates'];
const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const el = (tag, className, text) => node(tag, text ?? '', className);

export const newsletterAdminPage = {
  title: 'Newsletter', description: 'Write, preview, test and schedule issues.', endpoint: path,
  content: '<section class="n-out ws-card ws-stack nl-admin" data-nl-admin></section>',
  bind(page, { data, request }) {
    const root = page.querySelector('[data-nl-admin]');
    let scheduledOnly = new URLSearchParams(location.search).get('status') === 'scheduled';
    const msg = el('p', 'nl-status'); msg.setAttribute('role', 'status');
    const say = (e) => { msg.textContent = e.message ?? String(e); };
    async function list() {
      data = await request(path, 'GET');
      root.replaceChildren(el('h2', '', 'Newsletter issues'));
      const c = data.counts ?? {};
      root.append(el('p', '', `Subscribed ${c.subscribed ?? 0} · Pending ${c.pending ?? 0} · Unsubscribed ${c.unsubscribed ?? 0} · Bounced ${c.bounced ?? 0}`));
      if (!data.ready || !data.hasAddress) root.append(el('p', '', 'Sending is off: ' + (!data.ready ? 'email is not set up. ' : '') + (!data.hasAddress ? 'Set NEWSLETTER_POSTAL_ADDRESS.' : '')));
      root.append(button('New issue', () => edit()));
      if (scheduledOnly) root.append(el('p', '', 'Showing scheduled issues.'), button('Show all issues', () => { scheduledOnly = false; list().then(() => focusHeading(root)).catch(say); }));
      const issues = data.items.filter(issue => !scheduledOnly || issue.status === 'scheduled');
      if (!issues.length) root.append(el('p', '', 'No issues in this view.'));
      root.append(queueGrid(issues, i => queueCard(i.title, i.status, `Issue #${i.number}${i.scheduled_at ? ' · ' + when(i.scheduled_at) : ''}${i.status === 'sent' ? ` · sent ${i.sent_count}, failed ${i.failed_count}` : ''}`, () => edit(i.id).catch(say))));
      root.append(msg);
    }
    async function edit(id) {
      const issue = id ? (await request(path + '?id=' + id, 'GET')).issue : { title: '', topic: TOPICS[0], body_md: '', status: 'draft' };
      const locked = issue.status !== 'draft';
      root.replaceChildren(button('Back to list', () => list().catch(say)), el('h2', '', id ? `Issue #${issue.number} (${issue.status})` : 'New issue'));
      const title = el('input', 'n-in'); title.value = issue.title; title.maxLength = 120; title.placeholder = 'Title'; title.setAttribute('aria-label', 'Title');
      const topic = el('select', 'n-in'); topic.setAttribute('aria-label', 'Topic'); for (const t of TOPICS) { const o = el('option', '', t); o.value = t; topic.append(o); } topic.value = issue.topic;
      const body = el('textarea', 'n-in'); body.value = issue.body_md; body.maxLength = 20000; body.placeholder = 'Write in Markdown. Use ## for sections. No trade tips or profit claims.'; body.setAttribute('aria-label', 'Issue text');
      const preview = el('div', 'nl-preview is-light'); preview.hidden = true;
      const bar = el('div', 'btn-row');
      const scheduleBox = el('section', 'n-in ws-stat');
      const act = async (body2, ok) => { try { const r = await request(path, 'POST', body2); msg.textContent = ok; return r; } catch (e) { say(e); } };
      const save = async () => {
        const r = await act({ action: 'save', id, title: title.value, topic: topic.value, body_md: body.value }, 'Saved.');
        return r?.id;
      };
      if (!locked) bar.append(button('Save draft', async () => { const n = await save(); if (n) edit(n).catch(say); }));
      bar.append(button('Preview light', async () => { const r = await act({ action: 'preview', body_md: body.value }, ''); if (r) { preview.className = 'nl-preview is-light'; preview.innerHTML = r.html; preview.hidden = false; } }));
      bar.append(button('Preview dark', async () => { const r = await act({ action: 'preview', body_md: body.value }, ''); if (r) { preview.className = 'nl-preview is-dark'; preview.innerHTML = r.html; preview.hidden = false; } }));
      if (!locked) {
        const stamp = el('input', 'n-in'); stamp.type = 'datetime-local';
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const audience = el('p', '');
        const refreshSummary = () => {
          const parsed = new Date(stamp.value);
          const time = Number.isFinite(+parsed) ? when(parsed) + ' (' + timeZone + ')' : 'No send time selected yet';
          audience.textContent = 'Audience: confirmed subscribers who chose “' + topic.value + '”. ' + time + '.';
        };
        topic.addEventListener('change', refreshSummary); stamp.addEventListener('input', refreshSummary); refreshSummary();
        scheduleBox.append(el('h3', '', 'Schedule for subscribers'), audience, field('Send time (' + timeZone + ')', stamp));
        bar.append(button('Send test to me', async () => { const n = await save(); if (n) { const r = await act({ action: 'test', id: n }, ''); if (r) msg.textContent = 'Test sent to ' + r.to; } }));
        scheduleBox.append(button('Schedule issue', async () => {
          const scheduled = new Date(stamp.value);
          if (!Number.isFinite(+scheduled)) { msg.textContent = 'Choose a valid send time.'; stamp.focus(); return; }
          if (!confirm('Schedule this issue? ' + audience.textContent)) return;
          const n = await save(); if (n && await act({ action: 'schedule', id: n, when: scheduled.toISOString() }, 'Scheduled.')) list().catch(say);
        }));
      }
      if (issue.status === 'scheduled') bar.append(button('Unschedule', async () => { if (await act({ action: 'unschedule', id }, 'Back to draft.')) edit(id).catch(say); }));
      if (locked) { title.disabled = topic.disabled = body.disabled = true; }
      root.append(field('Title', title), field('Topic', topic), field('Issue text', body), bar, preview);
      if (!locked) root.append(scheduleBox);
      root.append(msg);
      focusHeading(root);
    }
    list().catch((e) => { say(e); root.append(msg); });
  },
};
