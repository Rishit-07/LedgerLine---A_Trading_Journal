export const PORTFOLIO_BIO_MAX = 1000;
// Keep the same UTF-16 length contract as the existing API. Never discard a
// pasted draft silently; report how much needs to be removed instead.
export function portfolioBioLength(value) {
  const count = value.length;
  const excess = Math.max(0, count - PORTFOLIO_BIO_MAX);
  const message = excess ? 'Keep your bio to 1,000 characters. Remove ' +
    excess.toLocaleString('en-US') + ' more character' + (excess === 1 ? '.' : 's.') : '';
  return { count, excess, message };
}
