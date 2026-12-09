// Native loading="lazy" doesn't delay an authenticated API call for inline images.
export function createViewportLoader(platform = globalThis) {
  const pending = new Map();
  let visibility, removals;

  function forget(node) {
    const load = pending.get(node);
    pending.delete(node);
    visibility?.unobserve(node);
    if (!pending.size) removals?.disconnect();
    return load;
  }

  return function whenNearViewport(node, load) {
    // Callers construct the markup first, then attach it in the same render.
    queueMicrotask(() => {
      if (!node.isConnected) return;
      if (typeof platform.IntersectionObserver !== 'function' || typeof platform.MutationObserver !== 'function') {
        load();
        return;
      }
      visibility ??= new platform.IntersectionObserver(entries => {
        for (const entry of entries) {
          const { target, isIntersecting } = entry;
          if (!target.isConnected) forget(target);
          else if (isIntersecting) forget(target)?.();
        }
      }, { rootMargin: '240px 0px' });
      removals ??= new platform.MutationObserver(() => {
        for (const target of pending.keys()) if (!target.isConnected) forget(target);
      });
      if (!pending.size) removals.observe(node.ownerDocument, { childList: true, subtree: true });
      pending.set(node, load);
      visibility.observe(node);
    });
  };
}
export const whenNearViewport = createViewportLoader();
