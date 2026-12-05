// Keep both original layouts reviewable while the homepage uses the notebook
// hero with the classic page below it.
export const DEFAULT_LANDING = 'notebook';

export function resolveLandingVariant(search, defaultVariant = DEFAULT_LANDING) {
  const classic = new URLSearchParams(search).get('classic');
  if (classic === '1') return 'classic';
  if (classic === '0') return 'editorial';
  return defaultVariant;
}
