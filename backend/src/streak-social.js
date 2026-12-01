import { shiftDay, mondayOf } from './streak-logic.js';

const KEPT = new Set(['trade', 'review']);

/** What a friend pair shares. Only whether each person kept their rules on a day: never trades, results or notes. */
export function pairStats(mineRows, theirRows, today) {
  const split = (rows) => ({ kept: new Set(rows.filter((r) => KEPT.has(r.kind)).map((r) => r.day)), rest: new Set(rows.filter((r) => r.kind === 'rest').map((r) => r.day)) });
  const a = split(mineRows), b = split(theirRows);
  const both = (day) => a.kept.has(day) && b.kept.has(day);
  let day = both(today) ? today : shiftDay(today, -1), shared = 0;
  for (let i = 0; i < 400; i++, day = shiftDay(day, -1)) {
    if (both(day)) shared++;
    else if ((a.rest.has(day) || b.rest.has(day)) && (a.kept.has(day) || a.rest.has(day)) && (b.kept.has(day) || b.rest.has(day))) continue;   // a rest day pauses the streak for both
    else break;
  }
  const week = mondayOf(today), month = today.slice(0, 7);
  const count = (set, from) => [...set].filter((d) => d >= from && d <= today).length;
  return {
    shared, mineToday: a.kept.has(today), theirsToday: b.kept.has(today),
    week: { mine: count(a.kept, week), theirs: count(b.kept, week) },
    month: { mine: count(a.kept, month + '-01'), theirs: count(b.kept, month + '-01') },
  };
}

/** The day-by-day strip for a battle: true kept, false missed, null still to come. */
export function battleStrip(rows, start, length, today) {
  const kept = new Set(rows.filter((r) => KEPT.has(r.kind)).map((r) => r.day));
  return Array.from({ length }, (_, i) => { const day = shiftDay(start, i); return kept.has(day) ? true : day <= today ? (day === today ? null : false) : null; });
}
