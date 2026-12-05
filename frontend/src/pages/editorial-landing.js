import './editorial-landing.css';
import { chapterMarkup, bindEditorialChapters } from './editorial-chapters.js';

const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>';
const mark = '<svg aria-hidden="true" viewBox="0 0 34 36" fill="none"><path d="M4 4v26h26M11 4v19h19M18 4v12h12" stroke="currentColor" stroke-width="2.6"/></svg>';
const chart = '<svg aria-hidden="true" viewBox="0 0 460 185" preserveAspectRatio="none"><path class="ed-chart-grid" d="M0 25H460M0 70H460M0 115H460M0 160H460M80 0V185M180 0V185M280 0V185M380 0V185"/><path class="ed-chart-area" d="M0 145L47 135 81 146 119 110 157 118 201 78 244 92 286 62 321 71 366 42 407 50 460 20V185H0Z"/><path class="ed-chart-line" d="M0 145L47 135 81 146 119 110 157 118 201 78 244 92 286 62 321 71 366 42 407 50 460 20"/></svg>';

const chapters = [
  { key: 'plan', name: 'Plan', title: 'Define risk before the trade.', copy: 'Keep your setup, invalidation, and loss limit in one place. Make the decision before the market makes it for you.', page: 'Pre-trade checklist', detail: 'Three rules for this setup', entries: [['Define an invalidation point','Ready'],['Size for the planned loss','Ready'],['Check the session loss limit','To do']], href: '/plan', action: 'Explore planning' },
  { key: 'log', name: 'Log', title: 'Write down what actually happened.', copy: 'Log the trade, what you saw, and why you took it. Tag the setup so you can find the pattern later.', page: 'Trade journal', detail: 'Example entry · breakout retest', entries: [['Setup','Breakout retest'],['Plan','Wait for the retest'],['Review note','Exited before the planned level']], href: '/journal', action: 'Explore the journal' },
  { key: 'review', name: 'Review', title: 'Review the trade, not just the result.', copy: 'See which rules you followed and which mistakes repeat. Use that to choose one thing to work on next.', page: 'Process review', detail: 'Example week · rules kept', entries: [['Pre-trade checklist','4 of 5'],['Respected planned risk','5 of 5'],['Reviewed closed trades','3 of 5']], href: '/reports', action: 'Explore reviews' },
];

const header = `<header class="ed-nav">
  <a class="ed-brand" href="/" aria-label="LedgerLine home">${mark}<span>LedgerLine</span></a>
  <nav aria-label="Main navigation"><a href="#tools">Workflow</a><a href="#lp-mf">Tools</a><a href="#clubs">Community</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a></nav>
  <div class="ed-nav-actions"><span class="ed-running-head" aria-hidden="true">The notebook</span><button type="button" class="btn btn-secondary ed-theme" data-action="toggleTheme" data-no-icon>Dark mode</button><a class="btn btn-secondary ed-sign" href="/auth" data-public-account="Dashboard" data-no-icon>Sign in</a></div>
</header>`;

function panel(chapter) {
  const { key, title, copy, page, detail, entries, href, action } = chapter;
  return `<div class="ed-chapter" id="ed-panel-${key}" role="tabpanel" aria-labelledby="ed-tab-${key}" tabindex="0"${key === 'plan' ? '' : ' hidden'}>
    <div class="ed-chapter-copy"><h3>${title}</h3><p>${copy}</p><a class="ed-inline" href="${href}">${action} ${arrow}</a></div>
    <div class="ed-demo">
      <div class="ed-demo-head"><span>${page}</span><small>Sample data</small></div>
      <p>${detail}</p>
      ${key === 'review' ? chart : ''}
      <dl>${entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    </div>
  </div>`;
}

const front = `<section class="ed-hero" id="lp-hero" aria-labelledby="ed-headline">
  <div class="ed-hero-top"><span>THE TRADER’S NOTEBOOK</span><span>VOL. 01 / PROCESS</span></div>
  <div class="ed-stage">
    <h1 id="ed-headline"><span>Trade.</span><span>Review.</span></h1>
    <div class="ed-object" aria-hidden="true"><div class="ed-book">
      <div class="ed-book-pages"></div><div class="ed-book-cover">
        <div class="ed-book-brand">${mark}<span>LedgerLine</span></div>
        <div class="ed-book-title">THE<br>TRADE<br>JOURNAL</div>
        <svg class="ed-book-curve" viewBox="0 0 240 120" fill="none"><path d="M-20 99C36 121 44 29 94 44S151 84 186 46 220 9 261 0M-20 105C36 127 45 38 94 52S151 94 186 54 220 17 261 8M-20 111C36 133 45 45 94 60S151 102 186 62 220 25 261 16M-20 117C36 139 45 52 94 68S151 110 186 70 220 33 261 24" stroke="currentColor" stroke-width=".8"/></svg>
        <div class="ed-book-foot"><span>PROCESS OVER OUTCOME</span><span>01</span></div>
      </div>
    </div></div>
  </div>
  <div class="ed-hero-bottom"><p>A trading journal for the decisions behind every trade.</p><div>
    <a class="btn btn-primary ed-primary" href="/auth" data-account-path="/journal" data-public-account="Open your journal" data-no-icon><span data-account-label>Start your journal</span>${arrow}</a>
    <a class="ed-inline" href="#tools">See how it works ${arrow}</a></div>
  </div>
</section>
<section class="ed-work" id="tools" aria-labelledby="ed-work-title">
  <span id="lp-hz" class="ed-anchor"></span>
  <div class="ed-section-line"><span>01 / THE WORKFLOW</span><span>PLAN · LOG · REVIEW</span></div>
  <h2 id="ed-work-title">Make the next trade more deliberate.</h2>
  <div class="ed-tablist" role="tablist" aria-label="Journal workflow">${chapters.map(({key,name}, i)=>`<button type="button" id="ed-tab-${key}" role="tab" aria-controls="ed-panel-${key}" aria-selected="${i===0}" tabindex="${i===0?0:-1}" data-no-icon><span aria-hidden="true">0${i+1}</span> ${name}</button>`).join('')}</div>
  ${chapters.map(panel).join('')}
</section>
${chapterMarkup(arrow)}`;

export function mountEditorialLanding(landing) {
  const main = landing.querySelector('#main-content');
  if (!main) return false;
  const retained = [...main.children].filter(section => ['pricing', 'signin', 'faq'].includes(section.id) || section.matches('footer'));
  if (retained.length !== 4) return false;
  const template = document.createElement('template');
  // Static authored content only, with no request or user data interpolated.
  template.innerHTML = header + front;
  const nav = template.content.firstElementChild;
  nav.remove();
  for (const section of retained) for (const item of section.querySelectorAll('[data-rv], .lp-rv')) {
    item.removeAttribute('data-rv');
    item.classList.remove('lp-rv');
  }
  main.replaceChildren(template.content, ...retained);
  landing.classList.add('ed-landing');
  landing.replaceChildren(nav, main);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  bindEditorialChapters(main, motion);
  const tabs = [...main.querySelectorAll('.ed-tablist [role=tab]')];
  const activate = (tab) => {
    if (tab.getAttribute('aria-selected') === 'true') return;
    for (const button of tabs) {
      const current = tab === button;
      button.tabIndex = current ? 0 : -1;
      button.setAttribute('aria-selected', String(current));
      main.querySelector('#' + button.getAttribute('aria-controls')).hidden = !current;
    }
    const demo = main.querySelector('#' + tab.getAttribute('aria-controls') + ' .ed-demo');
    if (!motion.matches && typeof demo.animate === 'function') demo.animate(
      [{ transform:'perspective(1000px) rotateY(-7deg) translateX(13px)', clipPath:'inset(0 0 0 100% round 12px)' },
       { transform:'none', clipPath:'inset(0 round 12px)' }], { duration:460,easing:'cubic-bezier(.19,.82,.21,1)' });
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      const to = { ArrowRight: (i+1)%tabs.length, ArrowLeft: (i+tabs.length-1)%tabs.length, Home: 0, End: tabs.length-1 }[event.key];
      if (!Number.isInteger(to)) return;
      event.preventDefault(); activate(tabs[to]); tabs[to].focus();
    });
  });
  const stage = main.querySelector('.ed-stage');
  stage.addEventListener('pointermove', (event) => {
    if (motion.matches || event.pointerType !== 'mouse') return;
    const rect = stage.getBoundingClientRect();
    stage.style.setProperty('--ed-x', ((event.clientX - rect.left) / rect.width - .5) * 18 + 'px');
    stage.style.setProperty('--ed-y', ((event.clientY - rect.top) / rect.height - .5) * 13 + 'px');
  }, { passive: true });
  stage.addEventListener('pointerleave', () => {
    stage.style.removeProperty('--ed-x');
    stage.style.removeProperty('--ed-y');
  });
  const hero = main.querySelector('.ed-hero');
  const work = main.querySelector('.ed-work');
  const links = [...nav.querySelectorAll('nav a')];
  const runningHead = nav.querySelector('.ed-running-head');
  const chapterTitles = new Map([
    ['lp-hero','The notebook'],['tools','Workflow'],['pendulum','Questions'],['lp-mf','Tool directory'],
    ['brokers','MetaTrader'],['clubs','Community'],['score','Trader Score'],['ed-use-cases','Trading styles'],
    ['privacy','Privacy'],['lp-st','Sample account'],['pricing','Pricing'],['signin','Sign-in'],['faq','FAQ'],
  ]);
  const sections = [...main.querySelectorAll(':scope > section')];
  let frame = 0, current = '';
  const clamp = value => Math.max(0, Math.min(1, value));
  const paintScroll = () => {
    frame = 0;
    const viewport = {top:nav.getBoundingClientRect().bottom,bottom:innerHeight,height:innerHeight};
    const heroRect = hero.getBoundingClientRect();
    const flow = work.getBoundingClientRect();
    const progress = motion.matches ? 0 : clamp((viewport.top - heroRect.top) / Math.max(1, heroRect.height));
    stage.style.setProperty('--ed-scroll', `${progress * 72}px`);
    stage.style.setProperty('--ed-arc', `${Math.sin(progress * Math.PI * .8) * 26}px`);
    stage.style.setProperty('--ed-roll', `${progress * 17}deg`);
    const edge = motion.matches ? 1 : clamp((viewport.bottom - flow.top) / Math.max(1, viewport.height * .38));
    work.style.setProperty('--ed-edge', `${(1-edge)*28}px`);
    let active = 'lp-hero';
    for (const section of sections) {
      if (section.getBoundingClientRect().top < viewport.top + viewport.height * .28) active = section.id;
      else break;
    }
    if (active !== current) {
      links.forEach(link => {
        if (link.hash === '#' + active) link.setAttribute('aria-current','location');
        else link.removeAttribute('aria-current');
      });
      runningHead.textContent = chapterTitles.get(active) ?? '';
      current = active;
    }
  };
  const queuePaint = () => { if (!frame) frame = requestAnimationFrame(paintScroll); };
  addEventListener('scroll',queuePaint,{passive:true});
  addEventListener('resize',queuePaint,{passive:true});
  motion.addEventListener?.('change',queuePaint);
  queuePaint();
  return true;
}
