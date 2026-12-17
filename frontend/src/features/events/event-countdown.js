/* "Starts in 3 h 10 min", "Live now". Pure, so it can be tested. */
export function countdownText(startsAt, endsAt, now = Date.now()) {
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  if (!Number.isFinite(start)) return '';
  if (Number.isFinite(end) && now >= end) return '';
  if (now >= start) return 'Live now';
  const mins = Math.ceil((start - now) / 60_000);
  if (mins <= 1) return 'Starting now';
  if (mins < 60) return `Starts in ${mins} min`;
  const hours = Math.floor(mins / 60), rest = mins % 60;
  if (hours < 24) return `Starts in ${hours} h${rest ? ` ${rest} min` : ''}`;
  const days = Math.floor(hours / 24), h = hours % 24;
  return `Starts in ${days} ${days === 1 ? 'day' : 'days'}${days < 3 && h ? ` ${h} h` : ''}`;
}
