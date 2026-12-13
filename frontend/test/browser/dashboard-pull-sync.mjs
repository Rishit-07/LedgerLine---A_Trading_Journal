import assert from 'node:assert/strict';
const { default: puppeteer } = await import(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const host = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(host + '/test/browser/dashboard-pull-sync.html');
  await page.waitForSelector('[data-ready]');
  const height = () => page.$eval('.dash-pull-sync', el => el.getBoundingClientRect().height);
  const fixedToolbar = () => page.$eval('.dash-toolbar', el => el.getBoundingClientRect().top);
  const phase = name => page.waitForSelector('.dash-pull-sync[data-phase="' + name + '"]', { timeout: 3500 });
  const calls = () => page.evaluate(() => window.pullCalls);
  const done = success => page.evaluate(ok => window.finishSync(ok), success);
  const swatch = await page.$eval('[data-dash-date]', el => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + 24), y: Math.round(r.top + 6) };
  });
  const session = await page.createCDPSession();
  const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1 }],
  });
  const begin = async () => {
    await page.$eval('.dash-content', el => { el.scrollTop = 0; });
    await touch('touchStart', swatch.x, swatch.y);
  };
  const move = (dx, dy) => touch('touchMove', swatch.x + dx, swatch.y + dy);
  const end = () => touch('touchEnd');
  assert.equal(await height(), 0);
  const toolbar = await fixedToolbar();
  // Light pulls, cancelled drags and sideways gestures never fetch.
  await begin(); await move(0, 66); await phase('pull'); await end();
  await page.waitForFunction(() => document.querySelector('.dash-pull-sync').offsetHeight === 0);
  await begin(); await move(60, 9); await end();
  // Allow Chromium’s native scroll gesture to finish before a fresh drag.
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(await calls(), 0);
  await begin(); await move(0, 132); await phase('armed'); await touch('touchCancel');
  await page.waitForFunction(() => document.querySelector('.dash-pull-sync').offsetHeight === 0);
  assert.equal(await calls(), 0);
  // A real touch drag at the top performs exactly one refresh.
  await begin(); await move(0, 130); await phase('armed');
  assert.equal(await fixedToolbar(), toolbar);
  assert.ok(await height() > 100); assert.equal(await calls(), 0);
  await end(); await phase('loading'); assert.equal(await calls(), 1);
  await begin(); await move(0, 140); await end();
  assert.equal(await calls(), 1);
  await done(true); await phase('done');
  assert.match(await page.$eval('[data-recent-list]', el => el.innerText), /ES/);
  assert.equal(await fixedToolbar(), toolbar);
  await page.waitForFunction(() => document.querySelector('.dash-pull-sync').offsetHeight === 0);
  // Error leaves existing data visible and permits a later retry.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await begin(); await move(0, 132); await phase('armed'); await end(); await phase('loading');
  assert.equal(await page.$eval('.dash-pull-sync-paper', el => el.getAnimations().length), 0);
  await done(false); await phase('error');
  assert.match(await page.$eval('[data-recent-list]', el => el.innerText), /ES/);
  await page.waitForFunction(() => document.querySelector('.dash-pull-sync').offsetHeight === 0);
  await begin(); await move(0, 134); await phase('armed'); await end(); await phase('loading');
  assert.equal(await calls(), 3);
  await page.evaluate(() => window.endRoute());
  await done(true);
  assert.equal(await page.$('.dash-pull-sync'), null);
  await page.setViewport({ width: 1100, height: 760, hasTouch: true });
  await page.goto(host + '/test/browser/dashboard-pull-sync.html');
  await page.waitForSelector('[data-ready]');
  assert.equal(await page.$eval('.dash-pull-sync', el => getComputedStyle(el).display), 'none');
  assert.equal(await calls(), 0);
  assert.deepEqual(errors, []);
  console.log('Dashboard touch gesture, fixed toolbar, live data, retry, reduced motion, and route cleanup passed.');
} finally { await browser.close(); }
