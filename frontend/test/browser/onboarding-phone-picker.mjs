import assert from 'node:assert/strict';

const { launch } = await import(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const browser = await launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
try {
  const url = (process.env.TEST_ORIGIN || 'http://127.0.0.1:5173') + '/test/browser/onboarding-phone-picker.html';
  for (const [width, height] of [[1366, 768], [390, 700], [320, 568]]) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewport({ width, height });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(url);
    await page.waitForSelector('.phone-country');
    await page.click('.phone-country');
    const layout = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const pop = rect('.phone-pop');
      const list = document.querySelector('.phone-list');
      return {
        belowField: pop.top >= rect('#onboarding-phone').bottom,
        beforeNotice: pop.bottom <= rect('#onboarding-phone-notice').top,
        beforeActions: pop.bottom <= rect('.onboarding-controls').top,
        fits: pop.left >= 0 && pop.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth,
        scrollable: list.scrollHeight > list.clientHeight,
        focused: document.activeElement.type === 'search',
      };
    });
    assert.ok(Object.values(layout).every(Boolean), JSON.stringify({ width, ...layout }));
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('.phone-country', (el) => el === document.activeElement && el.ariaExpanded === 'false'), true);
    await page.click('.phone-country');
    await page.type('.phone-pop input', '+91');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval('.phone-country', (el) => el.ariaLabel), 'Country code: India +91');
    assert.equal(await page.$eval('#onboarding-phone', (el) => el === document.activeElement), true);
    await page.type('#onboarding-phone', '9876543210');
    await page.click('[data-onboarding-next]');
    await page.waitForSelector('[data-onboarding-panel="2"]:not([hidden])');
    assert.equal(await page.evaluate(() => window.lastSaved.contactPhone), '+919876543210');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('Onboarding picker stays clear of the form actions and saves the selected dial code at 320, 390 and 1366px.');
} finally {
  await browser.close();
}
