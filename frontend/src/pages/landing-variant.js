// Keep both original layouts reviewable while the homepage uses the notebook
// hero with the classic page below it.
export const DEFAULT_LANDING = 'notebook';

export function resolveLandingVariant(search, defaultVariant = DEFAULT_LANDING) {
  const classic = new URLSearchParams(search).get('classic');
  if (classic === '1') return 'classic';
  if (classic === '0') return 'editorial';
  return defaultVariant;
}

// The opening section after the intro. `true` shows the bento hero; set it to `false` to bring back the
// notebook hero exactly as it was. `?book=1` previews the notebook hero without changing this.
export const BENTO_HERO = false;
export const useBentoHero = (search) => new URLSearchParams(search).get('book') === '1' ? false : BENTO_HERO;
