import assert from 'node:assert/strict';
const driver = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { chromium } = driver.default || driver;
const base = process.env.TEST_ORIGIN || 'http://127.0.0.1:8510';
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const pages=[];
async function visit(width, touch=false, reducedMotion='no-preference', query='?intro=0') {
  const page=await browser.newPage({viewport:{width,height:860},isMobile:touch,hasTouch:touch,reducedMotion});
  pages.push(page);
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.goto(base+'/'+query);
  await page.getByRole('heading',{name:query.includes('book=1') ? 'Trade Book.' : 'Trade with intent.'}).waitFor();
  return page;
}
try {
  for (const [width,touch] of [[1366,false],[390,true],[320,true]]) {
    const page = await visit(width,touch);
    const art=page.locator('.particle-field');
    const group=art.locator(touch?'.particle-mobile':'.particle-desktop');
    assert.equal(await art.getAttribute('aria-hidden'),'true');
    assert.ok(await group.isVisible());
    assert.equal(await group.locator('[data-mark]').count(),touch?8:13);
    assert.equal(await page.locator('#trade-book .ed-book').count(),0);
    const rect=await art.boundingBox();
    assert.ok(rect.width>=220 && rect.x>=0 && rect.x+rect.width<=width+1);
    assert.ok(Math.abs(rect.width/rect.height - 704/460)<.03);
    const start=page.getByRole('link',{name:'Start your journal'}).first();
    assert.equal(await start.getAttribute('href'),'/auth');
    await art.locator('xpath=.').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    // No pointer event is needed before phone or desktop symbols start moving.
    await page.waitForFunction(() => {
      const mark = [...document.querySelectorAll('.particle-mark-ink')].find(n => n.getBoundingClientRect().width > 0);
      return mark && mark.getAnimations().some(a => a.animationName === 'particle-symbol-float' && a.playState === 'running')
        && parseFloat(getComputedStyle(mark).translate) !== 0;
    });
    await page.waitForFunction(()=>!document.querySelector('.particle-field')?.hasAttribute('data-animating'),{},{timeout:6000});
    const point={x:rect.width*.65,y:rect.height*.58};
    if(touch) await art.tap({position:point});
    else await art.hover({position:point});
    await page.locator('.particle-field[data-animating]').waitFor();
    await page.locator('.particle-field:not([data-animating])').waitFor();
    const candles = group.locator('[data-mark=candles]');
    const candlePosition = {x:rect.width*(touch ? .12 : .095),y:rect.height*(touch ? .435 : .399)};
    if (touch) await art.tap({position:candlePosition});
    else await art.hover({position:candlePosition});
    await candles.evaluate(node => {
      if (!node.hasAttribute('data-highlight')) throw Error('Hovered or tapped symbol is not highlighted');
    });
    if (!touch) await page.mouse.move(2,2);
    await page.waitForFunction(() => !document.querySelector('.particle-field [data-highlight]'));
    assert.ok((await page.evaluate(()=>document.documentElement.scrollWidth))<=width+1);
    await page.close();
  }
  const reduced=await visit(390,true,'reduce');
  const art=reduced.locator('.particle-field');
  await art.tap();
  assert.equal(await art.getAttribute('data-animating'),null);
  assert.equal(await art.locator('.particle-mobile .particle-mark-ink').first().evaluate(mark=>getComputedStyle(mark).animationName),'none');
  assert.ok(await art.locator('.particle-rest').isVisible());
  assert.equal(await reduced.locator('#pendulum').count(),1);
  const legacy=await visit(1280,false,'reduce','?intro=0&book=1');
  assert.equal(await legacy.locator('#trade-book .ed-book').count(),1);
  assert.equal(await legacy.locator('.particle-field').count(),0);
  console.log('Desktop, phone, compact phone, pointer/tap, reduced motion, legacy book and layout passed.');
} finally {await browser.close();}
