// Switching this default restores the classic homepage without reverting API,
// legal, or consent changes. Both layouts keep the real application routes.
export const DEFAULT_LANDING = 'editorial';

export function useEditorialLanding(search, defaultVariant = DEFAULT_LANDING) {
  const classic = new URLSearchParams(search).get('classic');
  if (classic === '1') return false;
  if (classic === '0') return true;
  return defaultVariant === 'editorial';
}
