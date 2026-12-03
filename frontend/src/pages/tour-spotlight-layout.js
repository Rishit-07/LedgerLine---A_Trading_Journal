const padding = 7;
export const margin = 12;
const gap = 12;
const clamp = (n, min, max) => Math.min(Math.max(n, min), Math.max(min, max));

export function placeSpotlight(rect, viewport, panel, narrow) {
  const { width, height, left = 0, top = 0 } = viewport;
  const right = left + width, bottom = top + height;
  const visible = rect && rect.right > left && rect.left < right && rect.bottom > top && rect.top < bottom;
  const hole = visible ? {
    left: Math.max(left + 2, rect.left - padding),
    top: Math.max(top + 2, rect.top - padding),
    right: Math.min(right - 2, rect.right + padding),
    bottom: Math.min(bottom - 2, rect.bottom + padding),
  } : null;
  const rightEdge = right - margin - panel.width;
  const fallback = { hole, x: Math.max(left + margin, rightEdge), y: Math.max(top + margin, bottom - margin - panel.height) };
  if (!hole || hole.right <= hole.left || hole.bottom <= hole.top) return { ...fallback, hole: null };
  const low = top + margin, high = bottom - margin - panel.height;
  const x = clamp((hole.left + hole.right - panel.width) / 2, left + margin, rightEdge);
  const y = clamp(hole.top, low, high);
  if (!narrow && hole.right + gap <= rightEdge) return { hole, x: hole.right + gap, y };
  if (!narrow && hole.left - gap - panel.width >= left + margin) return { hole, x: hole.left - gap - panel.width, y };
  if (hole.bottom + gap <= high) return { hole, x, y: hole.bottom + gap };
  if (hole.top - gap - panel.height >= low) return { hole, x, y: hole.top - gap - panel.height };
  // Avoid obscuring the focal point when the layout is too short to fit the full card.
  const above = hole.top - gap - low;
  const below = bottom - margin - hole.bottom - gap;
  if (Math.max(above, below) < 100) return { ...fallback, hole: null };
  return { hole, x, y: above > below ? low : hole.bottom + gap, maxHeight: Math.max(above, below) };
}
