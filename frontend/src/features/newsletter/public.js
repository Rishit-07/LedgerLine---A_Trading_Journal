import { mountPage } from '../../pages/shared.js';
import { node } from '../../pages/workspace-ui.js';
import './newsletter.css';

const el = (tag, className, text) => node(tag, text ?? '', className);
const api = async (url, options) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
};
const post = (url, body) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const FREQ = { weekly: 'weekly', weekdays: 'on weekdays', monthly: 'monthly' };

export function renderNewsletterPublic(landing, path) {
  const page = mountPage(landing, '<div class="n-root nl-public"><header><a href="/">Ledgerline</a><a href="/notifications#newsletter">Newsletter settings</a></header><main data-main aria-live="polite"></main></div>');
  const main = page.querySelector('[data-main]');
  const params = new URLSearchParams(location.search);
  const token = params.get('token') ?? '';
  const message = (title, text) => { document.title = title + ' | Ledgerline'; const card = el('section', 'n-out ws-card nl-card'); card.append(el('h1', '', title), el('p', '', text)); main.replaceChildren(card); return card; };
  const home = (card) => { const a = el('a', 'btn btn-primary', 'Back to Ledgerline'); a.href = '/'; card.append(a); };

  if (path === '/newsletter/confirm') {
    // Link scanners can load and execute the page, so wait for a click before consenting.
    const card = message('Confirm your subscription', 'Confirm to start receiving the Ledgerline newsletter.');
    const confirm = el('button', 'btn btn-primary', 'Confirm subscription');
    confirm.type = 'button';
    const status = el('p', 'nl-status'); status.setAttribute('role', 'status');
    card.append(confirm, status);
    confirm.addEventListener('click', async () => {
      confirm.disabled = true; status.textContent = 'Confirming…';
      try {
        const r = await post('/api/newsletter/confirm', { token });
        home(message('You are subscribed', `You will get ${r.topics.join(', ')} ${FREQ[r.frequency] ?? ''}. Every email has an unsubscribe link.`));
      } catch (error) { status.textContent = error.message; confirm.disabled = false; confirm.focus({ preventScroll: true }); }
    });
  } else if (path === '/newsletter/manage') {
    const url = '/api/newsletter/manage?token=' + encodeURIComponent(token);
    const show = (sub) => {
      const card = message(params.get('unsubscribe') === '1' ? 'Unsubscribe from Ledgerline' : 'Newsletter preferences', sub.status === 'subscribed' ? `${sub.email} gets ${sub.topics.join(', ')} ${FREQ[sub.frequency] ?? ''}.` : `${sub.email} is ${sub.status}.`);
      if (sub.status === 'subscribed') {
        const row = el('div', 'btn-row'); const stop = el('button', 'btn btn-primary', 'Unsubscribe'); stop.type = 'button';
        const status = el('p', 'nl-status'); status.setAttribute('role', 'status');
        stop.addEventListener('click', async () => {
          stop.disabled = true; status.textContent = 'Unsubscribing…';
          try { await post(url, { action: 'unsubscribe' }); home(message('You are unsubscribed', 'We will not email you again.')); }
          catch (error) { status.textContent = error.message; stop.disabled = false; stop.focus({ preventScroll: true }); }
        });
        row.append(stop); card.append(row, status);
      } else home(card);
    };
    api(url).then(show).catch((e) => home(message('Link problem', e.message)));
  } else {
    const slug = decodeURIComponent(path.replace('/newsletter/', ''));
    message('Loading', '');
    api('/api/newsletter/issues?slug=' + encodeURIComponent(slug)).then((issue) => {
      document.title = issue.title + ' | Ledgerline';
      const article = el('article', 'n-out ws-card nl-card nl-rise');
      article.append(el('small', '', `Issue #${issue.number}`), el('h1', '', issue.title));
      const body = el('div'); body.innerHTML = issue.html; // server-rendered from escaped markdown
      article.append(body, el('p', '', issue.promise));
      const join = el('a', 'btn btn-primary', 'Get this by email'); join.href = '/notifications#newsletter'; article.append(join);
      main.replaceChildren(article);
    }).catch((e) => home(message('Not found', e.message)));
  }
  return page;
}
