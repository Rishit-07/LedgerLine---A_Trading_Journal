// Saved replies and a suggested reply for the admin ticket view. Plain text with {name} filled in; the admin reads and edits before sending.
export const SAVED_REPLIES = [
  ['Import did not bring trades', 'Hi {name}, thanks for flagging this. We checked your imports. Please re-export the report from MetaTrader as a detailed HTML or CSV statement (not the summary) and upload it again under Import. If rows are still skipped, send us the file name and we will look at the exact rows.'],
  ['MetaTrader not syncing', 'Hi {name}, we looked at your MetaTrader connection. Please make sure the Ledgerline bridge is running on the terminal that holds the account and that web requests are allowed for our address in the terminal settings. If it still does not update after a restart, tell us the account number type (live or demo) and we will end the old connection so you can create a new one.'],
  ['Payment pending', 'Hi {name}, your crypto payment shows as pending. These need the network confirmations to finish, which can take a while when fees are low. Your plan switches on by itself when it confirms. If it has been more than a day, reply with the payment id from your wallet and we will check it.'],
  ['Cannot sign in', 'Hi {name}, we have signed you out of every device so your next sign-in starts fresh. Please sign in again, and check that you are using the same email you registered with. If you use two-step sign-in and lost your device, reply from your registered email and we will guide you through recovery.'],
  ['Fixed, please confirm', 'Hi {name}, we have made a fix on your account. Please reload Ledgerline and tell us whether it works now. If anything still looks wrong, reply here and we will pick it up straight away.'],
  ['Need more detail', 'Hi {name}, thanks for the report. To find the cause we need a little more: what you were doing just before it happened, what you expected, and what you saw instead. A screenshot helps. You can use "Report a problem here" in the account menu on the page where it happens, and it will send us the page details for you.'],
];
const fill = (text, name) => text.replaceAll('{name}', name || 'there');
export const replyFor = (title, name) => fill(SAVED_REPLIES.find(([label]) => label === title)?.[1] ?? '', name);

/** A first draft based on what we know about the customer. Returns { why, text } or null when nothing stands out. */
export function suggestReply(context, ticket, now = Date.now()) {
  if (!context?.found) return null;
  const name = context.account?.name?.split(' ')[0] ?? '';
  const DAY = 864e5;
  const pending = (context.orders ?? []).find((o) => /pending|waiting|confirming|partially/i.test(o.payment_state ?? '') && now - new Date(o.created_at) < 7 * DAY);
  if (pending) return { why: 'A payment is still pending.', text: replyFor('Payment pending', name) };
  if (context.account?.disabled) return { why: 'Sign-in is disabled for this account.', text: 'Hi ' + (name || 'there') + ', we found that your account was disabled and need to look into why before restoring it. Please reply with what you were doing when you noticed it.' };
  const skipped = (context.imports ?? []).find((b) => !b.undone_at && b.rows_total > 0 && b.rows_new === 0);
  if (skipped && /import|csv|statement|trades/i.test(ticket.subject + ' ' + ticket.topic)) return { why: 'Their latest import added no trades.', text: replyFor('Import did not bring trades', name) };
  const stale = (context.mtLinks ?? []).find((l) => !l.last_seen_at || now - new Date(l.last_seen_at) > 2 * DAY);
  if (stale && /metatrader|mt4|mt5|sync|bridge/i.test(ticket.subject)) return { why: 'A MetaTrader connection has not reported for over two days.', text: replyFor('MetaTrader not syncing', name) };
  if (context.account?.verified === false) return { why: 'Their email is not verified.', text: 'Hi ' + (name || 'there') + ', your email address is not verified yet, which can limit some features. Check your inbox for the verification message, or reply here and we will verify it for you after a quick check.' };
  return null;
}

/** How long a ticket has waited, in a short label, and whether it has been waiting too long. */
export function waitingLabel(t, now = Date.now()) {
  if (t.status === 'resolved') return null;
  const hours = Math.floor((now - new Date(t.updated_at ?? t.created_at)) / 36e5);
  const limit = t.priority === 'Urgent' ? 4 : 24;
  if (t.unanswered && hours >= limit) return { late: true, text: `No reply for ${hours >= 48 ? Math.floor(hours / 24) + ' days' : hours + ' h'}` };
  if (t.unanswered) return { late: false, text: 'Not answered yet' };
  return hours >= 72 ? { late: true, text: `Quiet for ${Math.floor(hours / 24)} days` } : null;
}
