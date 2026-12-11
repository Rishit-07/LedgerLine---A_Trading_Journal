/* Pure date helpers for the month view and the "live now" labels. No DOM, so they can be tested directly. */

const pad = (n) => String(n).padStart(2, '0');
export const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** Six weeks of days for one month. `firstDay` is 1 for Monday through 7 for Sunday, like Intl's weekInfo. */
export function monthGrid(year, month, firstDay = 1) {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() || 7) - firstDay;
  const start = new Date(Date.UTC(year, month, 1 - ((lead + 7) % 7)));
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const day = new Date(+start + (w * 7 + d) * 864e5);
    return { key: keyOf(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()), day: day.getUTCDate(), inMonth: day.getUTCMonth() === month };
  }));
}

export const shiftMonth = ({ year, month }, by) => { const d = new Date(Date.UTC(year, month + by, 1)); return { year: d.getUTCFullYear(), month: d.getUTCMonth() }; };

/** Where an event stands against the clock: now, soon (within a day), or nothing worth saying. */
export function timeState(e, now = Date.now()) {
  const start = Date.parse(e.startsAt), end = Date.parse(e.endsAt);
  if (e.status === 'cancelled') return null;
  if (now >= start && now < end) return { kind: 'live', text: 'Live now' };
  const ahead = start - now;
  if (ahead <= 0 || ahead > 864e5) return null;
  const mins = Math.max(1, Math.round(ahead / 6e4));
  return { kind: 'soon', text: mins < 60 ? `Starts in ${mins} min` : `Starts in ${Math.round(mins / 60)} h` };
}
