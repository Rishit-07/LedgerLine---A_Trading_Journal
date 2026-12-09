import { renderSkeletonLayout, routeSkeleton, skeletonHeading } from './skeleton-layouts.js';

export { routeSkeleton };

/** Decorative placeholders are ignored by AT; the caller owns the live status text. */
export function skeleton(kind, { heading = false } = {}) {
  const root = document.createElement('div');
  root.className = 'skel-section skel-layout';
  root.setAttribute('aria-hidden', 'true');
  root.dataset.skeleton = kind;
  root.innerHTML = (heading ? skeletonHeading() : '') + renderSkeletonLayout(kind);
  return root;
}

/** Show a skeleton after the status and return an idempotent cleanup. */
export function showSkeleton(anchor, kind) {
  const node = skeleton(kind);
  anchor.after(node);
  return () => node.remove();
}
