// Distance-based entrance: the sheet initially resists, then catches up
// across the last part of the chapter boundary. Only the divider moves.
export function chapterHandoff(top, navBottom, height) {
  const usable = Math.max(height - navBottom, 1);
  const distance = (navBottom + usable * .96 - top) / (usable * .62);
  const t = Math.max(0, Math.min(1, distance));
  return t * t * (3 - 2 * t);
}
