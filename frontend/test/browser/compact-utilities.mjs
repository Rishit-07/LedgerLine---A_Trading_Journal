// Start Vite against frontend/, then run with Playwright available.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const url = (process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187') + '/test/browser/compact-utilities.html';
const get = (page, id) => page.locator('#' + id);
const compact = (page, id) => get(page, id).evaluate(el => el.hasAttribute('data-compact-utility'));
const hint = (page, id) => get(page, id).locator('[data-compact-label]').evaluate(label => getComputedStyle(label).clipPath);
const size = (page, id) => get(page, id).evaluate(el => el.getBoundingClientRect().width);
const waitCompact = (page, id, wanted) => page.waitForFunction(([id, wanted]) => document.getElementById(id).hasAttribute('data-compact-utility') === wanted, [id, wanted]);

try {
  for (const touch of [false, true]) {
    const context = await browser.newContext(touch ? { viewport: { width: 390, height: 860 }, hasTouch: true, isMobile: true } : { viewport: { width: 1536, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    await page.goto(url);
    await waitCompact(page, 'refresh', true);
    for (const id of ['refresh', 'utility-search', 'csv', 'edit', 'copy', 'share', 'explicit', 'close']) assert.ok(await compact(page, id), id);
    for (const id of ['primary-search', 'customize', 'delete', 'opt-out', 'toggle', 'pdf', 'alternative']) assert.ok(!(await compact(page, id)), id);
    assert.equal(await page.getByRole('button', { name:'Copy link', exact:true }).count(), 1);
    assert.equal(await hint(page, 'refresh'), 'inset(50%)');
    assert.ok(await size(page, 'refresh') >= (touch ? 44 : 30));
    assert.ok(await size(page, 'refresh') < 48);
    await get(page, 'refresh').focus();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#refresh [data-compact-label]')).clipPath === 'none');
    const box = await get(page, 'refresh').locator('[data-compact-label]').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width, 'keeps hint in viewport');
    await page.keyboard.press('Escape');
    assert.equal(await hint(page, 'refresh'), 'inset(50%)');
    assert.equal(await page.getByRole('button', { name:'Refresh', exact:true }).count(), 2);
    await get(page, 'alternative').evaluate(el => el.remove());
    await waitCompact(page, 'pdf', true);
    assert.equal(await page.getByRole('link', { name:'Download PDF', exact:true }).getAttribute('download'), '');
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    const fg = await get(page, 'copy').locator('svg').evaluate(el => getComputedStyle(el).stroke);
    assert.notEqual(fg, 'none');
    await page.getByRole('button', { name:'Copy link', exact:true }).click();
    await waitCompact(page, 'copy', false);
    assert.equal(await page.getByRole('button', { name:'Link copied', exact:true }).count(), 1);
    await get(page, 'open').click();
    await page.getByRole('button', { name:'Close', exact:true }).click();
    assert.equal(await page.getByRole('dialog', { name:'Invite to a club' }).count(), 0);
    assert.deepEqual(errors, []);
    console.log(touch ? 'Touch utility controls passed' : 'Desktop utility controls passed');
    await context.close();
  }
} finally {
  await browser.close();
}
