import { h, icon, iconButton, say } from './ui.js';
import { eventReportCategories } from './report-labels.js';
import './report-event.css';

export function reportEventButton(slug, request, signal) {
  const trigger = iconButton('flag', 'Report event', () => {
    if (signal?.aborted) return;
    const select = h('select', { id: 'ev-report-category', name: 'category', required: true, autofocus: true },
      h('option', { value: '', text: 'Choose a reason' }),
      ...eventReportCategories.map(([value, label]) => h('option', { value, text: label })));
    const reason = h('textarea', { id: 'ev-report-reason', name: 'reason', maxlength: '500', rows: '3' });
    const note = h('p', { role: 'status', class: 'ev-error' });
    const cancel = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => dialog.close() }, icon('x', 16), 'Cancel');
    const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, icon('flag', 16), 'Send report');
    const form = h('form', { class: 'ev-form' },
      h('div', { class: 'ev-f' }, h('label', { for: select.id, text: 'Reason' }), select),
      h('div', { class: 'ev-f' }, h('label', { for: reason.id, text: 'Details' }), reason),
      h('p', { class: 'ev-note', text: 'Required for Other. Don’t include payment, contact or private ticket details.' }),
      note, h('div', { class: 'ev-actions' }, cancel, submit));
    const dialog = h('dialog', { class: 'ev-report-dialog', 'aria-labelledby': 'ev-report-title' },
      h('h2', { id: 'ev-report-title', text: 'Report event' }),
      h('p', { class: 'ev-note', text: 'Only LedgerLine reviewers can read your report.' }), form);
    const close = () => dialog.close();
    signal?.addEventListener('abort', close, { once: true });
    dialog.addEventListener('close', () => {
      signal?.removeEventListener('abort', close);
      dialog.remove();
      if (trigger.isConnected && !signal?.aborted) trigger.focus();
    }, { once: true });
    select.addEventListener('change', () => { reason.required = select.value === 'other'; });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled || signal?.aborted) return;
      submit.disabled = true;
      note.textContent = 'Sending report…';
      try {
        const out = await request('/api/events', 'POST', { action: 'reportEvent', slug, category: select.value, reason: reason.value });
        if (!signal?.aborted) say(out.alreadyOpen ? 'You already have an open report for this event.' : 'Report sent to LedgerLine for review.');
        if (dialog.open) dialog.close();
      } catch (error) {
        note.textContent = error.message || 'Could not send the report. Try again.';
        submit.disabled = false;
      }
    });
    document.body.append(dialog);
    dialog.showModal();
  });
  return trigger;
}
