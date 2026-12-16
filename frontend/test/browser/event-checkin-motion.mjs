import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const route = (process.env.TEST_ORIGIN || 'http://127.0.0.1:5173') + '/test/browser/event-checkin-motion.html';
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport:{ width,height:900 }, reducedMotion:'no-preference' });
    await page.goto(route + '?mode=live');
    await page.getByRole('button', { name:'Slide to show QR' }).click();
    await page.getByRole('img', { name:'Ticket QR code' }).locator('canvas').waitFor();
    await page.evaluate(() => markScanned());
    await page.locator('.ev-flip-paper.is-checking-in').waitFor();
    assert.equal(await page.getByRole('img', { name:'Ticket QR code' }).count(), 0);
    assert.equal(await page.getByText('LL-DEMO').count(), 0);
    assert.equal(await page.getByRole('button', { name:'Continue' }).count(), 0);
    await page.getByText('Entry accepted').waitFor();
    assert.equal(await page.evaluate(() => motionStarted), 2);
    await page.getByRole('button', { name:'Continue' }).click();
    assert.equal(await page.locator('[data-event-title]').evaluate(node => node === document.activeElement), true);
    await page.goto(route + '?mode=checked');
    await page.getByText('Entry accepted').waitFor();
    assert.equal(await page.evaluate(() => motionStarted), 0);

    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator('.ev-flip-paper.is-checking-in').waitFor();
    assert.equal(await page.locator('canvas,.ev-flip-actions').count(), 0);
    await page.getByText('Entry accepted').waitFor();
    assert.equal(await page.evaluate(() => motionStarted), 2);
    await page.reload();
    await page.getByText('Entry accepted').waitFor();
    assert.equal(await page.evaluate(() => motionStarted), 0);
    await page.evaluate(() => localStorage.clear());
    await page.goto(route + '?mode=historical');
    await page.getByText('Entry accepted').waitFor();
    assert.equal(await page.evaluate(() => motionStarted), 0);

    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto(route + '?mode=checked');
    await page.getByRole('button', { name:'Continue' }).waitFor();
    assert.equal(await page.evaluate(() => motionStarted), 0);
    await page.close();
  }
  console.log('Event check-in motion, QR retirement, reload, and reduced motion passed on mobile and desktop.');
} finally { await browser.close(); }
