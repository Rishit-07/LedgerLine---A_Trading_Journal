export async function prepareWorkspaceRoute(path, request, { initial = false } = {}) {
  if (path === '/dashboard') {
    const load = () => request('/api/dashboard', 'GET');
    const device = matchMedia('(max-width: 760px)').matches ? 'phone' : 'laptop';
    const layoutRequest = initial ? undefined : request('/api/dashboard-layout?device=' + device, 'GET').catch(() => null);
    // A saved layout should be present in the first frame whenever it is ready with the dashboard.
    const [{ renderDashboard }, data, layout] = await Promise.all([
      import('./dashboard.js'), load(),
      layoutRequest && Promise.race([layoutRequest, new Promise(resolve => setTimeout(resolve, 200))]),
    ]);
    return (previous, options) => ({
      page: renderDashboard(previous, {
        ...options, initial: data, load, widgetLayout: layout, widgetLayoutRequest: layoutRequest,
        save: trade => request('/api/trades', 'POST', trade),
        loadCalendar: () => request('/api/calendar', 'GET'),
        loadCalendarMonth: month => request('/api/calendar/month?month=' + encodeURIComponent(month), 'GET'),
        loadCalendarDay: (day, market) => request('/api/calendar/day?date=' + encodeURIComponent(day) + (market ? '&view=market' : ''), 'GET'),
      }),
      ready: Promise.resolve(),
    });
  }

  if (['/profile','/journal','/badges','/settings'].includes(path)) {
    const { beginStreakPage, profileData } = await import('./streak-pages.js');
    // Keep the old screen visible until the Profile card or Journal is ready to render.
    let prepared;
    if (!initial && path === '/profile') prepared = await profileData(request);
    if (!initial && path === '/journal') prepared = await Promise.all([
      request('/api/streak', 'GET'), request('/api/dashboard', 'GET'), request('/api/streak/journal?', 'GET'),
    ]);
    return (previous, options) => beginStreakPage(previous, { ...options, prepared });
  }

  const { beginWorkspaceRoute, loadWorkspaceScreen, workspaceEndpoint } = await import('./workspace.js');
  const screen = await loadWorkspaceScreen(path);
  let prefetched;
  if (!initial) {
    prefetched = Promise.resolve().then(() => request(workspaceEndpoint(path, screen), 'GET'));
    await Promise.race([prefetched.catch(() => {}), new Promise(resolve => setTimeout(resolve, 140))]);
  }
  return (previous, options) => beginWorkspaceRoute(previous, { ...options, prefetched, screen });
}
