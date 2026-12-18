// The append-only record of everything done in the admin role.
import { node, button } from '../../pages/workspace-ui.js';
import { when, input, primary, table, chips, pager, rememberListFocus, restoreListFocus } from './ui.js';

const path = '/api/admin-audit';
const SECTIONS = [['', 'All'], ['plans', 'Plans and vouchers'], ['moderation', 'Restrictions'], ['fixes', 'Support fixes'], ['notes', 'Notes'], ['tickets', 'Tickets'], ['mentors', 'Mentors'], ['chat', 'Chat reports'], ['events', 'Events'], ['billing', 'Billing'], ['newsletter', 'Newsletter']];
const RANGES = [['0', 'Any time'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days']];

export const auditPage = {
  title: 'Audit log', description: 'Every action taken in the admin role. Entries cannot be edited or removed.', endpoint: path,
  content: '<section class="n-out ws-card ws-stack" data-admin-audit></section>',
  bind(page, { request }) {
    const root = page.querySelector('[data-admin-audit]');
    const status = node('p'); status.setAttribute('role', 'status');
    const state = { section: '', q: '', page: 1, days: '0', mine: false };
    let generation = 0;
    async function list() {
      const run = ++generation;
      const data = await request(path + '?' + new URLSearchParams({ section: state.section, q: state.q, page: String(state.page), days: state.days, ...(state.mine ? { mine: '1' } : {}) }), 'GET');
      if (run !== generation) return;
      const activeKey = rememberListFocus(root);
      const search = input({ type: 'search', placeholder: 'Target, such as an account id', value: state.q, maxLength: 80 });
      search.setAttribute('aria-label', 'Search the audit log'); search.dataset.adFocus = 'search';
      const go = () => { state.q = search.value.trim(); state.page = 1; list().catch(fail); };
      search.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      const bar = node('div', '', 'ad-bar'); const searchButton = primary('Search', go); searchButton.dataset.adFocus = 'search-submit'; bar.append(search, searchButton);
      const mineToggle = button(state.mine ? 'Showing only my actions' : 'Show only my actions', () => { state.mine = !state.mine; state.page = 1; list().catch(fail); });
      mineToggle.setAttribute('aria-pressed', String(state.mine));
      const target = r => {
        if (!r.action.startsWith('chat_') || !/^\d+$/.test(r.target)) return r.target;
        const a = node('a','Report #'+r.target);
        a.href = '/admin/chat?report='+encodeURIComponent(r.target);
        return a;
      };
      const rows = data.items.map((r) => [when(r.created_at), r.action, target(r), Object.entries(r.detail ?? {}).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') || 'n/a', r.actor_id]);
      root.replaceChildren(chips(SECTIONS.map(([v, l]) => [v, l + ' (' + (data.counts?.[v || 'all'] ?? 0) + ')']), state.section, (v) => { state.section = v; state.page = 1; list().catch(fail); }), chips(RANGES, state.days, (v) => { state.days = v; state.page = 1; list().catch(fail); }), mineToggle, bar,
        rows.length ? table(['When', 'Action', 'Target', 'Detail', 'By'], rows) : node('p', 'Nothing logged yet.', 'ws-empty'),
        pager(data, (n) => { state.page = n; list().catch(fail); }), status);
      status.textContent = `${data.total} matching entries. Page ${data.page} of ${data.pages}.`;
      restoreListFocus(root, activeKey);
    }
    const fail = (e) => { status.textContent = e.message || 'Something went wrong.'; };
    list().catch(fail);
  },
};
