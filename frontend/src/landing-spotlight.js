// Shared by the classic cards and the editorial product illustrations.
export function paintLandingSpotlight(event) {
  if (event.pointerType !== 'mouse') return;
  const tile = event.target.closest?.('[data-spot]');
  if (!tile) return;
  const rect = tile.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = (event.clientX - rect.left) * tile.offsetWidth / rect.width;
  const y = (event.clientY - rect.top) * tile.offsetHeight / rect.height;
  tile.style.setProperty('--mx', x + 'px');
  tile.style.setProperty('--my', y + 'px');
}
