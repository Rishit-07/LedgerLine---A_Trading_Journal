// Poses vary continuously with native page scroll. The index is only for
// the accessible tab panel; the card faces use the full fractional pose.
export function workflowArcProgress(top, navBottom, height) {
  const room = Math.max(1, height - navBottom);
  const initial = navBottom + room * .94;
  const settled = navBottom + room * .19;
  return 2 * Math.max(0, Math.min(1, (initial - top) / (initial - settled)));
}

export function workflowCardPose(index, progress) {
  const offset = index - progress;
  const distance = Math.min(2, Math.abs(offset));
  return {
    yaw: -offset * 30 / (1 + distance * .41),
    height: distance * distance * 7,
    depth: 16 - distance * 19,
    scale: 1 - distance * .055
  };
}
