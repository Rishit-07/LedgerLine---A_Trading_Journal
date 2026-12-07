const neutral = 'MT5 sync & import';

export function dashboardMt5Label(status) {
  if (typeof status?.live !== 'boolean' || !Array.isArray(status.links)) return neutral;
  if (!status.live) return 'Import MT5 reports';

  // A paired terminal doesn't need to be online now. Older bridge connections
  // have no pairedAt timestamp; a prior successful check-in also counts.
  const paired = status.links.some(link => typeof link?.platform === 'string' && link.platform.toLowerCase() === 'mt5' &&
    [link.pairedAt, link.lastSeenAt].some(value => typeof value === 'string' && Number.isFinite(Date.parse(value))));
  return paired ? 'Manage MT5 sync & import' : 'Connect MT5 or import';
}

export async function refreshDashboardMt5Shortcut(page, request, signal) {
  const label = page.querySelector('[data-dash-mt5-label]');
  if (!label || !request || signal?.aborted) return;
  try {
    const status = await request('/api/metatrader', 'GET');
    if (page.isConnected && !signal?.aborted) label.textContent = dashboardMt5Label(status);
  } catch {
    // The existing link stays usable with its neutral label if status is unavailable.
  }
}
