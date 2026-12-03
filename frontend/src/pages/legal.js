import markup from './legal.html?raw';
import { legalDocuments } from './legal-copy.js';
import { bindPageTheme, mountPage } from './shared.js';
import './legal.css';

export function renderLegal(landing) {
  const page = mountPage(landing, markup);
  bindPageTheme(page);
  const tabs = page.querySelector('.legal-tabs');
  const toc = page.querySelector('.legal-toc ol');
  const article = page.querySelector('.legal-article');
  const links = [...tabs.querySelectorAll('a')];
  const summary = page.querySelector('[data-legal-summary]');
  const summaries = {
    privacy: 'What we collect, how we use it, and how to manage your data.',
    terms: 'How accounts, subscriptions, and community rules work.',
    cookies: 'What Ledgerline stores on this device and how to change your choices.',
  };
  const titles = page.querySelectorAll('[data-legal-title]');
  const notice = 'Questions about this document? Email ledgerline.team@gmail.com or use the support form. Adapted in part from the CC0 templates by General Legal, PC.';
  let activeDocument;

  function setDocument() {
    const path = location.pathname.replace(/\/$/, '');
    const key = path === '/terms' ? 'terms' : path === '/cookies' ? 'cookies' : 'privacy';
    const tab = ['privacy', 'terms', 'cookies'].indexOf(key);
    if (key === activeDocument) return;
    activeDocument = key;
    const { title, sections } = legalDocuments[key];
    document.title = title + ' — Ledgerline';
    titles.forEach((element) => {
      element.textContent = title;
    });
    summary.textContent = summaries[key];
    tabs.style.setProperty('--tab', tab);
    links.forEach((link, index) => {
      if (index === tab) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const items = [];
    const cards = sections.map(([heading, copy], index) => {
      const number = String(index + 1).padStart(2, '0');
      const id = 'clause-' + (index + 1);
      const item = document.createElement('li');
      const link = document.createElement('a');
      const tocNumber = document.createElement('span');
      tocNumber.className = 'n-mono';
      tocNumber.textContent = number;
      link.href = '#' + id;
      link.append(tocNumber, ' ', heading);
      item.append(link);
      items.push(item);
      const card = document.createElement('section');
      card.className = 'legal-card n-out';
      card.id = id;
      card.style.setProperty('--delay', Math.min(index, 7) * 45 + 'ms');
      const subtitle = document.createElement('h2');
      const indexBadge = document.createElement('span');
      indexBadge.className = 'n-in n-mono';
      indexBadge.textContent = number;
      subtitle.append(indexBadge, heading);
      const paragraphs = copy.split('\n').map((line) => { const p = document.createElement('p'); p.textContent = line; return p; });
      card.append(subtitle, ...paragraphs);
      return card;
    });
    const contact = document.createElement('p');
    contact.className = 'legal-contact n-in';
    contact.textContent = notice + ' ';
    const help = document.createElement('a');
    help.href = '/support#contact';
    help.textContent = key === 'terms' ? 'Contact support about a subscription' : 'Submit a data request or grievance';
    contact.append(help);
    toc.replaceChildren(...items);
    article.replaceChildren(...cards, contact);
  }

  setDocument();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  links.forEach((link) =>
    link.addEventListener('click', (event) => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (link.getAttribute('aria-current') === 'page') return;
      history.pushState(null, '', link.pathname);
      setDocument();
      page.querySelector('[data-legal-title]')?.focus({ preventScroll: true });
      scrollTo({ top: 0, behavior: 'instant' });
    }),
  );
  addEventListener('popstate', setDocument);
  page.querySelector('[data-print]').addEventListener('click', () => print());
  return page;
}
