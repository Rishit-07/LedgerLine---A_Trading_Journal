// "Customer context" for the admin ticket view: what we know about the person, with the quick fixes that usually resolve it.
// Text only (textContent), every action needs a confirmation and is written to the audit log by the server.
import { node, button } from '../../pages/workspace-ui.js';

const when = (value) => (value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const money = (cents) => '$' + (Number(cents) / 100).toFixed(2);
const row = (label, value) => { const p = node('p'); p.append(node('strong', label + ': '), document.createTextNode(String(value ?? 'unknown'))); return p; };
function section(title, lines) {
  const box = node('details', '', 'ws-stat'); box.open = true;
  box.append(node('summary', title));
  if (!lines.length) box.append(node('p', 'Nothing recorded.'));
  for (const line of lines) box.append(node('p', line));
  return box;
}

export function contextPanel(c, ticket, request, report) {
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
  root.append(
    section('Payments', (c.orders ?? []).map((o) => `${when(o.created_at)} · ${o.plan} ${o.months} mo · ${money(o.price_usd_cents)} · ${o.method} · ${o.payment_state}`)),
    section('Imports', (c.imports ?? []).map((b) => `${when(b.created_at)} · ${b.source}${b.filename ? ' · ' + b.filename : ''} · ${b.rows_new} new, ${b.rows_skipped} skipped of ${b.rows_total}${b.undone_at ? ' · undone' : ''}`)),
    section('MetaTrader connections', (c.mtLinks ?? []).map((l) => `${l.label} (${l.platform}) · last seen ${when(l.last_seen_at)}`)),
    section('Devices', (c.devices ?? []).map((d) => `${d.label}${d.place ? ' · ' + d.place : ''} · ${d.status} · ${when(d.last_seen_at)}`)),
    section('Other tickets', (c.otherTickets ?? []).map((t) => `${t.ref} · ${t.topic} · ${t.status} · ${t.subject}`)),
  );
  const bar = node('div', '', 'btn-row');
  const open = node('a', 'Open full account', 'btn btn-primary'); open.href = '/admin/users?q=' + encodeURIComponent(c.uid);
  bar.append(open);
  if (ticket.topic === 'Billing') { const b = node('a', 'Open billing', 'btn btn-secondary'); b.href = '/admin/billing'; bar.append(b); }
  const post = async (body, done) => {
    try { await request('/api/admin-users', 'POST', { uid: c.uid, ...body }); report(done); } catch (e) { report(e.message); }
  };
  const reason = 'Support ticket ' + ticket.ref;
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
