import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const base=process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
try {
  for(const width of [320,390,1280]) {
    const phone=width<500;
    const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce',isMobile:phone,hasTouch:phone});
    await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    await page.goto(base+'/?intro=0');
    await page.getByRole('heading',{name:'Trade with intent.'}).waitFor();
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>/classic-landing|ScrollTrigger/.test(r.name))),false);
    const targets=await page.locator('.lp-top .lp-nav a').evaluateAll(links=>links.map(a=>a.getBoundingClientRect().height));
    if(phone) assert.ok(targets.length===5&&targets.every(h=>h>=40));
    const signIn=page.locator('.lp-top a[data-public-account]');
    assert.equal(await signIn.getAttribute('href'),'/auth');
    assert.equal(await signIn.isVisible(),true);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Skip to main content');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'main-content');
    await page.waitForFunction(()=>document.querySelector('.ac-wheel')?.hasAttribute('data-ac-mounted'));
    const dots=page.locator('.ac-wheel .ac-dot');
    for(const dot of await dots.all()) {
      const box=await dot.boundingBox();
      assert.ok(box.width>=(phone?39.5:32)&&box.height>=(phone?39.5:32), `${width}px: ${JSON.stringify(box)}`);
      assert.ok(box.x>=0&&box.x+box.width<=width);
    }
    await page.getByRole('button',{name:'Show Journal',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Show Journal',exact:true}).getAttribute('aria-pressed'),'true');

    await page.goto(base+'/auth');
    await page.locator('input[type=email]').first().waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Skip to main content');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.matches('main.auth-page')),true);
    await page.close();
  }
  const intro=await browser.newPage({viewport:{width:390,height:860}});
  await intro.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await intro.goto(base+'/');
  await intro.locator('[data-skip-intro]').waitFor();
  await intro.keyboard.press('Tab');
  assert.equal(await intro.evaluate(()=>document.activeElement.textContent),'Skip to main content');
  await intro.keyboard.press('Enter');
  assert.equal(await intro.evaluate(()=>document.activeElement.id),'main-content');
  assert.equal(await intro.locator('[data-skip-intro]').count(),0);
  await intro.close();
  console.log('Responsive tap targets, functional skip links, and deferred landing assets passed at 320, 390, and 1280 pixels.');
} finally {await browser.close();}
