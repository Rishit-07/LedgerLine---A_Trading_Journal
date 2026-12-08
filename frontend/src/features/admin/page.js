// Operator home: what needs attention now (most urgent first), a few numbers, and every admin tool. Reviewer only.
import { node } from '../../pages/workspace-ui.js';
import './page.css';
import { countMetric, slideContent } from '../../microinteractions.js';

const number = new Intl.NumberFormat('en-IN');
const levelLabel = { urgent: 'Urgent', normal: 'To do', info: 'For your information' };

function cardList(items, render, size = 6) {
  const wrapper = node('div', '', 'ad-card-section');
  const grid = node('div', '', 'ad-list');
  const controls = node('div', '', 'ad-pager');
  let current = 0;
  function draw(direction = 0) {
    grid.replaceChildren(...items.slice(current * size, (current + 1) * size).map(render));
    if (direction) slideContent(grid, direction);
    const active = controls.contains(document.activeElement) ? document.activeElement.dataset.direction : undefined;
    controls.replaceChildren();
    if (items.length <= size) return;
    const previous = node('button', 'Previous', 'btn btn-secondary');
    previous.dataset.direction = 'previous';
    previous.type = 'button'; previous.disabled = current === 0;
    previous.addEventListener('click', () => { current--; draw(-1); });
    const next = node('button', 'Next', 'btn btn-secondary');
    next.dataset.direction = 'next';
    next.type = 'button'; next.disabled = (current + 1) * size >= items.length;
    next.addEventListener('click', () => { current++; draw(1); });
    const count = node('span', `${current * size + 1}–${Math.min((current + 1) * size, items.length)} of ${items.length}`);
    count.setAttribute('aria-live', 'polite');
    controls.append(previous, count, next);
    if (active) (active === 'previous' && !previous.disabled ? previous : !next.disabled ? next : previous).focus({ preventScroll: true });
  }
  draw(); wrapper.append(grid, controls); return wrapper;
}

function link(title, detail, href, className = 'btn btn-secondary') {
  const item = node('a', '', className + ' ad-link');
  item.href = href;
  item.append(node('strong', title), node('small', detail));
  return item;
}

export const adminPage = {
  title: 'Admin',
  description: 'What needs you now, and every admin tool. Reviewer only.',
  endpoint: '/api/admin',
  content: '<section class="n-out ws-card ws-stack" data-admin-home></section>',
  bind(page, { data, reload }) {
    const root = page.querySelector('[data-admin-home]');
    root.append(node('h2', 'Needs you now'));
    const snapshot = new Intl.DateTimeFormat('en-IN', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date());
    if (!data.attention.length) root.append(node('p', 'No payment, support, mentor or newsletter items need attention. Checked ' + snapshot + '.', 'ws-empty'));
    const list = cardList(data.attention, (item) => {
      const destination = {
        'tickets-urgent': '/admin/tickets?priority=Urgent',
        tickets: '/admin/tickets?status=open&routine=1',
        mentors: '/admin/mentors?status=pending',
        newsletter: '/admin/newsletter?status=scheduled',
      }[item.key] ?? item.href;
      const row = link(item.title, item.detail, destination);
      row.dataset.level = item.level;
      row.prepend(node('span', levelLabel[item.level] ?? '', 'ad-level'));
      return row;
    });
    root.append(list);

    root.append(node('h3', 'Admin tools'));
    const analyticsTool = { title: 'Site analytics', detail: 'Page views, API performance and application health', href: '/admin/analytics' };
    const toolList = data.tools.some(t => t.href === analyticsTool.href) ? data.tools : [...data.tools, analyticsTool];
    const tools = cardList(toolList, (tool) => link(tool.title, tool.detail, tool.href));
    root.append(tools);

    const platformTitle = node('h2', 'Platform overview');
    const s = data.stats;
    const grid = node('div', '', 'ws-stats');
    for (const [label, value, detail] of [
      ['Accounts', s.users, `${s.new_7d} new this week`],
      ['Finished sign-up', s.onboarded, 'Completed the first-run steps'],
      ['Trades logged', s.trades_7d, 'In the last 7 days'],
      ['Paid plans active', s.paid_now, `${s.mentors_now} with a Mentor space`],
      ['MetaTrader connected', s.mt_connected, 'Seen in the last 10 minutes'],
      ['AI reviews', s.ai_runs_month, 'Replay and habit runs this month'],
      ['Newsletter', s.subscribers, 'Confirmed subscribers'],
    ]) {
      const cell = node('div', '', 'n-in ws-stat');
      cell.append(node('span', label), countMetric(node('strong'), number.format(value)), node('small', detail));
      grid.append(cell);
    }
    root.append(platformTitle, grid);
    let checking = false;
    async function refresh() {
      if (document.hidden || checking || !page.isConnected) return;
      checking = true;
      try {
        const latest = await reload();
        if (JSON.stringify(latest) !== JSON.stringify(data)) location.reload();
      } catch { /* Recheck when the tab is next visible. */ }
      finally { checking = false; }
    }
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  },
};
