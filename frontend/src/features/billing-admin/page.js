// Operator billing panel (reviewer only). Everything is built with textContent, so nothing a customer typed can run as markup.
import { node, button } from '../../pages/workspace-ui.js';
import './page.css';
import { actionIcon, table, pill, chips, rememberListFocus, restoreListFocus, focusHeading } from '../admin/ui.js';

const path = '/api/billing-admin';
const when = (value) => (value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'n/a');
const usd = (cents) => '$' + (Number(cents) / 100).toFixed(2);
const reasonLabel = { duplicate_payment: 'Paid twice', wrong_amount: 'Wrong amount', service_problem: 'Service problem', goodwill: 'Goodwill', other: 'Other' };
const stateLabel = { paid: 'Paid', waiting: 'Waiting', confirming: 'Confirming', underpaid: 'Underpaid', overpaid: 'Overpaid', expired: 'Expired', failed: 'Failed', cancelled: 'Cancelled', needs_review: 'Needs review' };

function field(label, control) {
  const wrap = node('label', '', 'ws-field');
  wrap.append(node('span', label), control);
  return wrap;
}
function input(attrs = {}) {
  const item = node('input', '', 'n-in');
  Object.assign(item, attrs);
  return item;
}
function primary(text, handler) {
  const item = node('button', text, 'btn btn-primary');
  item.type = 'button';
  item.addEventListener('click', handler);
  return item;
}

export const billingAdminPage = {
  title: 'Billing admin',
  description: 'Payments, refunds and orders that need a look. Reviewer only.',
  endpoint: path,
  content: '<section class="n-out ws-card ws-stack" data-billing-admin></section>',
  bind(page, { data, request }) {
    const root = page.querySelector('[data-billing-admin]');
    const status = node('p');
    status.setAttribute('role', 'status');
    let query = '';
    let pageNumber = 1, refundPage = 1, generation = 0;
    const asked = new URLSearchParams(location.search).get('filter');
    let filter = ['paid', 'open', 'review', 'refunded'].includes(asked) ? asked : 'all';
    const fail = (error) => { status.textContent = error.message || 'Something went wrong.'; };

    async function list(useInitial = false) {
      const version = ++generation;
      const result = useInitial ? data : await request(path + '?' + new URLSearchParams({ q: query, filter, page: pageNumber, refundPage }), 'GET');
      if (version !== generation) return;
      data = result;
      if ((!data.payments.length && pageNumber > 1) || (!data.refunds.length && refundPage > 1)) {
        if (!data.payments.length) pageNumber = 1;
        if (!data.refunds.length) refundPage = 1;
        return list();
      }
      const active = rememberListFocus(root);
      root.replaceChildren();
      const t = data.totals;
      const stats = node('div', '', 'ws-stats');
      for (const [label, value, detail] of [
        ['Paid, last 30 days', String(t.paid_30d), usd(t.paid_30d_cents)],
        ['Paid, all time', String(t.paid_all), usd(t.paid_all_cents)],
        ['Waiting for payment', String(t.open_orders), 'Started in the last 2 days'],
        ['Needs review', String(t.needs_review), 'Orders to check by hand'],
        ['Returns owed', String(t.refunds_owed), usd(t.refunds_owed_cents) + ' · sent so far ' + usd(t.refunds_sent_cents)],
      ]) {
        const item = node('div', '', 'n-in ws-stat');
        item.append(node('span', label), node('strong', value), node('small', detail));
        stats.append(item);
      }
      root.append(stats);

      const search = input({ type: 'search', placeholder: 'Email, order id or account id', value: query, maxLength: 80 });
      search.setAttribute('aria-label', 'Search payments'); search.dataset.adFocus = 'search';
      const go = () => { query = search.value.trim(); pageNumber = 1; list().catch(fail); };
      search.addEventListener('keydown', (event) => { if (event.key === 'Enter') go(); });
      const bar = chips([['all', 'All'], ['paid', 'Paid'], ['open', 'Waiting'], ['review', 'Needs review'], ['refunded', 'Refunded']], filter,
        value => { filter = value; pageNumber = 1; list().catch(fail); });
      const searchRow = node('div', '', 'ad-bar');
      const searchButton = actionIcon(primary('Search', go), 'search'); searchButton.dataset.adFocus = 'search-submit'; searchRow.append(search, searchButton);
      root.append(node('h2', 'Payments'), bar, searchRow);

      if (!data.payments.length) root.append(node('p', 'No payments match.', 'ws-empty'));
      function iconControl(label, icon, run) {
        const control = actionIcon(button('', run), icon);
        control.className = 'bill-nav-icon';
        control.setAttribute('aria-label', label);
        control.title = label;
        return control;
      }
      function pagination(label, current, total, change) {
        const pages = Math.max(1, Math.ceil(total / data.pageSize));
        const nav = node('nav', '', 'ad-pager');
        nav.setAttribute('aria-label', label + ' pages');
        const previous = iconControl('Previous ' + label + ' page', 'previous', () => change(current - 1));
        const next = iconControl('Next ' + label + ' page', 'next', () => change(current + 1));
        previous.dataset.adFocus = label + '-previous'; next.dataset.adFocus = label + '-next';
        previous.disabled = current <= 1;
        next.disabled = current >= pages;
        const count = node('span', `Page ${current} of ${pages} · ${total} total`); count.tabIndex = -1; count.dataset.adFocus = label + '-results';
        nav.append(count, previous, next);
        return nav;
      }
      const openOrder = id => {
        const b = iconControl('Open order ' + id, 'next', () => open(id).catch(fail));
        b.dataset.adFocus = 'order:' + id;
        return b;
      };
      if (data.payments.length) root.append(table(['Account','Plan','Date','Amount','Status','Order'], data.payments.map(p => {
        const state = node('div');
        state.append(pill(stateLabel[p.payment_state] ?? p.payment_state));
        if (p.needs_review) state.append(node('small','Needs review','ad-sub'));
        if (p.refunded_cents) state.append(node('small','Refunded ' + usd(p.refunded_cents),'ad-sub'));
        return [p.email ?? p.user_id, `${p.plan} · ${p.months}m`, when(p.created_at), usd(p.price_usd_cents), state, openOrder(p.id)];
      })), pagination('payments', pageNumber, data.paymentCount, n => { pageNumber = n; list().catch(fail); }));

      const owed = data.refunds.filter((r) => r.status === 'owed');
      root.append(node('h3', `Refunds owed (${t.refunds_owed})`));
      if (!owed.length) root.append(node('p', 'No returns are waiting. A return is money you owe back to a customer; it appears here after you record a refund on a paid order.', 'ws-empty'));
      if (owed.length) root.append(table(['Account','Amount','Reason','Wallet','Order'], owed.map(r => [
        r.email ?? r.recipient ?? 'n/a', usd(r.amount_usd_cents), reasonLabel[r.reason] ?? r.reason,
        r.refund_to ? 'Address on file' : 'Address needed', openOrder(r.checkout_id),
      ])), pagination('refunds', refundPage, t.refunds_owed, n => { refundPage = n; list().catch(fail); }));
      root.append(status);
      status.textContent = `${data.paymentCount} matching payments; ${t.refunds_owed} refunds owed.`;
      restoreListFocus(root, active);
    }

    async function open(id) {
      const version = ++generation;
      const { order, events, refunds } = await request(path + '?order=' + encodeURIComponent(id), 'GET');
      if (version !== generation) return;
      root.replaceChildren(actionIcon(button('Back to payments', () => list().then(() => restoreListFocus(root, 'order:' + id)).catch(fail)), 'previous'), node('h2', `${order.plan} ${order.months}m · ${usd(order.price_usd_cents)}`));
      root.append(node('p', `${order.email ?? order.user_id} · ${stateLabel[order.payment_state] ?? order.payment_state} · opened ${when(order.created_at)} · access to ${when(order.paid_until)}`));
      const facts = node('div', '', 'n-in ws-stat');
      for (const line of [
        'Order ' + order.id,
        'Account ' + order.user_id,
        order.provider_payment_id ? 'NOWPayments payment ' + order.provider_payment_id : 'No payment is linked to this order yet',
        order.provider_ref ? 'NOWPayments invoice ' + order.provider_ref : null,
        order.intro_months > 0 ? 'Second-payment 30% off applied' : null,
        order.invoice_id ? 'Receipt LL-' + String(order.invoice_id).padStart(6, '0') : null,
      ].filter(Boolean)) facts.append(node('small', line));
      root.append(facts);

      if (order.needs_review) {
        const box = node('div', '', 'n-in ws-stat');
        box.append(node('strong', 'This order needs a decision'), node('small', order.review_note ?? 'No note.'), node('p', 'Credit the plan gives the account access. Dismiss closes the review without crediting the plan.'));
        const row = node('div', '', 'btn-row');
        const decide = (action) => async () => {
          try { await request('/api/billing/needs-review', 'POST', { id: order.id, action }); await open(order.id); } catch (error) { fail(error); }
        };
        row.append(primary('Credit the plan', decide('credit')), button('Dismiss review', decide('dismiss')));
        box.append(row);
        root.append(box);
      }

      if (order.provider_ref && !order.paid_until) {
        const box = node('div', '', 'n-in ws-stat');
        const id = input({ inputMode: 'numeric', maxLength: 24, autocomplete: 'off' });
        const recover = primary('Verify payment and credit plan', async () => {
          const paymentId = id.value.trim();
          if (!/^\d{1,24}$/.test(paymentId)) { fail(new Error('Enter the numeric Payment ID from NOWPayments.')); id.focus(); return; }
          recover.disabled = true;
          try {
            await request('/api/billing/needs-review', 'POST', { id: order.id, action: 'recover', paymentId });
            await open(order.id);
            status.textContent = 'Payment verified and credited.';
          } catch (error) { fail(error); }
          finally { recover.disabled = false; }
        });
        box.append(node('strong', 'Recover a missing payment'),
          node('p', 'If someone paid but this order wasn’t updated, look up the Payment ID in NOWPayments. Only a completed payment matching this invoice and amount can be credited.'),
          field('NOWPayments Payment ID', id), recover);
        root.append(box);
      }

      root.append(node('h3', 'History'));
      for (const e of events) root.append(node('p', `${when(e.at)} · ${e.source} · ${e.state}${e.note ? ' · ' + e.note : ''}`));

      root.append(node('h3', 'Refunds'));
      if (!refunds.length) root.append(node('p', 'No refunds on this order.', 'ws-empty'));
      for (const r of refunds) {
        const box = node('div', '', 'n-in ws-stat');
        box.append(node('strong', `${usd(r.amount_usd_cents)} · ${reasonLabel[r.reason]} · ${r.status}`),
          node('small', `${when(r.created_at)}${r.ends_access ? ' · ended the access' : ''}${r.note ? ' · ' + r.note : ''}`),
          node('small', r.refund_to ? 'Send to: ' + r.refund_to : 'No wallet address yet. Ask the customer through support.'));
        if (r.status === 'sent') box.append(node('small', `Sent ${when(r.sent_at)} · ref ${r.tx_ref}`));
        if (r.status === 'owed') {
          const ref = input({ placeholder: 'Transaction reference (hash) of what you sent', maxLength: 200 });
          ref.setAttribute('aria-label', 'Transaction reference');
          const row = node('div', '', 'btn-row');
          row.append(primary('Mark as sent', async () => { try { await request(path, 'POST', { action: 'refund_sent', refundId: r.id, txRef: ref.value }); await open(order.id); } catch (error) { fail(error); } }));
          if (!r.ends_access) row.append(button('Cancel refund', async () => { try { await request(path, 'POST', { action: 'refund_cancel', refundId: r.id }); await open(order.id); } catch (error) { fail(error); } }));
          box.append(ref, row);
        }
        root.append(box);
      }

      if (order.payment_state === 'paid') {
        const spent = refunds.filter((r) => r.status !== 'cancelled').reduce((sum, r) => sum + r.amount_usd_cents, 0);
        const left = order.price_usd_cents - spent;
        if (left > 0) {
          root.append(node('h3', 'Record a refund'));
          root.append(node('p', 'Crypto cannot be reversed from here. This records what you owe; you send the coins from your own wallet, then mark it sent.', 'ws-empty'));
          const requestId = crypto.randomUUID();
          const amount = input({ type: 'number', min: '0.01', max: (left / 100).toFixed(2), step: '0.01', value: (left / 100).toFixed(2) });
          const reason = node('select', '', 'n-in');
          for (const [value, label] of Object.entries(reasonLabel)) { const o = node('option', label); o.value = value; reason.append(o); }
          const to = input({ placeholder: 'Wallet address the customer gave you (optional now)', maxLength: 200 });
          const note = input({ placeholder: 'Note for your records (optional)', maxLength: 500 });
          const ends = input({ type: 'checkbox' });
          const endsLabel = node('label', '', 'ws-field');
          endsLabel.append(ends, node('span', ' End the access this payment gave (full refund only)'));
          root.append(field('Amount (US dollars)', amount), field('Reason', reason), field('Refund address', to),
            node('small', 'A public address only. Never paste a recovery phrase or private key anywhere.'), field('Note', note), endsLabel);
          root.append(primary('Record refund', async () => {
            try {
              await request(path, 'POST', { action: 'refund', checkoutId: order.id, amountUsd: Number(amount.value), reason: reason.value, refundTo: to.value, note: note.value, endsAccess: ends.checked, requestId });
              await open(order.id);
            } catch (error) { fail(error); }
          }));
        }
      }
      root.append(status);
      focusHeading(root);
    }

    list(filter === 'all').catch(fail);
  },
};
