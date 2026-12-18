// Every registered account: search, filter by plan, open one to see it and use the admin controls.
import { node, button } from '../../pages/workspace-ui.js';
import { createRouteFilter } from '../../components/route-filters.js';
import '../../components/route-filters.css';
import './users-filters.css';
import { fixSections } from '../tickets/admin-context.js';
import { when, day, pill, primary, field, input, select, table, cellWith, pager, actionIcon, confirmAccountChange, rememberListFocus, restoreListFocus, focusHeading } from './ui.js';

const restrictionLabel={block:'Community blocked',suspend:'Suspended',ban:'Banned'};
const path = '/api/admin-users';
const usd = (cents) => '$' + (Number(cents) / 100).toFixed(2);

export const usersPage = {
  title: 'Users', description: 'Every account that has registered. Filter by plan and open one for the controls.', endpoint: path,
  content: '<section class="n-out ws-card ws-stack" data-admin-users></section>',
  bind(page, { data, request, uid: signedInUid, onOwnPlanGrant }) {
    const root = page.querySelector('[data-admin-users]');
    const status = node('p'); status.setAttribute('role', 'status');
    const state = { q: new URLSearchParams(location.search).get('q') ?? '', plan: new URLSearchParams(location.search).get('plan') ?? '', page: 1 };
    const fail = (error) => { status.textContent = error.message || 'Something went wrong.'; };

    let generation = 0;
    async function list(useInitial = false) {
      const run = ++generation;
      const result = useInitial ? data : await request(path + '?' + new URLSearchParams({ q: state.q, plan: state.plan, page: String(state.page) }), 'GET');
      if (run !== generation) return;
      data = result;
      const activeKey = rememberListFocus(root);
      const c = data.counts;
      const search = input({ type: 'search', placeholder: 'Name, email or account id', value: state.q, maxLength: 100 });
      search.setAttribute('aria-label', 'Search users'); search.dataset.adFocus = 'search';
      const go = () => { state.q = search.value.trim(); state.page = 1; list().catch(fail); };
      search.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      const bar = node('div', '', 'ad-bar ad-users-search');
      const searchButton = primary('Search', go); searchButton.dataset.adFocus = 'search-submit';
      const planFilter = node('div', '', 'ad-users-plan-filter');
      const activePlan = node('span', '', 'route-filter-selection');
      const disclosure = createRouteFilter('Filter users by plan', { selectionNode: activePlan });
      disclosure.trigger.dataset.adFocus = 'plan-filter';
      const plans = [['', 'All plans', c.all], ['free', 'Free', c.free], ['pro', 'Pro', c.pro], ['mentor', 'Mentor', c.mentor]];
      const selected = plans.find(([value]) => value === state.plan);
      disclosure.set({ count: Number(Boolean(selected?.[0])), selection: selected?.[1] ?? 'All plans' });
      for (const [value, label, count] of plans) {
        const choice = button(label + ' (' + count + ')', () => {
          disclosure.close(true);
          if (state.plan === value) return;
          state.plan = value; state.page = 1;
          list().catch(fail);
        });
        choice.classList.add('route-filter-option');
        choice.setAttribute('aria-pressed', String(value === state.plan));
        disclosure.panel.append(choice);
      }
      planFilter.append(activePlan, disclosure.details);
      bar.append(search, searchButton, planFilter);
      const rows = data.items.map((u) => [
        cellWith(Object.assign(node('button', u.name || '(no name yet)', 'ad-open'), { type: 'button', onclick: () => open(u.uid).catch(fail), id: 'admin-user-' + u.uid }), u.email ?? 'email unavailable'),
        pill(u.plan, u.plan), day(u.createdAt), u.lastSignIn ? day(u.lastSignIn) : 'n/a',
        u.disabled ? pill('Sign-in disabled', 'bad') : Object.hasOwn(restrictionLabel,u.moderationKind) ? pill(restrictionLabel[u.moderationKind], 'bad') : u.onboarded ? pill('Active') : pill('Not set up'),
      ]);
      root.replaceChildren(
        bar, rows.length ? table(['Account', 'Plan', 'Joined', 'Last sign-in', 'Status'], rows) : node('p', 'No accounts match.', 'ws-empty'),
        pager(data, (n) => { state.page = n; list().catch(fail); }), status);
      status.textContent = `${data.total} matching accounts. Page ${data.page} of ${data.pages}.`;
      restoreListFocus(root, activeKey);
    }

    async function open(uid) {
      const run = ++generation;
      const d = await request(path + '?uid=' + encodeURIComponent(uid), 'GET');
      if (run !== generation) return;
      const a = d.account;
      let saving = false;
      const act = async (body, ask) => {
        if (saving) return;
        const panel = document.activeElement?.closest('.ad-panel');
        if (panel) panel.append(status);
        if ('reason' in body && body.reason.trim().length < 5) {
          status.textContent = 'Enter a reason of at least 5 characters before saving.';
          panel?.querySelector('input[placeholder^="Reason"]')?.focus();
          return;
        }
        if (body.action === 'suspend' && (!Number.isInteger(body.days)||body.days<1||body.days>365)) {
          status.textContent='Choose between 1 and 365 whole days.';return;
        }
        if (body.action === 'grant' && (!Number.isInteger(body.days) || body.days < 1 || body.days > 366)) {
          status.textContent = 'Choose between 1 and 366 whole days.';
          return;
        }
        if (ask && !await confirmAccountChange(ask)) return;
        saving = true;
        status.textContent = 'Saving…';
        try {
          await request(path, 'POST', { uid, ...body });
          status.textContent = 'Saved. Refreshing account…';
          try { await open(uid); status.textContent = 'Account updated.'; }
          catch { status.textContent = 'Saved. Reopen this account to see the update.'; }
          if(body.action === 'grant' && uid === signedInUid)onOwnPlanGrant?.();
        } catch (e) { status.textContent = e.message; }
        finally { saving = false; }
      };
      const kv = (pairs) => { const dl = node('dl', '', 'ad-kv'); for (const [k, v] of pairs) dl.append(node('dt', k), node('dd', v ?? 'n/a')); return dl; };

      const account = node('div', '', 'ad-panel'); account.append(node('h3', 'Account'), kv([
        ['Name', a.name], ['Email', a.email], ['Account id', a.uid], ['Joined', when(a.createdAt)], ['Last sign-in', when(a.lastSignIn)],
        ['Email verified', a.verified == null ? 'n/a' : a.verified ? 'Yes' : 'No'], ['Sign-up finished', a.onboarded ? 'Yes' : 'No'], ['Status', a.disabled ? 'Sign-in disabled' : (restrictionLabel[a.moderation?.kind]??'Active')]]));
      const use = node('div', '', 'ad-panel'); use.append(node('h3', 'Usage'), kv([
        ['Trades logged', String(d.stats.trades)], ['Support tickets', String(d.stats.tickets)], ['MetaTrader links', String(d.stats.mt_links)], ['AI runs this month', String(d.stats.ai_runs_month)],
        ['Mentor application', d.mentor ? d.mentor.status : 'None']]));

      const plan = node('div', '', 'ad-panel');
      plan.append(node('h3', 'Plan'), kv([['Current plan', d.plan.plan], ['Pro runs to', d.plan.proUntil ? when(d.plan.proUntil) : 'n/a'], ['Mentor runs to', d.plan.mentorUntil ? when(d.plan.mentorUntil) : (d.plan.plan === 'mentor' ? 'No end date' : 'n/a')]]));
      const which = select([['pro', 'Pro'], ['mentor', 'Mentor']], 'pro'), days = input({ type: 'number', min: 1, max: 366, value: 30 }), why = input({ type: 'text', maxLength: 300, placeholder: 'Reason (kept in the audit log)' });
      const form = node('div', '', 'ad-form');
      form.append(field('Give plan', which), field('Days', days), field('Reason', why),
        primary('Give plan', () => act({ action: 'grant', plan: which.value, days: Number(days.value), reason: why.value }, `Give ${which.value} for ${days.value} days?`)),
        button('End Pro now', () => act({ action: 'end_pro', reason: why.value }, 'End this account’s Pro plan right now, with no grace period? This does not refund anything.')),
        button('End Mentor now', () => act({ action: 'end_mentor', reason: why.value }, 'End this account’s Mentor plan right now, with no grace period? This does not refund anything.')),
        button('End all paid plans', () => act({ action: 'end_plan', reason: why.value }, 'End every paid plan on this account right now, with no grace period? This does not refund anything.')));
      plan.append(form, node('small', 'Giving a plan adds days to whatever is left. Ending one does not refund; use Billing for refunds.'));

      const access = node('div', '', 'ad-panel'); access.append(node('h3', 'Account moderation'));
      const why2 = input({type:'text',maxLength:300,placeholder:'Reason (kept in the audit log)'});
      const duration = input({type:'number',min:1,max:365,value:7});
      access.append(field('Reason',why2));
      if(a.disabled){
        access.append(button('Restore legacy sign-in',()=>act({action:'unsuspend',reason:why2.value},'Restore Firebase sign-in for this account? Any separate app restriction remains.')));
      }
      if(a.moderationAvailable){
        access.append(node('p',a.moderation?restrictionLabel[a.moderation.kind]+(a.moderation.until?' until '+when(a.moderation.until):''):'No app restriction.'),
          button('Block community actions',()=>act({action:'block',reason:why2.value},'Allow private journal access but block community actions until lifted? This replaces any current app restriction.')),
          field('Suspension (days)',duration),
          button('Suspend account',()=>act({action:'suspend',days:Number(duration.value),reason:why2.value},'Lock this account out for '+duration.value+' days? This replaces any current app restriction.')),
          button('Ban account',()=>act({action:'ban',reason:why2.value},'Lock this account out until an admin lifts the ban? Journal data will not be deleted.')));
        if(a.moderation)access.append(button('Lift app restriction',()=>act({action:'restore_access',reason:why2.value},'Lift the current app restriction?')));
      }else access.append(node('small','App moderation controls are not available on this server yet.'));
      access.append(button('Sign out everywhere',()=>act({action:'revoke_sessions',reason:why2.value},'End every open session for this account? They sign in again to continue.')),
        node('small','Restrictions do not delete journal data, change plans, or issue refunds. Reasons are private to admins.'));
      const receipt = async (id) => { try { const r = await request(path + '?receipt=' + encodeURIComponent(id), 'GET'); const link = node('a'); link.download = 'Ledgerline-receipt-LL-' + String(id).padStart(6, '0') + '.pdf'; link.href = 'data:application/pdf;base64,' + r.pdf; link.click(); } catch (e) { status.textContent = e.message; } };
      const orders = node('div', '', 'ad-panel'); orders.append(node('h3', 'Payments and receipts'));
      orders.append(d.orders.length ? table(['Date', 'Plan', 'Months', 'Price', 'State', 'Receipt'], d.orders.map((o) => [day(o.created_at), o.plan ?? 'n/a', String(o.months ?? 'n/a') + (o.discounted ? ' (30% off)' : ''), usd(o.price_usd_cents), o.payment_state, o.invoice_id ? Object.assign(node('button', 'LL-' + String(o.invoice_id).padStart(6, '0'), 'ad-open'), { type: 'button', onclick: () => receipt(o.invoice_id) }) : 'n/a']), 8) : node('p', 'No orders.', 'ws-empty'));
      const billing = node('a', 'Open Billing', 'btn btn-secondary'); billing.href = '/admin/billing'; orders.append(billing);

      const rewards = node('div', '', 'ad-panel'); rewards.append(node('h3', 'Reward vouchers'));
      const why3 = input({ type: 'text', maxLength: 300, placeholder: 'Reason (kept in the audit log)' });
      const state = (v) => v.claimed_at ? 'Claimed, Pro until ' + day(v.pro_until) : new Date(v.expires_at) < new Date() ? 'Expired ' + day(v.expires_at) : 'Open until ' + day(v.expires_at);
      rewards.append(d.vouchers.length ? table(['Earned for', 'Issued', 'State', ''], d.vouchers.map((v) => [v.badge_key.startsWith('admin-') ? 'Given by admin' : v.badge_key, day(v.issued_at), state(v),
        !v.claimed_at ? button('Revoke', () => act({ action: 'revoke_voucher', voucher: v.id, reason: why3.value }, 'Revoke this voucher? The account loses it.')) : ''])) : node('p', 'No vouchers.', 'ws-empty'));
      rewards.append(field('Reason', why3), primary('Give a free Pro month voucher', () => act({ action: 'grant_voucher', reason: why3.value }, 'Give this account a voucher for one month of Pro?')));

      const notes = node('div', '', 'ad-panel'); notes.append(node('h3', 'Private notes'));
      for (const n of d.notes) { const item = node('div', '', 'ad-note'); item.append(node('span', n.body), node('small', when(n.created_at))); notes.append(item); }
      const box = node('textarea', '', 'n-in'); box.maxLength = 1000; box.placeholder = 'Add a note only you can see'; box.setAttribute('aria-label', 'New note');
      notes.append(box, primary('Save note', () => { if (!box.value.trim()) { status.textContent = 'Write the note first.'; return; } act({ action: 'note', body: box.value }); }));

      for (const panel of [account, access]) actionIcon(panel.querySelector('h3'), 'account');
      for (const panel of [plan, orders]) actionIcon(panel.querySelector('h3'), 'billing');
      const endActions = node('div', '', 'ad-end-actions');
      for (const control of form.querySelectorAll('button')) {
        if (control.classList.contains('btn-primary')) actionIcon(control, 'grant');
        else endActions.append(actionIcon(control, 'end'));
      }
      form.append(endActions);
      const fixes = node('div', '', 'ad-panel'); fixes.append(node('h3', 'Support fixes'));
      const sup = d.support ?? {};
      fixes.append(...fixSections({ uid, imports: sup.imports, mtLinks: sup.mtLinks, devices: sup.devices, orders: [],
        otherTickets: (sup.otherTickets ?? []).map(t => ({ ...t, ref: 'LL-' + t.id })) }, 'Support from the account page',
        request, (text) => { status.textContent = text; }, () => open(uid).catch(fail)));
      const history = node('div', '', 'ad-panel'); history.append(node('h3', 'Admin history'));
      if (!(d.history ?? []).length) history.append(node('p', 'No admin action has touched this account.'));
      for (const h of d.history ?? []) history.append(node('p', `${when(h.created_at)} · ${h.action.replace(/_/g, ' ')}${h.detail?.reason ? ' · ' + h.detail.reason : ''}`));
      const grid = node('div', '', 'ad-grid'); grid.append(account, plan, access, orders, use, fixes, history, rewards, notes);
      root.replaceChildren(button('Back to users', () => list().then(() => document.getElementById('admin-user-' + uid)?.focus()).catch(fail)), node('h2', a.name || a.email || a.uid), status, grid);
      focusHeading(root);
    }

    root.append(status);
    const query = new URLSearchParams(location.search);
    const target = query.get('uid');
    if (target) {
      const report = query.get('report');
      const source = query.get('reportSource');
      open(target).then(() => {
        if (!report && source !== 'events') return;
        const back = node('a', 'Back to report queue', 'btn btn-secondary');
        back.href = source === 'events' ? '/admin/events' : '/admin/chat?report=' + encodeURIComponent(report);
        root.prepend(back);
      }).catch(fail);
    } else list(!state.q && !state.plan).catch(fail);
  },
};
