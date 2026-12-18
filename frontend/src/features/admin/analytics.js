// Reviewer-only view of first-party aggregate measurements. No visitor or request records are rendered here.
import { node, button } from '../../pages/workspace-ui.js';
import { field, select, table, when } from './ui.js';

const path = '/api/admin/analytics';
const periods = [[1, 'Today (UTC)'], [7, 'Last 7 days'], [30, 'Last 30 days']];
const orderings = [['requests', 'Most requests'], ['serverErrors', 'Most server errors'], ['p95Ms', 'Slowest p95']];
const numbers = new Intl.NumberFormat('en-IN');
const dateOnly = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const n = value => typeof value === 'number' && Number.isFinite(value) ? numbers.format(value) : 'n/a';
const ms = value => typeof value === 'number' && Number.isFinite(value) ? n(Math.round(value)) + ' ms' : 'n/a';
const dateTime = value => value && Number.isFinite(Date.parse(value)) ? when(value) : 'n/a';
const day = value => value && Number.isFinite(Date.parse(value)) ? dateOnly.format(new Date(value)) : 'n/a';
const statusName = value => ({
  ok: 'Responding', healthy: 'Responding', up: 'Responding', reachable: 'Reachable',
  degraded: 'Degraded', down: 'Unavailable', unavailable: 'Unavailable', error: 'Error',
  unknown: 'Unknown', not_configured: 'Not configured',
})[value] ?? 'Unknown';
const sortDescending = (key, fallbackKey = key) => (a, b) =>
  (b[key] ?? -1) - (a[key] ?? -1) || (b[fallbackKey] ?? -1) - (a[fallbackKey] ?? -1) || a.route.localeCompare(b.route);

function urlFor(days) { return path + '?days=' + days; }
function selectedDays() {
  const raw = Number(new URLSearchParams(location.search).get('days'));
  return periods.some(([value]) => value === raw) ? raw : 7;
}

function measurements(items) {
  const grid = node('div', '', 'ws-stats');
  for (const [label, value, detail] of items) {
    const card = node('div', '', 'n-in ws-stat');
    card.append(node('span', label), node('strong', value), node('small', detail));
    grid.append(card);
  }
  return grid;
}

function panel(title, content) {
  const section = node('section', '', 'ws-stack ad-analytics-panel');
  section.append(node('h3', title), content);
  return section;
}

export const analyticsPage = {
  title: 'Site analytics',
  description: 'First-party page views, API performance and the latest application health check. Reviewer only.',
  endpoint: urlFor(7),
  initialEndpoint: () => urlFor(selectedDays()),
  content: '<section class="n-out ws-card ws-stack ad-analytics" data-admin-analytics></section>',
  bind(page, { data, request }) {
    const root = page.querySelector('[data-admin-analytics]');
    const controls = node('div', '', 'ad-bar ad-analytics-controls');
    const ranges = node('div', '', 'ad-bar');
    const status = node('p', '', 'ad-analytics-status');
    const results = node('div', '', 'ws-stack ad-analytics-results');
    const order = select(orderings, 'requests');
    const rangeButtons = new Map();
    ranges.setAttribute('role', 'group');
    ranges.setAttribute('aria-label', 'Analytics time range');
    status.setAttribute('role', 'status');
    let current = data.windowDays || 7;
    let version = 0;
    let pending = false;
    let requestFailed = false;
    const reload = button('Refresh', () => load(current, false));
    reload.dataset.buttonIcon = 'refresh';
    for (const [days, label] of periods) {
      const b = button(label, () => {
        if (pending || days !== current || requestFailed) void load(days);
      });
      rangeButtons.set(days, b);
      ranges.append(b);
    }
    controls.append(ranges, reload);
    root.replaceChildren(controls, status, results);

    function render() {
      for (const [days, b] of rangeButtons) b.setAttribute('aria-pressed', String(days === current));
      const heading = node('h2', 'Overview');
      const notes = node('p', '', 'ad-analytics-meta');
      const coverage = dateTime(data.collectionStartedAt);
      notes.textContent = coverage === 'n/a'
        ? 'No collection start recorded. Historical traffic was not imported.'
        : 'This API process started collecting on ' + coverage + '. Counters reset when it restarts; earlier traffic was not imported.';
      const health = data.health ?? {};
      const healthDetails = node('p');
      const healthSnapshot = dateTime(health.checkedAt);
      healthDetails.textContent = healthSnapshot === 'n/a'
        ? 'No application health check recorded.'
        : 'App: ' + statusName(health.status) + ' · Database: ' + statusName(health.database) + ' · Checked ' + healthSnapshot;
      const healthPanel = panel('Application health', healthDetails);
      healthPanel.append(node('p', 'This is a point-in-time check from LedgerLine. It does not measure uptime, incidents, or requests that never reached the application.', 'ad-analytics-meta'));

      const totals = data.totals ?? {};
      const noCoverage = coverage === 'n/a' && !totals.pageViews && !totals.apiRequests;
      const firstParty = panel('Traffic and performance',
        noCoverage ? node('p', 'There are no recorded measurements yet. This does not mean that traffic was zero.', 'ws-empty') : measurements([
          ['Page views', n(totals.pageViews), 'Page visits from browsers that opted in. Not unique people.'],
          ['API requests', n(totals.apiRequests), 'Recorded requests that reached the API.'],
          ['Server errors', n(totals.serverErrors), 'Responses with a 5xx status.'],
          ['Client errors', n(totals.clientErrors), 'Responses with a 4xx status.'],
          ['p95 API duration', ms(totals.p95Ms), 'Estimated from latency buckets. The last bucket includes requests of 120 seconds or longer.'],
        ]));
      const firstUtcDay = coverage === 'n/a' ? null : new Date(data.collectionStartedAt).toISOString().slice(0, 10);
      const days = (data.daily ?? []).filter(row => firstUtcDay ? String(row.day).slice(0, 10) >= firstUtcDay : row.pageViews || row.apiRequests || row.serverErrors)
        .sort((a, b) => String(b.day).localeCompare(String(a.day)));
      const activity = panel('Recorded daily activity (UTC)', days.length && !noCoverage
        ? table(['Date (UTC)', 'Page views', 'API requests', 'Server errors'], days.map(d => [day(d.day), n(d.pageViews), n(d.apiRequests), n(d.serverErrors)]))
        : node('p', 'No daily activity recorded in this range.', 'ws-empty'));
      const pageRows = (data.pages ?? []).slice().sort(sortDescending('views'));
      const topPages = panel('Most-viewed pages', pageRows.length
        ? table(['Page', 'Views'], pageRows.map(p => [p.route, n(p.views)]))
        : node('p', 'No page views recorded in this range.', 'ws-empty'));
      const endpointResults = node('div', '', 'ad-analytics-endpoints');
      const endpoints = panel('API endpoints', endpointResults);
      endpoints.insertBefore(field('Rank by', order), endpointResults);
      function paintEndpoints() {
        const items = (data.endpoints ?? []).slice().sort(sortDescending(order.value, 'requests'));
        endpointResults.replaceChildren(items.length
          ? table(['Endpoint', 'Latest status', 'Requests', '5xx', '4xx', 'p95 duration', 'Last seen'], items.map(e =>
            [e.method + ' ' + e.route, n(e.lastStatus), n(e.requests), n(e.serverErrors), n(e.clientErrors), ms(e.p95Ms), dateTime(e.lastSeenAt)]))
          : node('p', 'No API endpoint measurements in this range.', 'ws-empty'));
        order.disabled = items.length < 2;
      }
      order.onchange = paintEndpoints;
      paintEndpoints();
      const footer = node('p', dateTime(data.generatedAt) === 'n/a' ? '' : 'Snapshot generated ' + dateTime(data.generatedAt) + '.', 'ad-analytics-meta');
      const overview = node('a', 'Account and business totals', 'btn btn-secondary'); overview.href = '/admin';
      results.replaceChildren(heading, notes, firstParty, healthPanel, activity, topPages, endpoints, footer, overview);
      if (data.truncated) results.prepend(node('p', 'Some rows are omitted. This snapshot is not a complete export.', 'ws-empty'));
    }

    async function load(days, updateLocation = true) {
      const run = ++version;
      pending = true; requestFailed = false;
      status.textContent = 'Loading analytics…';
      results.setAttribute('aria-busy', 'true');
      try {
        const next = await request(urlFor(days), 'GET');
        if (run !== version) return;
        data = next;
        current = data.windowDays || days;
        if (updateLocation) {
          const url = new URL(location.href);
          url.searchParams.set('days', String(current));
          history.replaceState(history.state, '', url);
        }
        render();
        status.textContent = 'Analytics updated: ' + (periods.find(([value]) => value === current)?.[1] ?? 'selected range') + '.';
      } catch {
        if (run !== version) return;
        requestFailed = true;
        status.textContent = 'Could not update analytics. The last successful snapshot is still shown.';
      } finally {
        if (run === version) { pending = false; results.removeAttribute('aria-busy'); }
      }
    }

    render();
  },
};
