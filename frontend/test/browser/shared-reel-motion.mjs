import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const origin = process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187';
try {
  for (const reduced of [false, true]) {
    const page = await browser.newPage({ reducedMotion: reduced ? 'reduce' : 'no-preference', viewport: { width: reduced ? 390 : 1170, height: 760 } });
    await page.goto(origin + '/test/browser/shared-reel-motion.html');
    await page.waitForSelector('[data-ready]', { state: 'attached', timeout: 5000 });
    await page.getByRole('button', { name: 'Roll' }).click();
    const value = page.locator('#value');
    if (!reduced) {
      await value.locator('.mi-count-active').waitFor({ state: 'attached' });
      assert.equal(await value.locator('.mi-count').getAttribute('aria-hidden'), 'true');
      assert.equal(await value.locator('.mi-count-value').textContent(), '$−1,204.05');
      assert.equal(await value.locator('.mi-reel-track').count(), 6);
      assert.equal(await value.locator('.mi-reel-track').first().evaluate(track => track.getAnimations().length), 1);
    }
    await value.locator('.mi-count').waitFor({ state: 'detached' });
    assert.equal(await value.textContent(), '$−1,204.05');

    const heading = page.getByRole('heading', { name: 'Plainly answered.' });
    await heading.scrollIntoViewIfNeeded();
    if (!reduced) await heading.locator('.decode-effect').first().waitFor({ state: 'attached' });
    assert.equal(await heading.count(), 1);
    await heading.locator('.decode-effect').first().waitFor({ state: 'detached' });
    assert.equal(await heading.count(), 1);

    await page.getByRole('button', { name: 'Theme' }).click();
    await page.locator('html.dark').waitFor({ state: 'attached' });
    if (!reduced) {
      await page.locator('html.theme-ink-active').waitFor({ state: 'attached' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
    }
    await page.locator('.theme-ink-definitions').waitFor({ state: 'detached' });
    assert.equal(await page.locator('html.dark').count(), 1);
    await page.close();
  }
  console.log('Metric reels, accessible headline decode and ink wipe verified in Chromium.');
} finally { await browser.close(); }
