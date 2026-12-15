// Treat scheduled closures and completed days separately from days that need action.
export const isStreakDayPending = state => Boolean(state?.today)
  && state.todayCounted === false && state.marketClosedToday === false;

export function pendingStreakCopy(state) {
  if (!isStreakDayPending(state)) return '';
  return state.current > 0
    ? 'Journal a trade today to keep your streak alive.'
    : 'Journal a trade today to start your streak.';
}
