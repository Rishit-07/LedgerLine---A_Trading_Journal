// The opening section after the intro: the headline and one illustrative trade laid out as a bento.
// Everything in the tiles comes from the sample trade used further down the page, not from market data
// or a real account. The previous notebook hero stays in editorial-landing.js (see landing-variant.js).
import { sampleTrade, sampleResult } from './landing-sample-trade.js';
import './bento-hero.css';

const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>';
const price = (n) => n.toFixed(2);

export function bentoHeroMarkup() {
  return `<section class="ed-hero--classic bh" id="lp-hero" aria-labelledby="ed-headline">
  <div class="bh-copy">
    <p class="bh-eyebrow">LEDGERLINE / PROCESS OVER OUTCOME</p>
    <h1 id="ed-headline"><span>Trade</span> <span>Book.</span></h1>
    <p class="bh-lede">A trading journal for the decisions behind every trade.</p>
    <div class="bh-actions">
      <a class="btn btn-primary" href="/auth" data-account-path="/journal" data-public-account="Open your journal" data-no-icon><span data-account-label>Start your journal</span>${arrow}</a>
      <a class="bh-link" data-open-book href="#lp-hz">See a sample trade ${arrow}</a>
    </div>
  </div>
  <div class="bh-grid" role="group" aria-label="One sample trade, from plan to score">
    <article class="bh-tile bh-plan"><h2>1 · Plan</h2>
      <dl><div><dt>Entry</dt><dd>${price(sampleTrade.entry)}</dd></div><div><dt>Stop</dt><dd>${price(sampleTrade.stop)}</dd></div><div><dt>Target</dt><dd>${price(sampleTrade.exit)}</dd></div><div><dt>Risk</dt><dd>${price(sampleTrade.entry - sampleTrade.stop)}</dd></div></dl>
      <p class="bh-rule">Rule: wait for the candle to close above ${price(sampleTrade.entry)}.</p></article>
    <article class="bh-tile bh-result"><h2>2 · Result</h2><strong>${sampleResult}</strong><p>before fees</p></article>
    <article class="bh-tile bh-review"><h2>3 · Review</h2><p>Entered before the candle closed.</p><span class="bh-tag">Early entry</span></article>
    <article class="bh-tile bh-score"><h2>4 · Score</h2>
      <ul><li><span>Trade result</span><b class="bh-up">${sampleResult}</b></li><li><span>Entry rule</span><b class="bh-down">Not followed</b></li></ul>
      <p>The win and the broken rule are kept apart.</p></article>
    <p class="bh-note">One illustrative trade, not market data or a real account.</p>
  </div>
</section>`;
}
