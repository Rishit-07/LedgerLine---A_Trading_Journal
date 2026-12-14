import { initToolWheel } from '../tool-wheel.js';
import { paintLandingSpotlight } from '../landing-spotlight.js';
import './editorial-landing.css';
import './editorial-motion.css';
import './editorial-exhibits.css';
import './editorial-scroll.css';
import './editorial-arc.css';
import './editorial-hero-layout.css';
import './editorial-viewport.css';
import './editorial-flow.css';
import './editorial-chapter-content.css';
import './editorial-reading.css';
import './notebook-hero-classic.css';
import './particle-hero.css';
import { mountParticleHero } from './particle-hero.js';
import { bentoHeroMarkup } from './bento-hero.js';
import { mountHeroFlow } from './hero-flow.js';
import { mountLandingSampleTrade } from './landing-sample-trade.js';
import { chapterHandoff } from './editorial-flow.js';
import { workflowArcProgress, workflowCardPose, workflowScrollProgress } from './editorial-arc.js';
import { notebookPose, bindEditorialExhibits, collectScrollScenes } from './editorial-motion.js';
import { initPendulum } from '../pendulum.js';
import { chapterMarkup, bindEditorialChapters } from './editorial-chapters.js';

const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>';
const mark = '<img src="/ledgerline-icon.svg" width="100" height="100" alt="" decoding="async">';
const chart = '<svg aria-hidden="true" viewBox="0 0 460 185" preserveAspectRatio="none"><path class="ed-chart-grid" d="M0 25H460M0 70H460M0 115H460M0 160H460M80 0V185M180 0V185M280 0V185M380 0V185"/><path class="ed-chart-area" d="M0 145L47 135 81 146 119 110 157 118 201 78 244 92 286 62 321 71 366 42 407 50 460 20V185H0Z"/><path class="ed-chart-line" d="M0 145L47 135 81 146 119 110 157 118 201 78 244 92 286 62 321 71 366 42 407 50 460 20"/></svg>';

const chapters = [
  { key: 'plan', name: 'Plan', title: 'Define risk before the trade.', copy: 'Keep your setup, invalidation, and loss limit in one place. Make the decision before the market makes it for you.', page: 'Pre-trade checklist', detail: 'Three rules for this setup', entries: [['Define an invalidation point','Ready'],['Size for the planned loss','Ready'],['Check the session loss limit','To do']], href: '/plan', action: 'Explore planning' },
  { key: 'log', name: 'Log', title: 'Write down what actually happened.', copy: 'Log the trade, what you saw, and why you took it. Tag the setup so you can find the pattern later.', page: 'Trade journal', detail: 'Example entry · breakout retest', entries: [['Setup','Breakout retest'],['Plan','Wait for the retest'],['Review note','Exited before the planned level']], href: '/journal', action: 'Explore the journal' },
  { key: 'review', name: 'Review', title: 'Review the trade, not just the result.', copy: 'See which rules you followed and which mistakes repeat. Use that to choose one thing to work on next.', page: 'Process review', detail: 'Example week · rules kept', entries: [['Pre-trade checklist','4 of 5'],['Respected planned risk','5 of 5'],['Reviewed closed trades','3 of 5']], href: '/reports', action: 'Explore reviews' },
];

const workflowNotes = {
  plan: 'Record what would invalidate the setup before working out position size. The journal gives you a saved rule to compare with the actual trade.',
  log: 'Keep the original plan beside the outcome. A setup tag lets you pull similar entries together without relying on memory.',
  review: 'Compare the trades where you followed your process with the ones where you didn’t. Use the difference to choose a review habit for next week.',
};

const header = `<header class="ed-nav">
  <a class="ed-brand" href="/" aria-label="LedgerLine home">${mark}<span>LedgerLine</span></a>
  <nav aria-label="Main navigation"><a href="#tools">Workflow</a><a href="#lp-mf">Tools</a><a href="#clubs">Community</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a></nav>
  <div class="ed-nav-actions"><span class="ed-running-head" aria-hidden="true">The notebook</span><button type="button" class="btn btn-secondary ed-theme" data-action="toggleTheme" data-no-icon>Dark mode</button><a class="btn btn-secondary ed-sign" href="/auth" data-public-account="Dashboard" data-no-icon>Sign in</a></div>
</header>`;

function panel(chapter) {
  const { key, title, copy, page, detail, entries, href, action } = chapter;
  return `<div class="ed-chapter" id="ed-panel-${key}" role="tabpanel" aria-labelledby="ed-tab-${key}" tabindex="0"${key === 'plan' ? '' : ' hidden'}>
    <div class="ed-chapter-copy"><h3>${title}</h3><p>${copy}</p><div class="ed-work-reading"><span>IN PRACTICE</span><p>${workflowNotes[key]}</p></div><a class="ed-inline" href="${href}">${action} ${arrow}</a></div>
    <div class="ed-demo">
      <div class="ed-demo-head"><span>${page}</span><small>Sample data</small></div>
      <p>${detail}</p>
      ${key === 'review' ? chart : ''}
      <dl>${entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    </div>
  </div>`;
}

const notebookHero = `<section class="ed-hero" id="lp-hero" aria-labelledby="ed-headline">
  <div class="ed-hero-sheet">
  <div class="ed-hero-top" aria-hidden="true"></div>
  <div class="ed-hero-composition">
    <div class="ed-hero-copy">
      <h1 id="ed-headline"><span>Trade.</span> <span>Review.</span></h1>
      <p>A trading journal for the decisions behind every trade.</p>
      <div class="ed-hero-actions">
        <a class="btn btn-primary ed-primary" href="/auth" data-account-path="/journal" data-public-account="Open your journal" data-no-icon><span data-account-label>Start your journal</span>${arrow}</a>
        <a class="ed-inline" data-open-book href="#tools">Open the notebook ${arrow}</a>
      </div>
    </div>
    <div class="ed-stage" aria-hidden="true">
    <div class="ed-object" aria-hidden="true"><div class="ed-book">
      <div class="ed-book-pages"></div>
      <div class="ed-real-page ed-real-base"><small>FIELD NOTES / 02</small><strong>Review.</strong><span class="ed-book-written">What worked?<br>What will I change?</span><span class="ed-page-folio">02</span></div>
      <div class="ed-flip-leaf"><div class="ed-real-page ed-leaf-front"><small>FIELD NOTES / 01</small><strong>Plan.</strong><span class="ed-book-written">Define the setup.<br>Write the risk.<br>Wait for the entry.</span><span class="ed-page-folio">01</span></div><div class="ed-real-page ed-leaf-back"><small>THE TRADER’S NOTEBOOK</small><strong>Log.</strong><span class="ed-book-written">Write down what actually happened.</span><span class="ed-page-folio">01</span></div></div>
      <div class="ed-hard-cover">
      <div class="ed-book-cover">
        <div class="ed-book-brand">${mark}<span>LedgerLine</span></div>
        <div class="ed-book-title">THE<br>TRADE<br>JOURNAL</div>
        <svg class="ed-book-curve" viewBox="0 0 240 120" fill="none"><path d="M-20 99C36 121 44 29 94 44S151 84 186 46 220 9 261 0M-20 105C36 127 45 38 94 52S151 94 186 54 220 17 261 8M-20 111C36 133 45 45 94 60S151 102 186 62 220 25 261 16M-20 117C36 139 45 52 94 68S151 110 186 70 220 33 261 24" stroke="currentColor" stroke-width=".8"/></svg>
        <div class="ed-book-foot"><span>PROCESS OVER OUTCOME</span><span>01</span></div>
      </div>
      <div class="ed-real-page ed-cover-in"><small>LEDGERLINE / VOL. 01</small><strong>The process<br>is yours.</strong><span class="ed-book-written">A notebook for the decisions behind every trade.</span></div>
      </div>
    </div></div>
  </div>
  </div>
  <div class="ed-hero-ledger" aria-label="What goes in your notebook">
    <div><strong>Write the plan</strong><p>Record the setup, the risk, and when you’ll walk away.</p></div>
    <div><strong>Keep the record</strong><p>Log what happened and tag it so you can find the setup again.</p></div>
    <div><strong>See what repeats</strong><p>Compare decisions across trades, not just wins and losses.</p></div>
  </div>
  <div class="ed-turn-edge" aria-hidden="true"></div>
  </div>
</section>`;

const front = notebookHero + `<section class="ed-work" id="tools" aria-labelledby="ed-work-title">
  <span id="lp-hz" class="ed-anchor"></span>
  <div class="ed-work-runway"><div class="ed-work-stage">
  <div class="ed-section-line"><span>01 / THE WORKFLOW</span><span>PLAN · LOG · REVIEW</span></div>
  <h2 id="ed-work-title">Make the next trade more deliberate.</h2>
  <div class="ed-tablist ed-work-arc" role="tablist" aria-label="Journal workflow">${chapters.map(({key,name,page}, i)=>`<button type="button" id="ed-tab-${key}" role="tab" aria-label="${name}" aria-controls="ed-panel-${key}" aria-selected="${i===0}" tabindex="${i===0?0:-1}" data-no-icon>
    <span class="ed-arc-face" aria-hidden="true">
      <span class="ed-arc-kicker">0${i+1} / 03</span>
      <span class="ed-arc-figure ed-arc-figure-${key}"></span>
      <span class="ed-arc-label">${name}</span>
      <span class="ed-arc-detail">${page}</span>
    </span>
  </button>`).join('')}</div>
  </div></div>
  <div class="ed-card-track">${chapters.map(panel).join('')}</div>
  <div class="ed-card-rail" role="group" aria-label="Workflow cards">
    <button type="button" class="ed-card-step ed-card-prev" aria-label="Previous workflow card" data-no-icon>${arrow}</button>
    <span class="ed-card-count" aria-live="polite" aria-atomic="true">01 / 03</span>
    <button type="button" class="ed-card-step ed-card-next" aria-label="Next workflow card" data-no-icon>${arrow}</button>
  </div>
</section>
${chapterMarkup(arrow)}`;

export function mountEditorialLanding(landing) {
  const main = landing.querySelector('#main-content');
  if (!main) return false;
  const retained = [...main.children].filter(section => ['pricing', 'signin', 'faq'].includes(section.id) || section.matches('footer'));
  const pendulum = main.querySelector(':scope > #pendulum.pd');
  const classicToolWheel = main.querySelector('.ac-wheel');
  const readingProgress = landing.querySelector('#lp-prog');
  if (retained.length !== 4 || !pendulum) return false;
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
  const reference = document.createElement('template');
  reference.innerHTML = `
    <dl class="ed-extra-details">
      <div><dt>Start with your journal</dt><dd>Record trades, make a plan, and keep notes on what you would change next time.</dd></div>
      <div><dt>Review before you upgrade</dt><dd>Compare the plans above with the way you actually use the app before choosing a paid subscription.</dd></div>
    </dl>
    <aside class="ed-start-guide" aria-labelledby="ed-start-guide-title">
      <span class="ed-start-guide-kicker">THE JOURNAL / FIRST SESSION</span>
      <h3 id="ed-start-guide-title">From your first trade to your first review.</h3>
      <ol>
        <li><strong>Set up the workspace</strong><p>Open the journal and start with one closed trade or an exported MetaTrader history file.</p></li>
        <li><strong>Keep the decision with the trade</strong><p>Record the setup, your entry and exit, and what changed from the original plan.</p></li>
        <li><strong>Return with something to compare</strong><p>Tag the setup, then review similar trades in your journal or reports.</p></li>
      </ol>
    </aside>
    <div class="ed-extra-details ed-faq-help">
      <div><strong>Need help with an account or a trade import?</strong><p>The Help Center is the right place for questions about using LedgerLine.</p><a class="ed-inline" href="/support">Open Help Center ${arrow}</a></div>
      <div><strong>Want to know how your data is handled?</strong><p>Read the privacy and cookie notices, or change optional storage preferences.</p><a class="ed-inline" href="/privacy">Read Privacy Policy ${arrow}</a></div>
    </div>`;
  const extras = Array.from(reference.content.children);
  main.querySelector('#pricing').append(extras[0]);
  const signin = main.querySelector('#signin');
  const startLayout = document.createElement('div');
  startLayout.className = 'ed-start-layout';
  const startCopy = document.createElement('div');
  startCopy.className = 'ed-start-copy';
  startCopy.append(...signin.children);
  const startTitle = startCopy.querySelector('.lp-lab + div');
  startTitle.classList.add('ed-start-title');
  startTitle.setAttribute('role', 'heading');
  startTitle.setAttribute('aria-level', '2');
  startLayout.append(startCopy, extras[1]);
  signin.append(startLayout);
  main.querySelector('#faq').append(extras[2]);
  const boundaries = Array.from(main.querySelectorAll(':scope > section:not(.ed-hero):not(.ed-work)')).map(section => {
    const edge = document.createElement('span');
    edge.className = 'ed-chapter-crease';
    edge.setAttribute('aria-hidden','true');
    section.prepend(edge);
    return { section, edge, previous: NaN };
  });
  landing.classList.add('ed-landing');
  if (readingProgress) {
    readingProgress.setAttribute('aria-hidden','true');
    landing.replaceChildren(nav, readingProgress, main);
  } else landing.replaceChildren(nav, main);
  const wheelMount = main.querySelector('[data-ed-tool-wheel]');
  if (classicToolWheel && wheelMount) {
    wheelMount.append(classicToolWheel);
    initToolWheel(classicToolWheel);
  }
  const initialNavHeight = nav.offsetHeight;
  if (initialNavHeight) landing.style.setProperty('--ed-measured-nav', initialNavHeight + 'px');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  for (const tile of main.querySelectorAll('.ed-workflow-tiles article')) {
    tile.classList.add('lp-tile');
    tile.setAttribute('data-spot','');
  }
  main.addEventListener('pointermove', event => {
    if (!motion.matches && event.target.closest?.('.ed-workflow-tiles')) paintLandingSpotlight(event);
  }, {passive:true});
  bindEditorialChapters(main, motion);
  bindEditorialExhibits(main);
  const scenes = collectScrollScenes(main, motion);
  pendulum.removeAttribute('id');
  pendulum.classList.add('ed-original-pendulum');
  main.querySelector('[data-ed-pendulum]').append(pendulum);
  const pause = document.createElement('button');
  pause.type = 'button';
  pause.className = 'btn btn-secondary ed-pendulum-pause';
  pause.textContent = 'Pause swing';
  pause.dataset.noIcon = '';
  pendulum.append(pause);
  initPendulum(pendulum, { pause });
  bindFooterLetterFall(retained.at(-1).querySelector('.lp-wm'), motion);
  const tabs = [...main.querySelectorAll('.ed-tablist [role=tab]')];
  const track = main.querySelector('.ed-card-track');
  const counter = main.querySelector('.ed-card-count');
  const arc = main.querySelector('.ed-work-arc');
  const rail = main.querySelector('.ed-card-rail');
  const workRunway = main.querySelector('.ed-work-runway');
  const workStage = main.querySelector('.ed-work-stage');
  let cardIndex = 0, arrival, manualAt = null, lastArc = NaN;
  const drawArc = progress => {
    if (progress === lastArc) return;
    lastArc = progress;
    tabs.forEach((tab, index) => {
      const pose = workflowCardPose(index, progress);
      tab.style.setProperty('--ed-arc-x', pose.x.toFixed(3));
      tab.style.setProperty('--ed-arc-yaw', pose.yaw.toFixed(2) + 'deg');
      tab.style.setProperty('--ed-arc-roll', pose.roll.toFixed(2) + 'deg');
      tab.style.setProperty('--ed-arc-drop', pose.height.toFixed(2) + 'px');
      tab.style.setProperty('--ed-arc-depth', pose.depth.toFixed(2) + 'px');
      tab.style.setProperty('--ed-arc-scale', pose.scale.toFixed(3));
      tab.style.setProperty('--ed-arc-light', pose.light.toFixed(3));
      tab.style.setProperty('--ed-arc-layer', pose.layer);
    });
  };
  drawArc(0);
  const activate = (tab, direction, fromScroll = false) => {
    const index = tabs.indexOf(tab);
    if (!fromScroll) {
      manualAt = scrollY;
      arc.classList.add('ed-arc-manual');
      counter.setAttribute('aria-live', 'polite');
      drawArc(index);
    }
    if (index === cardIndex) return;
    const dir = direction ?? Math.sign(index-cardIndex);
    cardIndex = index;
    arrival?.cancel();
    for (const button of tabs) {
      const current = tab === button;
      button.tabIndex = current ? 0 : -1;
      button.setAttribute('aria-selected', String(current));
      main.querySelector('#' + button.getAttribute('aria-controls')).hidden = !current;
    }
    counter.textContent = String(index+1).padStart(2,'0')+' / '+String(tabs.length).padStart(2,'0');
    const demo = main.querySelector('#' + tab.getAttribute('aria-controls') + ' .ed-demo');
    if (!fromScroll && !motion.matches && typeof demo.animate === 'function') arrival = demo.animate(
      [{ transform:`perspective(900px) translateX(${dir*24}px) rotateY(${dir*-7}deg) scale(.97)`, opacity:.75 },
       { transform:`perspective(900px) translateX(${dir*-2}px) rotateY(${dir*1.3}deg) scale(1.005)`, opacity:1, offset:.76 },
       { transform:'none', opacity:1 }], { duration:610,easing:'cubic-bezier(.2,.78,.28,1)' });
  };
  const advance = (delta) => activate(tabs[(cardIndex+delta+tabs.length)%tabs.length],delta);
  main.querySelector('.ed-card-prev').addEventListener('click',() => advance(-1));
  main.querySelector('.ed-card-next').addEventListener('click',() => advance(1));
  let drag;
  track.addEventListener('pointerdown',e => {
    if (e.pointerType==='mouse' || !e.isPrimary || e.target.closest('a,button')) return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    track.setPointerCapture(e.pointerId);
  },{passive:true});
  track.addEventListener('pointerup',e => {
    if (!drag || drag.id!==e.pointerId) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    drag=undefined;
    if (Math.abs(dx)>44 && Math.abs(dx)>Math.abs(dy)*1.48) advance(dx<0?1:-1);
  },{passive:true});
  track.addEventListener('pointercancel',() => { drag=undefined; });
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      const to = { ArrowRight: (i+1)%tabs.length, ArrowLeft: (i+tabs.length-1)%tabs.length, Home: 0, End: tabs.length-1 }[event.key];
      if (!Number.isInteger(to)) return;
      event.preventDefault(); activate(tabs[to]); tabs[to].focus();
    });
  });
  const hero = main.querySelector('.ed-hero');
  const sheet = hero.querySelector('.ed-hero-sheet');
  bindNotebookPointer(hero, motion);
  const opener = hero.querySelector('[data-open-book]');
  opener.addEventListener('click', event => {
    if (motion.matches || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const target = main.querySelector('#tools');
    if (location.hash !== '#tools') history.pushState(null,'','#tools');
    target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({behavior:'smooth',block:'start'});
  });
  const work = main.querySelector('.ed-work');
  const links = [...nav.querySelectorAll('nav a')];
  const runningHead = nav.querySelector('.ed-running-head');
  const chapterTitles = new Map([
    ['lp-hero','The notebook'],['tools','Workflow'],['pendulum','Questions'],['lp-mf','Tool directory'],
    ['brokers','MetaTrader'],['clubs','Community'],['score','Trader Score'],['ed-use-cases','Trading styles'],
    ['privacy','Privacy'],['lp-st','Sample account'],['pricing','Pricing'],['signin','Sign-in'],['faq','FAQ'],
  ]);
  const sections = [...main.querySelectorAll(':scope > section')];
  let frame = 0, current = '', lastPose = -1, measuredNav = initialNavHeight, lastReadingProgress = -1;
  const clamp = value => Math.max(0, Math.min(1, value));
  const paintScroll = () => {
    frame = 0;
    const navRect = nav.getBoundingClientRect();
    const navLayoutHeight = nav.offsetHeight;
    const viewport = {top:navRect.bottom,bottom:innerHeight,height:innerHeight};
    const readingFraction = clamp(scrollY / Math.max(1,document.documentElement.scrollHeight - viewport.height));
    const heroRect = hero.getBoundingClientRect();
    const flow = work.getBoundingClientRect();
    const runway = Math.max(1, heroRect.height - sheet.getBoundingClientRect().height);
    // Read the section positions together before writing any scroll-linked styles.
    const drawScenes = scenes(viewport.top, viewport.height);
    const arcRect = arc.getBoundingClientRect();
    const workRunwayRect = workRunway.getBoundingClientRect();
    const workTravel = workRunwayRect.height - workStage.getBoundingClientRect().height;
    const tops = new Map(sections.map(section => [section, section.getBoundingClientRect().top]));
    drawScenes();
    if (readingProgress && readingFraction !== lastReadingProgress) {
      readingProgress.style.width = readingFraction * 100 + '%';
      lastReadingProgress = readingFraction;
    }
    if (navLayoutHeight && navLayoutHeight !== measuredNav) {
      measuredNav = navLayoutHeight;
      landing.style.setProperty('--ed-measured-nav', measuredNav + 'px');
    }
    for (const entry of boundaries) {
      const value = motion.matches ? 1 : chapterHandoff(tops.get(entry.section), viewport.top, viewport.height);
      if (value === entry.previous) continue;
      entry.previous = value;
      entry.edge.style.setProperty('--ed-crease', value.toFixed(3));
    }
    // Let taps and buttons select a card without fighting the current scroll
    // position. A new vertical gesture resumes motion; keyboard focus stays put.
    if (manualAt !== null && (Math.abs(scrollY - manualAt) >= 32 ||
      flow.bottom <= viewport.top || flow.top >= viewport.bottom)) manualAt = null;
    const focus = document.activeElement;
    const isEditing = track.contains(focus) ||
      ((arc.contains(focus) || rail.contains(focus)) && focus.matches(':focus-visible'));
    if (!motion.matches && manualAt === null && !isEditing) {
      const arcProgress = workTravel > 1
        ? workflowScrollProgress(workRunwayRect.top, viewport.top, workTravel)
        : workflowArcProgress(arcRect.top, viewport.top, viewport.height);
      arc.classList.remove('ed-arc-manual');
      if (counter.getAttribute('aria-live') !== 'off') counter.setAttribute('aria-live', 'off');
      drawArc(arcProgress);
      activate(tabs[Math.round(arcProgress)], undefined, true);
    }
    hero.style.setProperty('--ed-nav-live', navRect.height+'px');
    // The intro owns the first scroll scene. Keep the book closed under its
    // lifting sheet so the underlying hero cannot pre-open and snap back.
    const introActive = hero.parentElement?.classList.contains('letter-stage');
    const progress = motion.matches || introActive ? 0 : clamp((viewport.top - heroRect.top) / runway);
    if (progress !== lastPose) {
      paintNotebook(sheet, progress);
      lastPose = progress;
    }
    const edge = motion.matches ? 1 : clamp((viewport.bottom - flow.top) / Math.max(1, viewport.height * .38));
    work.style.setProperty('--ed-edge', `${(1-edge)*28}px`);
    let active = 'lp-hero';
    for (const section of sections) {
      if (tops.get(section) < viewport.top + viewport.height * .28) active = section.id;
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

function bindNotebookPointer(hero, motion) {
  const stage = hero.querySelector('.ed-stage');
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
}

function paintNotebook(sheet, progress) {
  const longTurn = Boolean(sheet.closest('#trade-book'));
  const pose = notebookPose(progress, { longTurn });
  if (longTurn) sheet.toggleAttribute('data-book-cover-open', pose.cover < -100);
  const vars = {'--ed-open':pose.cover+'deg','--ed-leaf':pose.leaf+'deg','--ed-book-shift':pose.shift+'%',
    '--ed-book-pitch':pose.pitch+'deg','--ed-book-roll':pose.roll+'deg','--ed-type-alpha':pose.type,
    '--ed-paper-turn':pose.paper,'--ed-open-shade':pose.shadow,'--ed-leaf-lift':pose.leafLift+'px'};
  for (const [key,value] of Object.entries(vars)) sheet.style.setProperty(key,value);
}

// Swap only the hero; the existing navigation, chapter nodes, and footer
// remain the same elements used by the classic page.
export function mountNotebookHero(landing, { classicChapters = false, bento = false, particles = false } = {}) {
  const original = landing.querySelector('#lp-hero.lp-hero');
  const nav = landing.querySelector('.lp-top');
  if (!original || !nav) return;
  const template = document.createElement('template');
  template.innerHTML = bento ? bentoHeroMarkup() : notebookHero;
  const hero = template.content.firstElementChild;
  hero.classList.add('ed-hero--classic');
  const sample = hero.querySelector('[data-open-book]');
  sample.setAttribute('href', '#lp-hz');
  if (classicChapters) sample.firstChild.nodeValue = 'See the workflow ';
  else if (mountLandingSampleTrade(landing)) sample.firstChild.nodeValue = 'See a sample trade ';
  original.replaceWith(hero);
  revealHeroWhenReady(hero);
  if (particles && !bento) { mountParticleHero(hero, nav); return; }
  mountHeroFlow(hero);
  if (!classicChapters) landing.classList.add('ll-notebook-home');
  if (bento) return;

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const sheet = hero.querySelector('.ed-hero-sheet');
  bindNotebookPointer(hero, motion);
  let lastPose = -1, frame = 0, navHeight = -1;
  function paint() {
    frame = 0;
    if (nav.offsetHeight !== navHeight) {
      navHeight = nav.offsetHeight;
      landing.style.setProperty('--notebook-nav-height', navHeight + 'px');
    }
    const rect = hero.getBoundingClientRect();
    const zoom = rect.width / (hero.offsetWidth || 1);
    const runway = Math.max(1, rect.height - sheet.getBoundingClientRect().height - navHeight * zoom);
    const introActive = hero.parentElement?.classList.contains('letter-stage');
    const progress = motion.matches ? .6 : introActive ? 0 : Math.max(0, Math.min(1, -rect.top / runway));
    if (progress !== lastPose) {
      paintNotebook(sheet, progress);
      lastPose = progress;
    }
  }
  function queue() { if (!frame) frame = requestAnimationFrame(paint); }
  addEventListener('scroll', queue, { passive:true });
  addEventListener('resize', queue, { passive:true });
  motion.addEventListener('change', queue);
  if ('ResizeObserver' in window) new ResizeObserver(queue).observe(nav);
  queue();
}

function bindFooterLetterFall(wordmark, motion) {
  if (!wordmark || motion.matches || !('IntersectionObserver' in window)) return;
  for (const letter of wordmark.querySelectorAll('.lp-ch')) {
    letter.style.setProperty('--ed-letter-delay', letter.style.transitionDelay);
  }
  wordmark.classList.add('ed-letter-fall');
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting || entry.intersectionRatio < .22) return;
    wordmark.classList.add('ed-letters-landed');
    observer.disconnect();
  }, { threshold:.22 });
  observer.observe(wordmark);
}

// Text reveal: the headline, line, buttons and book rise in once the wordmark intro has gone. Nothing is hidden when the
// visitor prefers reduced motion, and a timer reveals everything even if the intro never reports that it has finished.
function revealHeroWhenReady(hero) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  hero.classList.add('has-reveal');
  const show = () => hero.classList.add('is-revealed');
  // The intro wraps the hero a moment after it is mounted, so look once that has happened.
  setTimeout(() => {
    if (!hero.closest('.letter-stage')) { requestAnimationFrame(show); return; }
    const watch = setInterval(() => { if (!hero.closest('.letter-stage')) { clearInterval(watch); show(); } }, 120);
    setTimeout(() => { clearInterval(watch); show(); }, 30000);
  }, 60);
}
