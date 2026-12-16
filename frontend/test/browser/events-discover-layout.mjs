import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const host=process.env.TEST_ORIGIN||'http://127.0.0.1:5173';
try {
  for (const viewport of [{width: 1920, height: 807}, {width: 390, height: 700}]) {
    const narrow = viewport.width < 900;
    const page = await browser.newPage({viewport, reducedMotion:'reduce', hasTouch:narrow, isMobile:narrow});
    const errors=[];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://tile.openstreetmap.org/**', route => route.abort());
    await page.goto(host+'/test/browser/events-discover-layout.html');
    await page.locator('body[data-ready=true]').waitFor();
    const results = page.getByRole('region', {name:'Event results'});
    const timeline = page.locator('#ev-timeline');
    const search = page.getByRole('searchbox', {name:'Search events'});
    const heading = page.getByRole('heading', {name:'Discover events'});
    const world = page.getByRole('region', {name:'Globe view'});
    const saved = page.getByRole('link', {name:'Saved',exact:true});
    assert.equal(await saved.getAttribute('href'),'/events/mine?tab=saved');
    assert.equal(await saved.isVisible(),true);
    const first = page.getByRole('link', {name:/Trade meetup 0/});
    assert.equal(await first.getAttribute('href'), '/e/sample-event-0');
    assert.equal(await first.locator('.ev-going-badge > span:last-child').textContent(), 'You’re going');
    await first.locator('.ev-going-mini img:not([hidden])').waitFor();
    assert.equal(await first.locator('[data-avatar-text]').isVisible(), false);
    assert.equal(await timeline.locator('[href="/e/sample-event-1"] .ev-going-badge > span:last-child').textContent(), 'You +2 others going');
    const pending = timeline.locator('[href="/e/sample-event-2"] .ev-going-badge');
    assert.equal(await pending.textContent(), '2 going');
    assert.equal(await pending.locator('img').count(), 0);
    const map = page.getByRole('region', {name:'Map view'});
    assert.equal(await map.isVisible(), !narrow);
    assert.equal(await world.isVisible(), false);
    if (!narrow) {
      const [mapBox, timelineBox] = await Promise.all([map.boundingBox(), first.boundingBox()]);
      assert.ok(mapBox.x > timelineBox.x + timelineBox.width);
      assert.ok((await search.boundingBox()).width < (await results.boundingBox()).width / 2);
    }

    const before = await search.boundingBox();
    const headingBefore = await heading.boundingBox();
    await results.focus();
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.querySelector('.ev-discover-results').scrollTop >= 220);
    const after = await search.boundingBox();
    assert.equal(after.y, before.y);
    assert.equal((await heading.boundingBox()).y, headingBefore.y);
    assert.ok((await results.boundingBox()).y > after.y + after.height);
    assert.equal(await page.locator('.workspace-content').evaluate(el => el.scrollTop), 0);

    await page.getByLabel('Filter events', {exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Done', exact:true}).isVisible(), true);
    const filterBox = await page.locator('.ev-filter-panel').boundingBox();
    assert.ok(filterBox.y >= 0 && filterBox.y + filterBox.height <= viewport.height);
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('button',{name:'Done', exact:true}).isVisible(), false);
    await page.getByRole('button', {name:'Back to top'}).click();
    assert.equal(await results.evaluate(el => el.scrollTop), 0);
    assert.equal(await heading.evaluate(el => document.activeElement === el), true);

    await search.fill('Trade meetup 13');
    assert.equal(await timeline.getByRole('link').count(), 1);
    assert.equal(await timeline.getByRole('link').first().getAttribute('href'), '/e/sample-event-13');
    await search.fill('');
    await page.getByLabel('Filter events', {exact:true}).click();
    await page.getByLabel('Event type', {exact:true}).selectOption('online');
    await page.getByRole('button',{name:'Done', exact:true}).click({timeout:4000});
    assert.equal(await timeline.getByRole('link').count(), 1);
    assert.equal(await timeline.getByRole('link').first().getAttribute('href'), '/e/sample-event-14');

    await page.getByLabel('Filter events (1 active)').click();
    await page.getByRole('button',{name:'Reset', exact:true}).click();
    await page.getByRole('button',{name:'Done', exact:true}).click({timeout:4000});
    if (narrow) {
      await page.getByRole('button',{name:'Globe',exact:true}).click();
      assert.equal(await world.isVisible(), true);
      await page.getByRole('button', {name:/events in Bengaluru/}).click();
      const cityHeading = page.getByRole('heading', {name:'Events in Bengaluru, IN'});
      assert.equal(await cityHeading.isVisible(), true);
      assert.equal(await cityHeading.evaluate(el => el === document.activeElement), true);
      assert.ok((await cityHeading.boundingBox()).y >= (await results.boundingBox()).y);
      assert.equal((await search.boundingBox()).y, before.y);
      await page.getByRole('button',{name:'Map',exact:true}).click();
    }
    const mapBadge = map.locator('[data-slug="sample-event-0"] .ev-going-badge');
    await mapBadge.locator('img:not([hidden])').waitFor();
    assert.equal(await mapBadge.locator(':scope > span:last-child').textContent(), 'You’re going');
    assert.equal(await mapBadge.locator('[data-avatar-text]').isVisible(), false);
    const shortcut = narrow ? page.getByRole('link',{name:'Saved events',exact:true}) : saved;
    assert.equal(await shortcut.getAttribute('href'), '/events/mine?tab=saved');
    await page.route('**/events/mine?tab=saved', route => route.fulfill({contentType:'text/html',body:'Saved events'}));
    await shortcut.click();
    await page.waitForURL('**/events/mine?tab=saved');
    assert.deepEqual(errors, []);
    await page.goto(host+'/test/browser/events-discover-layout.html?broken-photo');
    await page.locator('body[data-ready=true]').waitFor();
    const fallback = page.locator('#ev-timeline [href="/e/sample-event-0"] .ev-going-mini');
    assert.equal(await fallback.locator('[data-avatar-text]').isVisible(), true);
    assert.equal(await fallback.locator('img').isVisible(), false);
    await page.close();
  }
  console.log('Discover Events: fixed search and heading, one scroll region, filters, card links and city timelines pass at desktop and phone sizes.');
} finally {await browser.close();}
