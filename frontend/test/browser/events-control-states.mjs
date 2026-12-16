import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const origin = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';

try {
  for (const [width, dark] of [[1280, false], [390, true]]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
    await page.addInitScript((dark) => {
      if (dark) document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('dark'));
    }, dark);
    await page.goto(origin + '/test/browser/events-discover-layout.html');
    await page.getByLabel('Filter events', { exact: true }).click();
    for (const name of ['Next 7 days', 'My events', 'From people I follow', 'Saved']) {
      const checkbox = page.getByRole('checkbox', { name, exact: true });
      const aligned = await checkbox.evaluate(input => {
        const text = document.createRange();
        text.selectNode(input.labels[0].lastChild);
        const label = text.getBoundingClientRect(), box = input.getBoundingClientRect();
        return label.left > box.right && Math.abs((label.top + label.height / 2) - (box.top + box.height / 2)) <= 3;
      });
      assert.ok(aligned, name + ' sits beside its checkbox');
    }
    const week = page.getByRole('checkbox', { name: 'Next 7 days', exact: true });
    const label = page.locator('.ev-filter-panel label.ev-check').filter({ has: week });
    const box = await label.boundingBox();
    await label.click({ position: { x: 45, y: box.height / 2 } });
    assert.ok(await week.isChecked());

    await page.goto(origin + '/test/browser/events-control-states.html');
    const submit = page.getByRole('button', { name: 'Request to join', exact: true });
    assert.equal(await submit.locator('.ev-ico[aria-hidden=true] svg').count(), 1);
    const original = await submit.evaluate(el => getComputedStyle(el).backgroundColor);
    await submit.click();
    const withdraw = page.getByRole('button', { name: 'Withdraw request', exact: true });
    assert.match(await withdraw.getAttribute('class'), /btn-danger/);
    assert.notEqual(await withdraw.evaluate(el => getComputedStyle(el).backgroundColor), original);
    await withdraw.click();
    await submit.waitFor();

    const permissions = page.getByRole('tab', { name: 'Permissions' });
    await permissions.click();
    const ownAvatar = page.locator('.ev-guest').filter({ has: page.getByText('Test Host', { exact: true }) }).locator('.ev-av');
    await ownAvatar.locator('img').waitFor();
    assert.equal(await ownAvatar.locator('[data-avatar-text]').isVisible(), false);
    const coAvatar = page.locator('.ev-guest').filter({ has: page.getByText('Co Host', { exact: true }) }).locator('.ev-av');
    assert.equal(await coAvatar.locator('img').count(), 0);
    assert.equal(await coAvatar.locator('span').isVisible(), true);
    const guests = page.getByRole('tab', { name: 'Guests', exact: true });
    assert.equal(await guests.locator('.ev-ico[aria-hidden=true] svg').count(), 1);
    const messages = page.getByRole('tab', { name: 'Messages' });
    await messages.click();
    await page.getByText(/Sent by Event host · 5 guests awaiting approval/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Send message' }).locator('.ev-ico[aria-hidden=true] svg').count(), 1);
    const guestBadge = guests.locator('.ev-tab-badge');
    assert.equal(await guestBadge.textContent(), '1');
    assert.match(await guestBadge.getAttribute('class'), /needs-review/);
    assert.equal(await guests.locator('[data-badge-description]').textContent(), '1 request awaiting approval');
    assert.equal(await page.getByRole('tab', { name: 'Check-in' }).locator('.ev-tab-badge').textContent(), '1');
    assert.equal(await page.getByRole('tab', { name: 'Form' }).locator('.ev-tab-badge').textContent(), '1');
    assert.match(await page.getByRole('tab', { name: 'Messages' }).locator('.ev-tab-badge').getAttribute('class'), /is-dot/);
    assert.equal(await page.getByRole('tab', { name: 'Overview' }).locator('.ev-tab-badge').isVisible(), false);
    await page.getByRole('tab', { name: 'Permissions' }).click();
    const switchbox = page.getByRole('checkbox', { name: 'Co-hosts can invite team' });
    assert.ok(await switchbox.evaluate(input => {
      const box = input.getBoundingClientRect(), text = input.nextElementSibling.getBoundingClientRect();
      return text.left > box.right && Math.abs(text.y + text.height / 2 - box.y - box.height / 2) < 2;
    }), 'Host switch label and hint sit beside the checkbox');
    await switchbox.locator('xpath=following-sibling::span').click();
    await page.waitForFunction(() => window.lastSwitchRequest?.cohostCanInvite === true);
    assert.equal(await switchbox.isChecked(), true);
    await switchbox.focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.lastSwitchRequest?.cohostCanInvite === false);
    assert.equal(await switchbox.isChecked(), false);
    await guests.click();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#event-manage-guests .ev-tab-badge')?.textContent === '2');
    assert.doesNotMatch(await guestBadge.getAttribute('class'), /needs-review/);
    const checkedGuest = page.locator('.ev-guest').filter({ hasText:'Checked-in attendee' });
    await checkedGuest.getByRole('button', {name:'Undo check-in',exact:true}).click();
    await checkedGuest.getByText('Going', {exact:true}).waitFor();
    await page.getByRole('tab', { name: 'Check-in', exact:true }).locator('.ev-tab-badge').waitFor({ state:'hidden' });
    assert.equal(await guestBadge.textContent(), '2');
    const removeGuest = checkedGuest.getByRole('button', { name: 'Remove registration: Checked-in attendee', exact: true });
    page.once('dialog', dialog => dialog.dismiss());
    await removeGuest.click();
    assert.equal(await page.evaluate(() => window.lastRemoval), undefined);
    page.once('dialog', dialog => dialog.accept());
    await removeGuest.click();
    await removeGuest.waitFor({ state:'detached' });
    const removal = await page.evaluate(() => window.lastRemoval);
    assert.equal(removal.confirm, true);
    assert.equal(removal.registrationUpdatedAt, '2026-12-16T10:05:00.000Z');
    await page.getByRole('tab', { name: 'Check-in', exact:true }).locator('.ev-tab-badge').waitFor({ state:'hidden' });
    const side = page.locator('#event [data-side]');
    for (const {variant, heading, expected, absent} of [
      {variant:'approval', heading:'Ask to join', expected:'The host reviews each request.', absent:'2 going'},
      {variant:'going-count', heading:'Ask to join', expected:'2 going'},
      {variant:'open', heading:'Register', expected:'Register', absent:'The host reviews each request.'},
      {variant:'online-with-link', heading:'You’re in', expected:'Join meeting', absent:/host hasn’t added/},
      {variant:'online-no-link', heading:'You’re in', expected:/host hasn’t added/, absent:'Join meeting'},
    ]) {
      await page.goto(origin + '/test/browser/events-control-states.html?registration=' + variant);
      await side.getByRole('heading', {name:heading, exact:true}).waitFor();
      await side.getByText(expected, {exact:true}).last().waitFor();
      if(absent) assert.equal(await side.getByText(absent, {exact:true}).count(), 0);
      assert.equal(await side.evaluate(card => [...card.childNodes].some(
        node => node.nodeType === Node.TEXT_NODE && node.textContent.trim() === 'null')), false, variant);
    }
    await page.goto(origin + '/test/browser/events-control-states.html?broken-photo');
    await permissions.click();
    await ownAvatar.locator('[data-avatar-text]').waitFor();
    assert.equal(await ownAvatar.locator('img').isVisible(), false);
    await page.close();
  }
  console.log('Event filter alignment, RSVP action color and management badges passed on desktop and mobile.');
} finally { await browser.close(); }
