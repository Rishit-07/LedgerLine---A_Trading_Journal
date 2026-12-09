// Start Vite against frontend/, then run with Playwright available.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const origin = process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187';
try {
  for (const touch of [false, true]) {
    const context = await browser.newContext({ viewport: { width: touch ? 320 : 1366, height: 860 }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    await page.goto(origin + '/test/browser/notification-inbox.html');
    const inbox = page.getByRole('region', { name:'Inbox' });
    const filter = inbox.locator('summary').filter({ has: page.locator('.route-filter-count') }).first();
    const actions = inbox.locator('summary[aria-label="More inbox actions"]');
    const categories = inbox.getByRole('group', { name:'Filter notifications' });
    const more = inbox.getByRole('group', { name:'More inbox actions' });
    const mark = more.getByRole('button', { name:'Mark all read' });
    const remove = more.getByRole('button', { name:'Delete read' });
    await filter.waitFor({ state:'visible' });
    assert.equal(await inbox.getByText('You have 1 unread notification.').count(), 1);
    assert.equal(await categories.isVisible(), false);
    assert.equal(await more.isVisible(), false);
    if (touch) for (const control of [filter, actions]) {
      const box = await control.boundingBox(); assert.ok(box.width >= 44 && box.height >= 44);
    }
    await filter.click();
    assert.equal(await categories.getByRole('button').count(), 7);
    if (touch) {
      const box = await categories.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 320, JSON.stringify(box));
      assert.ok((await categories.getByRole('button', { name:'Community' }).boundingBox()).height >= 44);
    }
    await categories.getByRole('button', { name:'Community' }).click();
    await inbox.getByText('Showing: Community', { exact:true }).waitFor();
    await inbox.getByText('Community activity', { exact:true }).waitFor();
    assert.equal(await inbox.getByText('Account activity', { exact:true }).count(), 0);
    assert.equal(await filter.evaluate(el => el === document.activeElement), true);
    await filter.click();
    assert.equal(await categories.getByRole('button', { name:'Community' }).getAttribute('aria-pressed'), 'true');
    await categories.getByRole('button', { name:'Account', exact:true }).focus();
    await page.keyboard.press('Escape');
    assert.equal(await categories.isVisible(), false);
    assert.equal(await filter.evaluate(el => el === document.activeElement), true);
    await filter.click();
    await actions.click();
    assert.equal(await categories.isVisible(), false);
    assert.equal(await more.isVisible(), true);
    await mark.click();
    await inbox.getByText('Nothing unread.', { exact:true }).waitFor();
    assert.equal(await actions.evaluate(el => el === document.activeElement), true);
    await actions.click();
    assert.equal(await mark.isDisabled(), true);
    page.once('dialog', dialog => dialog.dismiss());
    await remove.click();
    assert.equal(await page.evaluate(() => notificationRequests.filter(r => r.method === 'POST').length), 1);
    page.once('dialog', dialog => dialog.accept());
    await remove.click();
    await inbox.getByText('You are all caught up. Nothing new here.', { exact:false }).waitFor();
    assert.deepEqual(await page.evaluate(() => notificationRequests.filter(r => r.method === 'POST').map(r => r.data.action)), ['read_all','clear_read']);
    await page.getByRole('tab', { name:'Settings', exact:true }).click();
    await page.getByRole('heading', { name:'Notification settings', exact:true }).waitFor();
    assert.equal(await inbox.isVisible(), false);
    assert.deepEqual(errors, []);
    console.log(touch ? 'Notification Inbox touch checks passed' : 'Notification Inbox desktop checks passed');
    await context.close();
  }
} finally { await browser.close(); }
