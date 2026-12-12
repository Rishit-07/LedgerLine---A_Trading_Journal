import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { invoicePdf } from '../../../backend/src/billing-ledger.js';

const { default: puppeteer } = await import(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const downloadPath = await mkdtemp(join(tmpdir(), 'll-billing-'));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
});
const host = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
try {
  const page = await browser.newPage();
  const client = await page.createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const receipts = Object.fromEntries(await Promise.all([102, 103].map(async id => [id, await invoicePdf({
    id, created_at:'2026-12-12', amount_paise:1111, currency:'USD', transaction_id:'test-' + id,
    details:{plan:'pro', method:'Crypto'},
  })])));
  for (const width of [320, 1366]) {
    await page.setViewport({ width, height: 780 });
    await page.goto(host + '/test/browser/billing-payment-history.html' + (width === 320 ? '?dark' : '') + '#invoices');
    await page.waitForSelector('body[data-ready=true]');
    assert.deepEqual(await page.$$eval('#bill-panel-invoices h2', nodes => nodes.map(n => n.textContent)),
      ['Payments and receipts','Billing details']);
    const rows = await page.$$eval('.bill-invoice', els => els.map(e => ({
      state:e.querySelector('.bill-payment-badge').textContent, actions:e.querySelectorAll('button').length,
    })));
    assert.deepEqual(rows, [
      {state:'Failed',actions:0},{state:'Pending',actions:0},{state:'Paid',actions:2},
      {state:'Refunded',actions:2},{state:'Expired',actions:0},
    ]);
    assert.ok(await page.$eval('.bill-board', e => e.scrollWidth <= e.clientWidth));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => document.querySelectorAll('[data-state=failed]').length === 2);

    if (width === 1366) {
      for (const id of [102,103]) {
        await page.evaluate(pdf => { window.fixtureReceipt = pdf; }, receipts[id].toString('base64'));
        await page.click('[aria-label="Download PDF for receipt LL-000' + id + '"]');
        const path = join(downloadPath,'Ledgerline-receipt-LL-000' + id + '.pdf');
        let pdf;
        for (let attempt=0;attempt<30&&!pdf;attempt++) {
          try { pdf=await readFile(path); } catch(error) {
            if(error.code!=='ENOENT')throw error;
            await new Promise(resolve=>setTimeout(resolve,100));
          }
        }
        assert.deepEqual(pdf,receipts[id]);
      }
      assert.deepEqual(await page.evaluate(() => window.billingRequests.filter(([path]) => path.includes('/invoice'))),
        [['/api/billing/invoice?id=102','GET'],['/api/billing/invoice?id=103','GET']]);
    }
  }
  for (const dark of [false,true]) {
    await page.setViewport({width:dark?360:1366,height:780});
    const fixture=host+'/test/browser/billing-payment-history.html?'+(dark?'dark&':'');
    for (const [state, text, tone] of [
      ['underpaid','The amount sent was short.','warning'],
      ['needs_review','The team is reviewing','warning'],
      ['confirming','Payment detected.','info'],
    ]) {
      await page.goto(fixture+'state='+state+'#plans');
      await page.waitForFunction(text=>document.querySelector('[data-bill=notice]').textContent.startsWith(text),{},text);
      const assertFeedback=async selector=>{
        const feedback=await page.$eval(selector, (el, tone) => {
          const reference=document.createElement('span');
          reference.style.color=tone==='warning'?'var(--down)':'var(--sub)';
          el.append(reference);
          const color=getComputedStyle(el).color, expected=getComputedStyle(reference).color;
          reference.remove();
          const icon=el.querySelector('svg');
          return {tone:el.dataset.tone,color,expected,icon:icon?.getAttribute('aria-hidden')??null,
            visible:el.getBoundingClientRect().height>0};
        }, tone);
        assert.equal(feedback.tone,tone);
        assert.equal(feedback.color,feedback.expected);
        assert.equal(feedback.icon,tone==='warning'?'true':null);
        assert.equal(feedback.visible,true);
      };
      await assertFeedback('[data-bill=notice]');
      await page.click('.bill-start');
      await assertFeedback('[data-bill=payment-message]');
      await page.click('[data-close-payment]');
      await page.waitForFunction(text=>document.querySelector('[data-bill=notice]').textContent.startsWith(text),{},text);
      await assertFeedback('[data-bill=notice]');
    }
  }

  await page.goto(host + '/test/browser/billing-payment-history.html?error#invoices');
  await page.waitForSelector('body[data-ready=true]');
  await page.click('[aria-label="View receipt LL-000102"]');
  await page.click('.rc-dialog .rc-actions button:first-child');
  await page.waitForFunction(() => document.querySelector('.rc-dialog [role=status]')?.textContent==='Could not load this receipt.');
  assert.equal(await page.$eval('.rc-dialog [role=status]',el=>el.dataset.tone),'warning');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label')==='View receipt LL-000102');

  await page.goto(host + '/test/browser/billing-payment-history.html?empty#invoices');
  await page.waitForSelector('.bill-payment-empty:not([hidden])');
  assert.equal(await page.$('.bill-invoice'), null);
  assert.deepEqual(errors, []);
  console.log('Billing status, section order, and separate PDF downloads passed at 320px and 1366px.');
} finally {
  await browser.close();
  await rm(downloadPath, {recursive:true,force:true});
}
