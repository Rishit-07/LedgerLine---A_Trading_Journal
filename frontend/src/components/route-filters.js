// Route filters expose an ordinary disclosure. The icon is decorative and the
// controls inside keep their visible labels and native keyboard behaviour.
export const routeFilterIcon = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/></svg>';

export function routeFilterTrigger() {
  return '<summary class="btn btn-secondary route-filter-trigger" data-no-icon>' + routeFilterIcon + '<span class="route-filter-count" aria-hidden="true" hidden></span></summary>';
}

export function filterTriggerLabel(name, count, selection) {
  return [name, count > 0 ? count + ' active' : '', selection].filter(Boolean).join(', ');
}

export function bindRouteFilter(details, name, selectionNode) {
  const trigger = details.querySelector('summary');
  const badge = details.querySelector('.route-filter-count');
  const close = (restore = false) => {
    if (!details.open) return;
    const focused = details.contains(details.ownerDocument.activeElement);
    details.open = false;
    if (restore && focused) trigger.focus({ preventScroll: true });
  };
  details.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !details.open) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });
  const set = ({ count = 0, selection = '' } = {}) => {
    const label = filterTriggerLabel(name, count, selection);
    trigger.setAttribute('aria-label', label);
    trigger.title = label;
    badge.hidden = count < 1;
    badge.textContent = count > 0 ? String(count) : '';
    trigger.toggleAttribute('data-filter-active', count > 0);
    if (selectionNode && selectionNode.textContent !== selection) selectionNode.textContent = selection;
  };
  set();
  return { trigger, close, set };
}

export function createRouteFilter(name, { doc = document, selectionNode } = {}) {
  const details = doc.createElement('details');
  details.className = 'route-filter';
  details.innerHTML = routeFilterTrigger() + '<div class="route-filter-panel"></div>';
  const panel = details.lastElementChild;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', name);
  return { details, panel, ...bindRouteFilter(details, name, selectionNode) };
}
