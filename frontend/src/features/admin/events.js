import { node, button } from '../../pages/workspace-ui.js';
import { reportAccessControls } from './report-access.js';
import { chips, pill, when } from './ui.js';
import { eventReportCategories } from '../events/report-labels.js';
import './events.css';

const endpoint = '/api/events?scope=moderation';
const labels = new Map(eventReportCategories);
const statuses = [['open','Open'], ['resolved','Resolved'], ['dismissed','Dismissed']];
const statusName = new Map(statuses);
const actionText = {
  exclude: 'Removed the event from discovery.',
  restore: 'Restored the event to discovery.',
  dismiss: 'Report dismissed.',
  resolve: 'Report marked resolved.',
  reopen: 'Report reopened for review.',
  account_suspend: 'Host access suspended.',
  account_ban: 'Host access banned.',
  account_revoke: 'Report restriction lifted.',
};

export const eventAdminPage = {
  title: 'Event reports',
  description: 'Review safety reports and manage where reported events appear.',
  endpoint,
  content: '<section class="ad-card" data-event-admin><h2 tabindex="-1">Review queue</h2><p class="ad-sub">Reports are private. Removing an event from discovery does not cancel it or invalidate tickets.</p><div data-event-report-filters></div><div data-event-report-list></div></section>',
  bind(root, { data, request, status }) {
    const section = root.querySelector('[data-event-admin]');
    const filters = section.querySelector('[data-event-report-filters]');
    const list = section.querySelector('[data-event-report-list]');
    let filter = 'open', busy = false;
    function paint() {
      filters.replaceChildren(chips(statuses, filter, (value) => refresh(value, null, 'filter:' + value)));
      list.replaceChildren();
      if (!data.reports.length) list.append(node('p', 'No ' + statusName.get(filter).toLowerCase() + ' event reports on this page.', 'ad-sub'));
      for (const report of data.reports) {
        const card = node('article', '', 'ad-event-report');
        const title = node('h3', report.title);
        const meta = node('div', '', 'ad-bar');
        meta.append(pill(labels.get(report.category) ?? 'Other'), node('small', when(report.createdAt)));
        const actions = node('div', '', 'ad-bar');
        const decide = (label, action) => {
          const control = button(label, () => change(report, action));
          control.dataset.adFocus = report.id + ':' + action;
          actions.append(control);
        };
        if (!report.eventExists) meta.append(pill('Event deleted'));
        else if (report.excludedFromDiscovery) meta.append(pill('Removed from discovery'));
        if (report.publicSlug && /^[a-z0-9][a-z0-9-]{2,79}$/.test(report.publicSlug)) {
          const open = node('a', 'View public event', 'btn btn-secondary');
          open.href = '/e/' + encodeURIComponent(report.publicSlug);
          actions.append(open);
        }
        if (report.status === 'open') {
          decide('Dismiss report', 'dismiss');
          decide('Mark resolved', 'resolve');
        } else decide('Reopen report', 'reopen');
        if (report.hostId) {
          const account = node('a', 'Review host account access', 'btn btn-secondary');
          account.href = '/admin/users?' + new URLSearchParams({ uid: report.hostId, reportSource: 'events' });
          actions.append(account);
        }
        if (report.eventExists) decide(report.excludedFromDiscovery ? 'Restore to discovery' : 'Remove from discovery', report.excludedFromDiscovery ? 'restore' : 'exclude');
        card.append(title, meta, ...(report.reason ? [node('p', report.reason, 'ad-event-report-reason')] : []), actions);
        if (report.hostId) card.append(reportAccessControls((body, ask) => change(report, body.action, body, ask)));
        list.append(card);
      }
      const pagination = node('div', '', 'ad-bar');
      if (data.pageCursor) pagination.append(button('First page', () => refresh(filter, null)));
      if (data.before) pagination.append(button('Next page', () => refresh(filter, data.before)));
      if (pagination.childElementCount) list.append(pagination);
    }
    const lock = (value) => {
      busy = value;
      section.setAttribute('aria-busy', String(value));
      for (const control of section.querySelectorAll('button')) control.disabled = value;
    };
    function focus(key) {
      const match = [...section.querySelectorAll('[data-ad-focus]')].find((el) => el.dataset.adFocus === key);
      (match ?? section.querySelector('h2')).focus();
    }
    async function get(next, cursor) {
      return request(endpoint + '&' + new URLSearchParams({ status: next, ...(cursor ? { before: cursor } : {}) }), 'GET');
    }
    async function refresh(next, cursor, key) {
      if (busy) return;
      lock(true); status.textContent = 'Loading reports…';
      try {
        data = { ...await get(next, cursor), pageCursor: cursor }; filter = next; paint();
        status.textContent = '';
      } catch (error) {
        status.textContent = error.message || 'Reports could not load. Try again.';
      } finally { lock(false); focus(key); }
    }
    async function change(report, action, body = {}, ask) {
      if (busy) return;
      if (ask && !confirm(ask)) return;
      if (action === 'exclude' && !confirm('Remove this event from discovery? People with a direct link or ticket can still access it.')) return;
      lock(true); status.textContent = 'Saving decision…';
      let saved = false;
      try {
        await request(endpoint, 'POST', { id: report.id, ...body, action }); saved = true;
        data = await get(filter, null); paint();
        status.textContent = actionText[action];
      } catch (error) {
        if (saved) {
          list.replaceChildren(button('Reload report queue', () => refresh(filter, null)));
          status.textContent = actionText[action] + ' Reload the list to see the updated queue.';
        } else status.textContent = error.message || 'The decision was not saved.';
      } finally { lock(false); focus(action === 'exclude' ? report.id + ':restore' : action === 'restore' ? report.id + ':exclude' : undefined); }
    }
    paint();
  },
};
