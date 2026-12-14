import './editorial-chapter-visuals.css';
import './editorial-tool-wheel.css';
import { bindExampleCounters } from './editorial-motion.js';
// Public editorial copy and clearly labelled examples; no account data.
const shortcuts = [
  ['Plan', '/plan', 'Write the setup and risk first.'],
  ['Journal', '/journal', 'Log the trade and how you handled it.'],
  ['Mistake lab', '/mistake', 'Find the errors you repeat.'],
  ['Sizing lab', '/sizing', 'Test sizes and sequences.'],
  ['Subscriptions', '/subscriptions', 'Compare what each plan includes.'],
  ['Weekly reports', '/reports', 'Review patterns over time.'],
  ['Badges', '/badges', 'See the milestones you’ve reached.'],
  ['Portfolio', '/portfolio', 'Choose what other traders can see.'],
  ['Clubs', '/clubs', 'Trade ideas about process and routines.'],
  ['AI coach', '/coach', 'Ask about your own journal.'],
  ['Forecast ledger', '/forecast', 'Record your calls before the outcome.'],
  ['Trading calendar', '/calendar', 'Check scheduled market events.'],
];
const weights = [
  ['Rules followed', 30, 'Did you stick to the trading rules you set?'],
  ['Risk-adjusted result', 30, 'How did your results compare with the risk you took?'],
  ['Consistency', 20, 'How steady was your process across multiple trades?'],
  ['Journal completeness', 10, 'Did you leave enough detail to review the decision later?'],
  ['Forecast calibration', 10, 'Did your stated confidence line up with what happened?'],
];
const useCases = [
  ['Day trader', 'Spot repeat mistakes in Weekly Reports.', '/reports', 'See weekly reports',
    '<path d="M16 74h128M22 64h24V46H22zm42 0h24V24H64zm42 0h24V38h-24z"/><path d="m112 19 6 6 12-12" class="ed-visual-accent"/>'],
  ['Swing trader', 'Compare your exit with the reason you entered.', '/journal', 'Open the journal',
    '<rect x="31" y="15" width="97" height="63" rx="7"/><path d="M49 28h61M49 61h61M49 49h42"/><path d="M49 39h27m17 10 8 8 15-16" class="ed-visual-accent"/>'],
  ['Options trader', 'Compare position sizes across wins and losses.', '/sizing', 'Open Sizing Lab',
    '<path d="M16 50h128M32 34h96M32 67h96"/><circle cx="62" cy="34" r="6"/><circle cx="99" cy="67" r="6"/><path d="M50 38 39 34l11-4m62 33 11 4-11 4" class="ed-visual-accent"/>'],
  ['Mentor', 'Assign weekly work and review progress students share.', '/mentorship', 'Explore mentorship',
    '<rect x="21" y="18" width="118" height="58" rx="7"/><path d="M62 19v56m17-40h39M79 53h39M79 64h26"/><path d="m32 36 6 6 11-12m-17 24 6 6 11-12" class="ed-visual-accent"/>'],
];
const values = [
  ['Private by default', 'Choose if you want to share part of your journal or publish a portfolio.'],
  ['Read-only broker access', 'MetaTrader import and live sync read closed trades. LedgerLine cannot place or change orders.'],
  ['No trade calls', 'LedgerLine helps you review your own trades. It does not give investment advice.'],
  ['Your data to export', 'Export your journal as CSV or manage account deletion in Settings.'],
];

function lead(n, label, kicker) {
  return `<div class="ed-section-line"><span>${n} / ${label}</span><span>${kicker}</span></div>`;
}
function notes(label, entries, extraClass = '') {
  return `<div class="ed-reading-notes ${extraClass}"><h3>${label}</h3>
    <dl class="ed-reading-list">${entries.map(([title, body]) => `<div><dt>${title}</dt><dd>${body}</dd></div>`).join('')}</dl>
  </div>`;
}

function sampleMonthChart() {
  return `<figure class="ed-sample-figure" data-ed-scene="sample-curve">
    <figcaption><span>Sample monthly review</span><strong>+14.6 R</strong></figcaption>
    <svg viewBox="0 0 480 136" role="img" aria-labelledby="ed-month-chart-title ed-month-chart-desc">
      <title id="ed-month-chart-title">Illustrative cumulative result over one month</title>
      <desc id="ed-month-chart-desc">The example starts at zero, dips in the second week, and ends at plus 14.6 times the amount risked.</desc>
      <path class="ed-sample-chart-grid" d="M18 20H462M18 55H462M18 90H462M18 124H462M18 20V124M166 20V124M314 20V124M462 20V124"/>
      <path class="ed-sample-chart-fill" d="M18 115 54 105 92 85 130 91 166 104 205 89 242 64 279 72 314 51 350 54 390 34 427 40 462 23V124H18Z"/>
      <path class="ed-sample-chart-line" pathLength="1" d="M18 115 54 105 92 85 130 91 166 104 205 89 242 64 279 72 314 51 350 54 390 34 427 40 462 23"/>
      <circle class="ed-sample-chart-end" cx="462" cy="23" r="5"/>
    </svg>
    <div class="ed-sample-chart-weeks" aria-hidden="true"><span>Week 1</span><span>Week 2</span><span>Week 3</span><span>Week 4</span></div>
    <p>Illustrative data, not trading results. R expresses results relative to the amount risked.</p>
  </figure>`;
}

export function chapterMarkup(arrow) {
  const link = (href, text) => `<a class="ed-inline" href="${href}">${text} ${arrow}</a>`;
  return `
<section class="ed-folio ed-prompts" id="pendulum" aria-labelledby="ed-prompts">
  ${lead('02','THE QUESTIONS','A JOURNAL THAT ANSWERS BACK')}
  <h2 id="ed-prompts">The questions worth keeping.</h2>
  <div data-ed-pendulum></div>
  ${notes('Build a review habit', [
    ['Before the trade', 'Write down what would make you take the trade and what would make you walk away.'],
    ['After the trade', 'Record what you did differently from the plan, even if the trade made money.'],
    ['At the end of the week', 'Look for a decision you keep repeating. Pick one change to test next week.'],
  ], 'ed-reading-wide')}
</section>
<section class="ed-folio ed-atlas" id="lp-mf" aria-labelledby="ed-atlas">
  ${lead('03','THE TOOLS','EXPLORE THE APP')}
  <h2 id="ed-atlas">Open to any page.</h2>
  <div class="ed-tool-wheel" data-ed-tool-wheel></div>
  <ol class="ed-atlas-list" data-ed-scene="index">
    ${shortcuts.map(([label,href,desc],i)=>`<li data-ed-exhibit="index"><a href="${href}"><span class="ed-entry-no" aria-hidden="true">${String(i+1).padStart(2,'0')}</span><span class="ed-entry-title">${label}</span><span class="ed-entry-note">${desc}</span>${arrow}</a></li>`).join('')}
  </ol>
  <p class="ed-atlas-guide">New here? Start in <a href="/plan">Plan</a>, log the outcome in your <a href="/journal">Journal</a>, then use <a href="/reports">Weekly Reports</a> to decide what to change.</p>
</section>
<section class="ed-folio ed-import" id="brokers" aria-labelledby="ed-import">
  ${lead('04','METATRADER','IMPORT → REVIEW')}
  <div class="ed-split">
    <div><h2 id="ed-import">Less typing.<br>More reviewing.</h2>
    <p>Bring your closed trades into the journal from MetaTrader 4 or 5.</p>
    ${notes('After importing', [
      ['Start with trade history', 'Export a history report from MetaTrader and upload it in the journal.'],
      ['Add the context', 'Use the journal to record what the report can’t tell you: why you entered and whether you followed your plan.'],
    ])}
    ${link('/journal','Open the journal')}</div>
    <div class="ed-import-desk" data-ed-scene="report">
      <div class="ed-report-back" aria-hidden="true"></div>
      <div class="ed-report-jacket" aria-hidden="true"></div>
      <div class="ed-report-sheet">
        <header><strong>MetaTrader history</strong><span>MT4 / MT5</span></header>
        <dl><div><dt>Import a report</dt><dd>Upload an exported history file. Available on any plan.</dd></div><div><dt>Sync closed trades</dt><dd>Pro can sync with the optional script while MetaTrader runs.</dd></div><div><dt>Log by hand</dt><dd>Works with trades from other platforms too.</dd></div></dl>
      </div>
    </div>
  </div>
</section>
<section class="ed-folio ed-clubs" id="clubs" aria-labelledby="ed-clubs">
  ${lead('05','CLUBS & MENTORSHIP','COMPARE YOUR PROCESS')}
  <div class="ed-split">
    <div><h2 id="ed-clubs">Better with people who hold you to it.</h2>
    <p>Share routines in a club, compare process in weekly battles, or get feedback in a mentor space.</p>
    ${notes('Choose how to take part', [
      ['Clubs', 'Post, blog, or ask a question in the general feed. Join public clubs directly or request access to private clubs.'],
      ['Mentorship', 'Work through weekly assignments in a mentor space. Mentors review the progress students choose to share, and students join free.'],
    ])}
    <div class="ed-section-actions">${link('/clubs','Explore clubs')}${link('/mentorship','Explore mentorship')}${link('/portfolio','Open portfolio')}</div></div>
    <div class="ed-club-sheet" data-ed-scene="standings" data-ed-exhibit="standings"><div class="ed-demo-head"><span>Club standings</span><small>Sample data</small></div>
      <ol>${[['North Desk',86],['Open Range',81],['First Bell',76]].map(([name, score], i) =>
        `<li style="--ed-standing:${score}%;--ed-beat:${i * 115}ms"><span>${name}</span><b>${score}</b><span class="ed-standing-track" aria-hidden="true"><i></i></span></li>`
      ).join('')}</ol>
      <p>Sample standings show process scores, not account size.</p>
    </div>
  </div>
</section>
<section class="ed-folio ed-score" id="score" aria-labelledby="ed-score">
  ${lead('06','TRADER SCORE','FIVE PARTS OF THE SCORE')}
  <div class="ed-split">
    <div><h2 id="ed-score">Five parts.<br>No mystery.</h2>
    <p>Select a part to see what it measures.</p>
    ${notes('Use it in your next review', [
      ['Separate outcome from process', 'A winning trade can still break your rules. Review rule-following alongside results instead of treating them as the same thing.'],
      ['Pick one thing to improve', 'If your journal is hard to review, start by leaving a clear reason for each entry and exit.'],
    ])}
    ${link('/about','How scoring works')}</div>
    <div class="ed-score-sheet" data-ed-scene="score">
      <div class="ed-score-gauge" data-ed-exhibit="score"><strong data-ed-weight>30%</strong><span>of total score</span></div>
      <div class="ed-score-rows" role="group" aria-label="Trader Score weights">
      ${weights.map(([name,w],i)=>`<button type="button" class="btn btn-secondary" data-ed-weight-pick="${i}" aria-pressed="${i===0}" aria-controls="ed-weight-help" data-no-icon><span>${name}</span><b>${w}%</b></button>`).join('')}
      </div>
      <p id="ed-weight-help" role="status">${weights[0][2]}</p>
    </div>
  </div>
</section>
<section class="ed-folio ed-for" id="ed-use-cases" aria-labelledby="ed-for-title">
  ${lead('07','BUILT FOR','DIFFERENT WAYS TO TRADE')}
  <h2 id="ed-for-title">Start with how you trade.</h2>
  <div class="ed-workflow-tiles" data-ed-scene="workflow-tiles">
    ${useCases.map(([name,desc,href,action,art],i)=>`<article style="--ed-visual-order:${i}">
      <div class="ed-workflow-illustration"><svg viewBox="0 0 160 92" fill="none" aria-hidden="true">${art}</svg></div>
      <h3>${name}</h3><p>${desc}</p>${link(href,action)}</article>`).join('')}
  </div>
</section>
<section class="ed-folio ed-privacy" id="privacy" aria-labelledby="ed-privacy">
  ${lead('08','PRIVACY','YOUR JOURNAL')}
  <div class="ed-split">
    <div><h2 id="ed-privacy">Your data. Your call.</h2>
    <p>Your journal is private by default. Publishing a portfolio is a separate choice.</p>
    ${notes('Before sharing', [
      ['Decide what to show', 'Use Portfolio to choose what other traders can see.'],
      ['Keep a copy', 'Export a CSV from LedgerLine if you want to work with your journal outside the app.'],
    ])}
    ${link('/privacy','Read the privacy policy')}</div>
    <div class="ed-private-sheet" data-ed-scene="privacy" data-ed-exhibit="privacy">
      <svg class="ed-private-seal" viewBox="0 0 82 82" fill="none" aria-hidden="true">
        <circle cx="41" cy="41" r="39" pathLength="1"/>
        <path pathLength="1" d="M41 18 60 25v15c0 10-8 18-19 24-11-6-19-14-19-24V25l19-7Z M33 41l6 6 11-13"/>
      </svg>
      <dl class="ed-values">${values.map(([name,desc])=>`<div><dt>${name}</dt><dd>${desc}</dd></div>`).join('')}</dl>
    </div>
  </div>
</section>
<section class="ed-folio ed-example" id="lp-st" aria-labelledby="ed-example-title">
  ${lead('09','THE EXAMPLE ACCOUNT','ILLUSTRATIVE, NOT LIVE RESULTS')}
  <h2 id="ed-example-title">A month in the notebook.</h2>
  <dl data-ed-scene="month"><div><dt aria-label="88%"><span aria-hidden="true" data-ed-stat="88" data-suffix="%">88%</span></dt><dd>of sample trades followed the plan</dd></div><div><dt aria-label="+14.6 R"><span aria-hidden="true" data-ed-stat="14.6" data-decimals="1" data-prefix="+" data-suffix="R">+14.6R</span></dt><dd>sample month in units of risk</dd></div><div><dt aria-label="12 days"><span aria-hidden="true" data-ed-stat="12" data-suffix=" days">12 days</span></dt><dd>sample journaling streak</dd></div><div><dt aria-label="2 minutes"><span aria-hidden="true" data-ed-stat="2" data-suffix=" min">2 min</span></dt><dd>to review a sample closed trade</dd></div></dl>
  ${sampleMonthChart()}
</section>`;
}

export function bindEditorialChapters(main, motion) {
  bindExampleCounters(main.querySelector('.ed-example'), motion);
  const weightButtons = Array.from(main.querySelectorAll('[data-ed-weight-pick]'));
  const gauge = main.querySelector('.ed-score-gauge');
  const gaugeLabel = gauge.querySelector('[data-ed-weight]');
  const weightHelp = main.querySelector('#ed-weight-help');
  weightButtons.forEach((button,index) => button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    weightButtons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    const [,weight,help] = weights[index];
    gauge.style.setProperty('--ed-gauge', weight * 3.6 + 'deg');
    gaugeLabel.textContent = weight + '%';
    weightHelp.textContent = help;
  }));

}
