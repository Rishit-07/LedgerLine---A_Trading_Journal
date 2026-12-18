// Mentor verification: the queue, and for each applicant the live camera photo, the documents they uploaded, links and details.
import { node, button } from '../../pages/workspace-ui.js';
import { fields, validLink } from '../../../../src/config/mentor-form.js';
import { when, day, pill, table, cellWith, chips, rememberListFocus, restoreListFocus, focusHeading } from './ui.js';

const path = '/api/mentor-review';
function mentorReasonField(input) {
 const label=node('label','Message to applicant (required when declining or asking for more information)');
 label.htmlFor=input.id;
 const field=node('div');field.append(label,input);return field;
}
const FILTERS = [['pending', 'Pending'], ['needs_info', 'More info asked'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['revoked', 'Revoked']];
const kindLabel = { certificate: 'Certificate', id: 'ID document', other: 'Other document' };

export const mentorsPage = {
  title: 'Mentor verification', description: 'Check what each applicant uploaded, including the live camera photo, then decide.', endpoint: path,
  content: '<section class="n-out ws-card ws-stack" data-reviewer></section>',
  bind(page, { data, request }) {
    const root = page.querySelector('[data-reviewer]');
    const msg = node('p'); msg.setAttribute('role', 'status');
    const fail = (e) => { msg.textContent = e.message || 'Something went wrong.'; };
    let filter = 'pending', closerFirst = false;
    const lightbox = node('dialog', '', 'ad-lightbox'); const big = node('img'); big.alt = 'Enlarged upload';
    lightbox.setAttribute('aria-label', 'Application upload'); const closeBtn = button('Close', () => lightbox.close()); lightbox.append(big, closeBtn); page.append(lightbox);
    const zoom = (src) => { big.src = src; lightbox.showModal(); };

    let generation = 0;
    async function queue() {
      const run = ++generation;
      const result = await request(path + '?status=' + filter, 'GET');
      if (run !== generation) return;
      const activeKey = rememberListFocus(root);
      data = result;
      const c = data.counts ?? {};
      const bar = chips(FILTERS.map(([v, l]) => [v, `${l} (${c[v] ?? 0})`]), filter, (v) => { filter = v; queue().catch(fail); });
      const level = { review: 0, attention: 1, clear: 2 };
      const shown = closerFirst ? [...data.items].sort((a, b) => (level[a.triage?.level] ?? 3) - (level[b.triage?.level] ?? 3)) : data.items;
      const sortBtn = button(closerFirst ? 'Showing closer look first' : 'Show closer look first', () => { closerFirst = !closerFirst; queue().catch(fail); });
      sortBtn.className = 'btn btn-secondary'; sortBtn.setAttribute('aria-pressed', String(closerFirst));
      const checkPill = (t) => !t ? 'n/a' : t.level === 'review' ? pill(`Look closely (${t.high})`, 'bad') : t.level === 'attention' ? pill(`Check ${t.warn}`, 'pending') : pill('Clear', 'approved');
      const rows = shown.map((r) => [
        cellWith(Object.assign(node('button', r.display_name || r.full_name || 'Mentor', 'ad-open'), { type: 'button', onclick: () => open(r.id).catch(fail), id: 'mentor-application-' + r.id }), r.email),
        pill(r.status.replace('_', ' '), r.status), day(r.submitted_at),
        `${r.has_live_photo ? 'Live photo' : 'No live photo'} · ${r.documents} document${r.documents === 1 ? '' : 's'}`,
        checkPill(r.triage),
        r.next_review_at && Date.parse(r.next_review_at) <= Date.now() ? pill('Review due', 'bad') : 'n/a',
      ]);
      root.replaceChildren(bar, rows.length ? sortBtn : '', rows.length ? table(['Applicant', 'Status', 'Submitted', 'Proof', 'Automatic checks', 'Renewal'], rows) : node('p', 'No applications here.', 'ws-empty'), msg);
      msg.textContent = `${rows.length} applications shown.`;
      restoreListFocus(root, activeKey);
    }

    async function open(id) {
      const run = ++generation;
      const { record: r, events, reports, checks } = await request(path + '?id=' + encodeURIComponent(id), 'GET');
      if (run !== generation) return;
      const proof = node('div', '', 'ad-proof');
      const shot = (b64, caption, eager = false) => {
        const f = node('figure'), im = node('img');
        im.alt = '';
        im.width = 320;
        im.height = 240;
        im.loading = eager ? 'eager' : 'lazy';
        im.decoding = 'async';
        im.src = 'data:image/jpeg;base64,' + b64;
        const enlarge = button('', () => zoom(im.src));
        enlarge.className = 'ad-proof-button';
        enlarge.setAttribute('aria-label', 'Enlarge ' + caption);
        enlarge.append(im);
        f.append(enlarge, node('figcaption', caption));
        proof.append(f);
      };
      if (r.live_photo) shot(r.live_photo, 'Live camera photo' + (r.live_photo_at ? ' · taken ' + when(r.live_photo_at) : ''), true); else proof.append(node('p', 'No live camera photo was submitted.', 'ws-empty'));
      if (r.photo) shot(r.photo, 'Profile photo (shown to students)');
      for (const d of r.documents ?? []) shot(d.image, `${kindLabel[d.kind] ?? 'Document'}${d.label ? ' · ' + d.label : ''} · ${when(d.created_at)}`);
      if (!(r.documents ?? []).length) proof.append(node('p', 'No documents were uploaded.', 'ws-empty'));

      const details = node('div', '', 'ad-panel'); details.append(node('h3', 'Application'));
      const dl = node('dl', '', 'ad-kv');
      for (const [k, label, type] of fields.flat()) {
        const v = r[k]; if (v == null || v === '') continue;
        dl.append(node('dt', label));
        const dd = node('dd');
        if (type === 'url' || type === 'links') { for (const url of [].concat(v)) { if (!validLink(url)) continue; const a = node('a', url); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; dd.append(a, ' '); } }
        else dd.append(Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));
        dl.append(dd);
      }
      dl.append(node('dt', 'Terms'), node('dd', `${r.terms_version ?? 'n/a'} · code ${r.conduct_version ?? 'n/a'}`));
      details.append(dl);

      const auto = node('div', '', 'ad-panel'); auto.append(node('h3', 'Automatic checks'));
      if (!checks) auto.append(node('p', 'The checks could not run for this record.', 'ws-empty'));
      else {
        auto.append(node('p', 'These point out where to look. They do not decide anything.', 'ws-note'));
        for (const f of checks.flags) auto.append(node('p', (f.level === 'high' ? 'Look closely: ' : f.level === 'warn' ? 'Check: ' : 'Note: ') + f.text));
        if (!checks.flags.length) auto.append(node('p', 'Nothing unusual found.'));
        for (const text of checks.passed) auto.append(node('p', 'OK: ' + text));
      }

      const history = node('div', '', 'ad-panel'); history.append(node('h3', 'Review history'));
      if (!events.length && !reports.length) history.append(node('p', 'No history yet.', 'ws-empty'));
      for (const ev of events) history.append(node('p', `${when(ev.created_at)} · ${ev.action} ${ev.reason ?? ''}`));
      for (const t of reports) history.append(node('p', 'Student report · ' + t.reason));

      const reason = node('textarea', '', 'n-in'); reason.maxLength = 600; reason.placeholder = 'Reason or follow-up question (the applicant sees this)'; reason.id = 'mentor-review-reason';
      const actions = node('div', '', 'btn-row');
      const choices = r.status === 'approved' ? [['approved', 'Renew verification'], ['revoked', 'Revoke badge']] : r.status === 'pending' ? [['approved', 'Approve'], ['needs_info', 'Ask for more information'], ['rejected', 'Reject']] : [];
      for (const [action, label] of choices) {
        const b = button(label, async () => {
          if (action !== 'approved' && !reason.value.trim()) { msg.textContent = 'Enter the reason you want the applicant to see.'; reason.focus(); return; }
          if (!confirm(label + ' for this applicant?')) return;
          try { await request(path, 'POST', { id, action, reason: reason.value }); await queue(); msg.textContent = 'Decision saved.'; } catch (e) { fail(e); }
        });
        if (action === 'revoked' || action === 'rejected') b.className = 'btn btn-danger';
        else if (action === 'approved') b.className = 'btn btn-primary';
        actions.append(b);
      }
      const decide = node('div', '', 'ad-panel'); decide.append(node('h3', 'Decision'), choices.length ? mentorReasonField(reason) : node('p', 'This application is ' + r.status.replace('_', ' ') + '. No decision is open.'), actions);

      const grid = node('div', '', 'ad-grid'); grid.append(details, auto, history, decide);
      root.replaceChildren(button('Back to queue', () => queue().then(() => document.getElementById('mentor-application-' + id)?.focus()).catch(fail)), node('h2', r.display_name || 'Mentor application'), node('p', `${r.full_name ?? ''} · ${r.email ?? ''}`),
        node('h3', 'What they uploaded'), node('p', 'Opening this record is written to the audit log.'), proof, grid, msg);
      focusHeading(root);
    }
    queue().catch(fail);
  },
};
