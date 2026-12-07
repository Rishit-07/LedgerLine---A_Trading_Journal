// The same page finder is available on Dashboard, Journal, and the rest of the workspace.
const aliases = {
  '/dashboard': 'home overview',
  '/journal': 'log trade notebook notes',
  '/history': 'trades past trades review csv',
  '/calendar': 'daily results pnl profit loss',
  '/reports': 'performance summary ai review',
  '/sizing': 'position size sequence kelly',
  '/subscriptions': 'billing plan payment invoice',
  '/settings': 'account preferences broker metatrader mt5',
  '/clubs': 'community groups discussions',
  '/messages': 'chat conversations inbox',
  '/people': 'traders find friends',
  '/mentorship': 'coaching mentor student',
  '/notifications': 'alerts updates',
};

const words = value => value.toLowerCase().trim().split(/\s+/).filter(Boolean);
const normalize = value => words(value).join(' ');

export function rankWorkspacePages(pages, value) {
  const query = normalize(value);
  if (!query) return pages;
  const terms = words(query);
  return pages.map(page => {
    const label = normalize(page.label);
    const supplement = words(aliases[page.path] ?? '');
    if (label === query) return {page, score: 0};
    if (label.startsWith(query)) return {page, score: 1};
    if (label.includes(query)) return {page, score: 2};
    if (terms.every(term => label.includes(term))) return {page, score: 3};
    if (terms.every(term => label.includes(term) || supplement.some(word=>word.startsWith(term)))) return {page, score: 4};
    return {page, score: Infinity};
  }).filter(({score})=>Number.isFinite(score)).sort((a,b)=>a.score-b.score).map(({page})=>page);
}

export function bindWorkspaceSearch(page, signal) {
  const dialog = page.querySelector('[data-search-dialog]');
  const trigger = page.querySelector('[data-dash-jump]');
  const input = dialog.querySelector('[data-search-links]');
  const results = dialog.querySelector('[data-search-results]');
  const empty = document.createElement('p');
  empty.className = 'dash-search-empty dash-muted';
  empty.setAttribute('role', 'status');
  results.after(empty);
  function render() {
    const links = [...page.querySelectorAll('.dash-navigation a[href], .dash-account-popover a[href], [data-workspace-streak][href]')];
    const unique = new Map();
    for (const link of links) if (!unique.has(link.href)) unique.set(link.href, {
      href: link.href, path: link.pathname, label: link.dataset.searchLabel ?? link.textContent.trim(),
    });
    const matches = rankWorkspacePages([...unique.values()], input.value);
    results.replaceChildren(...matches.map(({href,label})=>{
      const result = document.createElement('a');
      result.className = 'n-out';
      result.href = href;
      result.textContent = label;
      if (href === location.href) {
        result.setAttribute('aria-current','page');
        result.addEventListener('click', event=>{
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          dialog.close();
        });
      }
      return result;
    }));
    empty.textContent = matches.length ? '' : 'No matching pages. Try a shorter search or a term like Billing or MT5.';
  }
  function open() {
    input.value = '';
    render();
    dialog.showModal();
    input.focus();
  }
  trigger.addEventListener('click', open);
  dialog.querySelector('[data-close-jump]').addEventListener('click', ()=>dialog.close());
  input.addEventListener('input', render);
  dialog.addEventListener('keydown', event=>{
    const links = [...results.querySelectorAll('a')];
    if (!links.length) return;
    if (event.key === 'Enter' && event.target === input && !event.isComposing) {
      event.preventDefault();
      links[0].click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const active = links.indexOf(event.target);
      if (event.target !== input && active === -1) return;
      event.preventDefault();
      if (event.key === 'ArrowDown') (links[active + 1] ?? input).focus();
      else (active === -1 ? links.at(-1) : links[active - 1] ?? input).focus();
    }
  });
  function onShortcut(event) {
    if (!page.isConnected) {
      document.removeEventListener('keydown', onShortcut);
      return;
    }
    if (event.defaultPrevented || event.altKey || !(event.metaKey || event.ctrlKey)
      || event.key.toLowerCase() !== 'k' || page.querySelector('dialog[open]')) return;
    event.preventDefault();
    open();
  }
  document.addEventListener('keydown', onShortcut, {signal});
}
