/* Start Vite against frontend/, then run with Playwright available. */
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  args: ['--no-sandbox'],
});
const url = (process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187') + '/test/browser/optimistic-feed.html';

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  await page.goto(url);
  const up = page.getByRole('button', {name:'Upvote', exact:true});
  const down = page.getByRole('button', {name:'Downvote', exact:true});
  const post = page.locator('.general-post');
  const agree = post.locator('[data-general-op=react-agree]');
  const save = post.locator('[data-general-op=save]');
  const score = () => post.locator('.general-score').textContent();
  const clickAgain = selector => page.locator(selector).evaluate(button => button.click());
  const waitAttr = (locator, attr, value) => locator.evaluate((el, {attr,value}) => {
    if(el.getAttribute(attr)===value)return;
    return new Promise(resolve => {
      const ob = new MutationObserver(() => {
        if(el.getAttribute(attr)===value){ob.disconnect();resolve();}
      });
      ob.observe(el,{attributes:true});
    });
  }, {attr,value});

  await up.click();
  assert.equal(await score(), '11');
  assert.equal(await up.getAttribute('aria-pressed'), 'true');
  assert.equal(await down.getAttribute('aria-disabled'), 'true');
  await clickAgain('[data-general-op=down]');
  assert.equal(await page.evaluate(() => mockFeed.pending.length), 1);
  await page.evaluate(() => mockFeed.pending.shift().reject(new Error('Vote could not be saved.')));
  await waitAttr(up,'aria-disabled','false');
  assert.equal(await score(),'10');
  assert.equal(await up.getAttribute('aria-pressed'),'false');
  assert.equal(await page.getByRole('status').textContent(),'Vote could not be saved.');
  assert.equal(await up.evaluate(el=>document.activeElement===el),true);

  await agree.click();
  assert.equal(await agree.getAttribute('aria-pressed'),'true');
  assert.match(await agree.textContent(), /3$/);
  // Redraw while a request is waiting. The projection and in-flight lock survive.
  await page.evaluate(() => fixtureFeed.refresh({quiet:true}));
  assert.equal(await agree.getAttribute('aria-pressed'),'true');
  assert.equal(await agree.getAttribute('aria-disabled'),'true');
  await clickAgain('[data-general-op=react-agree]');
  assert.equal(await page.evaluate(() => mockFeed.pending.length), 1);
  await save.click();
  assert.equal(await save.textContent(),'Saved');
  await page.evaluate(() => {
    mockFeed.model.posts[0].myReactions=['agree'];
    mockFeed.model.posts[0].reactions.agree=4; // Server includes another viewer's reaction.
    mockFeed.pending.shift().resolve({ok:true});
  });
  await waitAttr(agree,'aria-disabled','false');
  assert.match(await agree.textContent(),/3$/); // One reconciliation after the current batch.
  await page.evaluate(() => mockFeed.pending.shift().reject(new Error('Saving is unavailable.')));
  await page.waitForFunction(() => document.querySelector('[data-general-op=react-agree]').textContent.endsWith('4'));
  assert.equal(await save.textContent(),'Save');
  assert.equal(await save.getAttribute('aria-pressed'),'false');

  await page.goto(url+'?legacy');
  const like = post.locator('[data-general-op=like]');
  await like.click();
  assert.equal(await like.textContent(),'4 likes');
  assert.equal(await like.getAttribute('aria-pressed'),'true');
  await page.evaluate(() => {
    mockFeed.model.posts[0].liked=true;
    mockFeed.model.posts[0].likes=5;
    mockFeed.pending.shift().resolve({ok:true});
  });
  await page.waitForFunction(() => document.querySelector('[data-general-op=like]').textContent==='5 likes');
  assert.deepEqual(errors,[]);
  console.log('PASS: optimistic feed, rollback, duplicate guard, retained state across redraw, and server reconciliation');
} finally { await browser.close(); }
