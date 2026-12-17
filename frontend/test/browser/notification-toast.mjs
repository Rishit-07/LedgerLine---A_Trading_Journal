// Run against the frontend Vite server with Playwright available.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const origin = process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187';
try {
  for (const width of [320, 1280]) {
    const reduced = width === 320;
    const page = await browser.newPage({ viewport: { width, height: 760 }, hasTouch: reduced, isMobile: reduced, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.goto(origin + '/test/browser/notification-inbox.html');
    const inbox = page.getByRole('region', { name: 'Inbox' });
    const actions = inbox.locator('summary[aria-label="More inbox actions"]');
    await actions.click();
    await inbox.getByRole('button', { name: 'Mark all read' }).click();
    const stack = page.getByRole('region', { name: 'Messages' });
    const cards = stack.locator('[data-notif-toast]');
    const success = cards.filter({ hasText: 'All marked read.' });
    await success.waitFor();
    assert.equal(await success.locator('svg.notif-toast-check').count(), 1);
    assert.equal(await success.locator('svg.notif-toast-check path').evaluate((icon) => getComputedStyle(icon).animationName), reduced ? 'none' : 'notif-toast-check');
    assert.equal(await success.locator('svg.notif-toast-check circle').evaluate((icon) => getComputedStyle(icon).animationName), reduced ? 'none' : 'notif-toast-check');
    await page.evaluate(async () => {
      const { toast } = await import('/src/features/notifications/toast.js');
      toast('More information that stays visible even while other messages are showing.');
      toast('Could not do that. Try again.');
    });
    assert.equal(await cards.count(), 3);
    assert.equal(await cards.last().locator('svg.notif-toast-check').count(), 0);
    await page.getByRole('log', { name: 'Status messages' }).getByText('All marked read.', { exact: true }).waitFor({ state: 'attached' });
    if (!reduced) await page.waitForTimeout(280);
    const collapsed = await cards.evaluateAll((nodes) => nodes[1].getBoundingClientRect().top - nodes[0].getBoundingClientRect().bottom);
    assert.ok(collapsed < 0, 'cards overlap only at the edges while idle');
    const dismiss = stack.getByRole('button', { name: 'Dismiss message' });
    await dismiss.first().focus();
    if (!reduced) await page.waitForTimeout(240);
    const expanded = await cards.evaluateAll((nodes) => nodes[1].getBoundingClientRect().top - nodes[0].getBoundingClientRect().bottom);
    assert.ok(expanded >= 5, 'focus opens space between the cards');
    for (const box of await dismiss.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))) {
      assert.ok(box.width >= (reduced ? 43.9 : 33.9) && box.x >= 0 && box.right <= width && box.bottom <= 760);
    }
    await page.waitForTimeout(5400);
    assert.equal(await cards.count(), 3, 'focusing a toast pauses the timeouts');
    await page.keyboard.press('Enter');
    assert.equal(await cards.count(), 2);
    assert.equal(await dismiss.first().evaluate((node) => node === document.activeElement), true);
    await actions.focus();
    if (!reduced) await page.mouse.move(2, 2);
    await stack.waitFor({ state: 'hidden', timeout: 6000 });
    console.log(`Notification toast stack, checkmark, dismissal and expiry passed at ${width}px.`);
    await page.close();
  }
} finally {
  await browser.close();
}
