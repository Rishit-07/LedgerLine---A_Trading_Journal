/* Per-page search and sharing details for the public pages. The shell ships one description; each public page replaces it,
   and every page declares its own address (canonical) so search engines do not treat variants as separate pages. */
const pages = {
  '/': ['Ledgerline — Trading Journal & Process Score', 'Ledgerline is a trading journal that scores your process, not your profit. Plan, log and review each trade against your own rules.'],
  '/about': ['About Ledgerline', 'Why Ledgerline scores how you trade instead of what you make, and how the journal, sizing lab and reviews fit together.'],
  '/support': ['Help center — Ledgerline', 'Answers about Ledgerline, plus a form to open a support ticket and follow it until it is resolved.'],
  '/terms': ['Terms of use — Ledgerline', 'The terms for using Ledgerline.'],
  '/privacy': ['Privacy — Ledgerline', 'What Ledgerline collects, why, and the controls you have over your data.'],
  '/cookies': ['Cookies — Ledgerline', 'Which cookies and local storage Ledgerline uses and why.'],
};
const set = (selector, make, attribute, value) => {
  let el = document.head.querySelector(selector);
  if (!el) { el = make(); document.head.append(el); }
  el.setAttribute(attribute, value);
};
export function applySeo(path) {
  const entry = pages[path];
  if (!entry) return;
  const [title, description] = entry;
  const url = location.origin + (path === '/' ? '/' : path);
  const meta = (name, key = 'name') => () => Object.assign(document.createElement('meta'), { [key]: name });
  set('meta[name=description]', meta('description'), 'content', description);
  set('meta[property="og:title"]', () => { const m = document.createElement('meta'); m.setAttribute('property', 'og:title'); return m; }, 'content', title);
  set('meta[property="og:description"]', () => { const m = document.createElement('meta'); m.setAttribute('property', 'og:description'); return m; }, 'content', description);
  set('meta[property="og:url"]', () => { const m = document.createElement('meta'); m.setAttribute('property', 'og:url'); return m; }, 'content', url);
  set('link[rel=canonical]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }), 'href', url);
}
