const months = 'January February March April May June July August September October November December'.split(' ');
const eastern = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const epochFromParts = (parts) => Date.UTC(parts.year, Number(parts.month) - 1, parts.day, parts.hour, parts.minute);

export function easternReleaseTime(day, clock) {
  const target = Date.parse(day + 'T' + clock + ':00Z');
  if (!Number.isFinite(target)) return null;
  // Resolve the offset at the release instant, including US daylight-saving time.
  let instant = target;
  for (let pass = 0; pass < 3; pass++) {
    const parts = Object.fromEntries(eastern.formatToParts(instant).map(({ type, value }) => [type, value]));
    const difference = target - epochFromParts(parts);
    if (difference === 0) return new Date(instant).toISOString();
    instant += difference;
  }
  return null;
}

const aliases = [
  ['adp', /\badp\b/i, 'ADP National Employment Report', 3],
  ['ism-services', /\bism\b.*(?:non[- ]?manufacturing|services)\b/i, 'ISM Services PMI', 3],
  ['ism-manufacturing', /\bism\b.*\bmanufacturing\b/i, 'ISM Manufacturing PMI', 3],
  ['payrolls', /^(?:employment situation(?: summary)?|(?:u\.?s\.? )?non[- ]?farm payrolls(?: change)?)(?:\s*\([^)]+\))?$/i, 'Employment Situation (Nonfarm Payrolls)', 3],
  ['cpi', /^(?:consumer price index(?: \(cpi\))?|inflation rate)(?:\s+(?:yoy|mom))?$/i, 'Consumer Price Index (CPI)', 3],
  ['ppi', /^(?:producer price index(?: \(ppi\))?|ppi(?: yoy| mom)?)$/i, 'Producer Price Index (PPI)', 3],
  ['income-pce', /^(?:personal income and (?:outlays|the pce deflator)(?: \(pce\))?|pce price index)$/i, 'Personal Income and Outlays (PCE)', 3],
  ['gdp', /^(?:gross domestic product|gdp growth rate)(?:\s+.*)?$/i, 'Gross Domestic Product (GDP)', 3],
  ['claims', /^(?:initial (?:jobless )?claims|initial unemployment claims)$/i, 'Initial Jobless Claims', 2],
  ['retail', /^(?:advance retail sales|retail sales(?: mom| yoy)?)$/i, 'Retail Sales', 3],
  ['jolts', /^(?:jolts(?: job openings)?|job openings)$/i, 'JOLTS Job Openings', 3],
];

function matchRelease(title) {
  // Provider sub-indices are separate releases, not substitutes for the headline PMI.
  if (/\b(prices|employment|new orders|business activity|inventories|supplier deliveries)\b/i.test(title)
    && /^ism\b/i.test(title)) return null;
  if (/\badp\b.*\bweekly\b/i.test(title)) return null;
  return aliases.find(([, pattern]) => pattern.test(title));
}

function calendarText(value) {
  return value.replace(/<[^>]*>/g, ' ').replace(/&(nbsp|amp|quot|apos|#39);/gi, (_, entity) =>
    ({ nbsp: ' ', amp: '&', quot: '"', apos: "'", '#39': "'" })[entity.toLowerCase()]).replace(/\s+/g, ' ').trim();
}

export function nyFedCalendarUrl(month) {
  const [year, number] = month.split('-');
  return 'https://www.newyorkfed.org/research/calendars/i-' + months[Number(number) - 1].slice(0, 3).toLowerCase() + year.slice(-2) + '.html';
}

export function parseNyFedCalendar(html, month) {
  if (html.length > 750_000) throw new Error('Calendar response too large');
  const [year, index] = month.split('-');
  const header = html.match(/class\s*=\s*["'][^"']*\bts-data-table-head\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
  if (!header || calendarText(header[1]) !== months[Number(index) - 1] + ' ' + year) throw new Error('Unexpected New York Fed calendar month');
  const events = [];
  for (const [, rawDay, content] of html.matchAll(/<div\b[^>]*>\s*(\d{1,2})\s*(?:<br\s*\/?>\s*)+<span\b[^>]*\bts-accordion-content\b[^>]*>([\s\S]*?)<\/span>/gi)) {
    const day = month + '-' + rawDay.padStart(2, '0');
    if (!Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) continue;
    const pattern = /<a\b[^>]*>((?:(?!<\/a>)[\s\S])*)<\/a>(?:\s*<(?:br|img)\b[^>]*>)*\s*\(((?:[01]\d|2[0-3]):[0-5]\d)\)/gi;
    for (const [, rawTitle, clock] of content.matchAll(pattern)) {
      const title = calendarText(rawTitle);
      const at = easternReleaseTime(day, clock);
      if (!title || !at) continue;
      const release = matchRelease(title);
      events.push({
        title: release?.[2] ?? title, at, country: 'United States', currency: 'USD', impact: release?.[3] ?? null,
        url: nyFedCalendarUrl(month), source: 'New York Fed', kind: 'economic',
      });
    }
  }
  if (!events.length) throw new Error('No dated releases in New York Fed calendar');
  return events;
}

const within = (a,b,minutes) => Math.abs(Date.parse(a.at) - Date.parse(b.at)) <= minutes * 60_000;
const usd = (e) => e.currency === 'USD' || /^united states(?: of america)?$/i.test(e.country ?? '');
const titleKey = ({title}) => title.toLowerCase().replace(/[^a-z0-9]/g, '');
const family = ({title}) => matchRelease(title)?.[0];

export function mergeEconomicSchedules(trading, bea, published) {
  const covered = new Set();
  const combined = published.map((event) => {
    const id = family(event);
    const candidates = trading.filter(other => usd(other) &&
      ((id && id === family(other)) || titleKey(other) === titleKey(event)));
    const sameRelease = candidates.find(other => within(event, other, 15));
    if (sameRelease) covered.add(sameRelease);
    // These three reports are monthly. A near-day mismatch is normally a schedule correction,
    // not an extra release. Don't attach provider results from the mismatched timestamp.
    if (['adp', 'ism-services', 'ism-manufacturing'].includes(id))
      candidates.filter(other => within(event, other, 36 * 60)).forEach(other => covered.add(other));
    return sameRelease ? {
      ...event, impact: Math.max(event.impact ?? 0, sameRelease.impact ?? 0) || null,
      actual: sameRelease.actual, forecast: sameRelease.forecast, resultsSource: sameRelease.source,
    } : event;
  });
  combined.push(...trading.filter(event => !covered.has(event)));
  for (const event of bea) {
    const id = family(event);
    if (!combined.some(other => usd(other) && within(event,other,15) &&
      ((id && id === family(other)) || titleKey(other) === titleKey(event)))) combined.push(event);
  }
  return combined.sort((a,b) => Date.parse(a.at) - Date.parse(b.at));
}
