import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const base = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const requests = [], errors = [];
  page.on('request', request => requests.push(request.url()));
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === base && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Skip intro' }).waitFor();
  assert.equal(requests.some(url => new URL(url).pathname.startsWith('/api/')), false, 'Fresh homepage should not warm the production backend or send analytics');
  assert.equal(requests.some(url => /pendulum-3d/.test(url)), false, 'Do not load 3D while it is below the viewport');
  await page.getByRole('button', { name: 'Essential only' }).click();
  await page.getByRole('button', { name: 'Skip intro' }).click();
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Trade\s*Book/i);
  assert.equal(await page.locator('html[data-intro-startup]').count(), 0);
  await page.locator('#pendulum [data-pd]').scrollIntoViewIfNeeded();
  await page.locator('#pendulum.pd-3d').waitFor({ timeout: 15000 });
  assert.equal(await page.locator('#pendulum [data-pd-canvas]').evaluate(canvas => {
    const gl = canvas.getContext('webgl2');
    return Boolean(gl && !gl.isContextLost() && canvas.width > 0 && canvas.height > 0);
  }), true);
  assert.deepEqual(errors, []);
  await page.goto(base);
  await page.getByRole('button', { name: 'Skip intro' }).waitFor();
  await page.evaluate(() => window.scrollBy({ top: 200, behavior: 'instant' }));
  await page.waitForFunction(() => Number(document.querySelector('.letter-aperture')?.getAttribute('opacity')) > 0);
  assert.equal(await page.locator('html[data-intro-startup]').count(), 0, 'The scroll reveal restores normal chapter layout');
  console.log('Fresh mobile homepage stays off the API; Skip returns focus and the pendulum renders with WebGL2.');
} finally { await browser.close(); }
