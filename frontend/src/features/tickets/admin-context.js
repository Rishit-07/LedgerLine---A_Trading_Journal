// "Customer context" for the admin ticket view: what we know about the person, with the quick fixes that usually resolve it.
// Text only (textContent), every action needs a confirmation and is written to the audit log by the server.
import { node, button } from '../../pages/workspace-ui.js';

const when = (value) => (value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const money = (cents) => '$' + (Number(cents) / 100).toFixed(2);
const row = (label, value) => { const p = node('p'); p.append(node('strong', label + ': '), document.createTextNode(String(value ?? 'unknown'))); return p; };
function section(title, items) {
  const box = node('details', '', 'ws-stat'); box.open = true;
  box.append(node('summary', title));
  if (!items.length) box.append(node('p', 'Nothing recorded.'));
  for (const item of items) {
    const line = node('div', '', 'btn-row');
    line.append(node('span', item.text ?? item));
    if (item.fix) line.append(button(item.fix.label, item.fix.run));
    box.append(line);
  }
  return box;
}


const postFor = (c, request, report, refresh) => async (body, done) => {
  try { await request('/api/admin-users', 'POST', { uid: c.uid, ...body }); report(done); refresh(); } catch (e) { report(e.message); }
};
/** Lists of the customer's payments, imports, connections, devices and tickets, each with the fix an admin can apply. */
export function fixSections(c, reason, request, report, refresh = () => {}) {
  const post = postFor(c, request, report, refresh);
  const fixer = (label, body, ask, done) => ({ label, run: () => { if (confirm(ask)) post(body, done); } });
  return [
    section('Payments', (c.orders ?? []).map((o) => `${when(o.created_at)} · ${o.plan} ${o.months} mo · ${money(o.price_usd_cents)} · ${o.method} · ${o.payment_state}`)),
    section('Recent trades (opening this ticket is logged)', (c.recentTrades ?? []).map((t) => `${when(t.opened_at)} · ${t.symbol} ${t.side} (${t.market}) · qty ${t.qty ?? '?'} · ${t.entry ?? '?'} to ${t.exit ?? 'open'}${t.imported ? ' · imported' : ''}`)),
    section('Imports', (c.imports ?? []).map((b) => ({ text: `${when(b.created_at)} · ${b.source}${b.filename ? ' · ' + b.filename : ''} · ${b.rows_new} new, ${b.rows_skipped} skipped of ${b.rows_total}${b.undone_at ? ' · undone' : ''}`,
      fix: b.undone_at ? null : fixer('Undo import', { action: 'undo_import', id: b.id, reason }, `Undo this import? The ${b.rows_new} trades it added (and their notes) will be removed from the customer's journal.`, 'Import undone. The customer was told.') }))),
    section('MetaTrader connections', (c.mtLinks ?? []).map((l) => ({ text: `${l.label} (${l.platform}) · last seen ${when(l.last_seen_at)}`,
      fix: fixer('End connection', { action: 'revoke_mt_link', id: l.id, reason }, 'End this MetaTrader connection? Their trades stay. They can create a new connection.', 'Connection ended. The customer was told.') }))),
    section('Devices', (c.devices ?? []).map((d) => ({ text: `${d.label}${d.place ? ' · ' + d.place : ''} · ${d.status} · ${when(d.last_seen_at)}`,
      fix: ['active', 'pending'].includes(d.status) ? fixer('Sign out device', { action: 'end_device', id: d.id, reason }, 'Sign this device out?', 'Device signed out. The customer was told.') : null }))),
    section('Other tickets', (c.otherTickets ?? []).map((t) => `${t.ref} · ${t.topic} · ${t.status} · ${t.subject}`)),
  ];
}

export function contextPanel(c, ticket, request, report, refresh = () => {}) {
  const root = node('section', '', 'n-in ws-stack');
  root.setAttribute('aria-label', 'Customer context');
  root.append(node('h3', 'Customer context'));
  if (!c?.found) {
    root.append(node('p', ticket.member ? 'The account details could not be loaded. Try refreshing.' : 'No Ledgerline account matches this email, so this person may be a visitor or using another address.'));
    return root;
  }
  const a = c.account;
  root.append(
    row('Account', `${a.name || 'No name'} · ${a.email || 'no email'}`),
    row('Plan', c.plan + (c.planUntil ? ' until ' + when(c.planUntil) : '')),
    row('Joined', when(a.createdAt) + (a.onboarded === false ? ' (setup not finished)' : '')),
    row('Last sign-in', when(a.lastSignIn)),
    row('Email verified', a.verified == null ? 'unknown' : a.verified ? 'yes' : 'no'),
    row('Sign-in', a.disabled ? 'DISABLED in Firebase' : 'allowed'),
  );
  if (a.restriction) root.append(row('Restriction', a.restriction.kind + (a.restriction.until ? ' until ' + when(a.restriction.until) : '')));
  const u = c.usage ?? {};
  root.append(
    row('Trades', `${u.trades ?? 0} (last added ${when(u.last_trade)})`),
    row('MetaTrader links', u.mt_links ?? 0),
    row('AI tool runs this month', u.ai_runs_month ?? 0),
  );
  const reason = 'Support ticket ' + ticket.ref;
  const post = postFor(c, request, report, refresh);
  root.append(...fixSections(c, reason, request, report, refresh));
  const bar = node('div', '', 'btn-row');
  if (a.verified === false) bar.append(button('Mark email verified', () => { if (confirm('Mark this customer\'s email as verified?')) post({ action: 'verify_email', reason }, 'Email marked verified. The customer was told.'); }));
  const open = node('a', 'Open full account', 'btn btn-primary'); open.href = '/admin/users?q=' + encodeURIComponent(c.uid);
  bar.append(open);
  if (ticket.topic === 'Billing') { const b = node('a', 'Open billing', 'btn btn-secondary'); b.href = '/admin/billing'; bar.append(b); }
  bar.append(button('Sign out everywhere', () => { if (confirm('End every open session for this customer? They will need to sign in again.')) post({ action: 'revoke_sessions', reason }, 'Signed out everywhere. The customer was told.'); }));
  if (a.disabled) bar.append(button('Restore account', () => { if (confirm('Allow this customer to sign in again?')) post({ action: 'unsuspend', reason }, 'Account restored. The customer was told.'); }));
  root.append(bar);
  const note = node('textarea', '', 'n-in'); note.maxLength = 1000; note.placeholder = 'Private note on this account (only admins see it)'; note.setAttribute('aria-label', 'Private note');
  root.append(note, button('Save private note', () => {
    if (!note.value.trim()) return report('Write the note first.');
    post({ action: 'note', body: `${ticket.ref}: ${note.value}` }, 'Note saved.').then(() => { note.value = ''; });
  }));
  return root;
}
