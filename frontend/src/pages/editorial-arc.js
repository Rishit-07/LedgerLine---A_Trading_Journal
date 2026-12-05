// Poses vary continuously with native page scroll. The index is only for
// the accessible tab panel; the card faces use the full fractional pose.
export function workflowArcProgress(top, navBottom, height) {
  const room = Math.max(1, height - navBottom);
  const initial = navBottom + room * .94;
  const settled = navBottom + room * .19;
  return 2 * Math.max(0, Math.min(1, (initial - top) / (initial - settled)));
}

// Measure the stationary wrapper, not the sticky stage or its moving cards.
export function workflowScrollProgress(top, navBottom, travel) {
  return 2 * Math.max(0, Math.min(1, (navBottom - top) / Math.max(1, travel)));
}

export function workflowCardPose(index, progress) {
  const offset = Math.max(-2, Math.min(2, index - progress));
  const distance = Math.abs(offset);
  const angle = Math.tanh(offset * .9);
  const light = Math.max(0, 1 - distance) ** 1.4;
  return {
    x: angle * 41.5, // percent of the stage, not of the card
    yaw: -angle * 45,
    roll: -angle * 3.2,
    height: distance ** 1.35 * 13 - light * 9,
    depth: 37 - distance * 63,
    scale: 1.02 - distance * .112,
    light,
    layer: 10 - Math.round(distance * 4),
  };
}
