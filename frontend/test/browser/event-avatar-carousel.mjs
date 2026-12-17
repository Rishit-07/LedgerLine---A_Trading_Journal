import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const base=(process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187') + '/test/browser/event-avatar-carousel.html';
try {
  for(const mode of ['desktop','rtl','touch','reduced']){
    const touch=mode==='touch';
    const page=await browser.newPage({
      viewport:touch ? {width:390,height:844}:{width:1080,height:860},
      isMobile:touch,hasTouch:touch,reducedMotion:mode==='reduced'?'reduce':'no-preference',
    });
    page.setDefaultTimeout(6000);
    await page.route('https://tile.openstreetmap.org/**', route=>route.abort());
    await page.goto(base+(mode==='rtl'?'?rtl':''));
    const avatars=page.getByRole('group',{name:'Visible attendees'});
    const first=avatars.getByRole('img',{name:'Rishit S'});
    const last=avatars.getByRole('img',{name:'Jia Ma'});
    const count=page.getByText('+3 others going',{exact:true});
    await first.waitFor();
    assert.equal(await avatars.getByRole('img').count(),4);
    const gap=async()=>Math.abs((await first.boundingBox()).x-(await last.boundingBox()).x);
    const initial=await gap(), countX=(await count.boundingBox()).x;
    if(mode==='desktop'||mode==='rtl'){
      await avatars.hover();
      await page.waitForFunction(expected=>Math.abs(document.querySelector('[data-tone="3"]').getBoundingClientRect().x-document.querySelector('[data-tone="0"]').getBoundingClientRect().x)>expected+20,initial);
      assert.equal((await count.boundingBox()).x,countX);
      await page.mouse.move(0,0);
      await page.keyboard.press('Tab');
      await avatars.focus();
      assert.equal(await avatars.evaluate(el=>el.matches(':focus-visible')),true);
      await page.waitForFunction(expected=>Math.abs(document.querySelector('[data-tone="3"]').getBoundingClientRect().x-document.querySelector('[data-tone="0"]').getBoundingClientRect().x)>expected+20,initial);
    }else{
      assert.equal(await gap(),initial);
      assert.equal(await last.evaluate(el=>getComputedStyle(el).translate),'0px');
    }
    const strip=page.getByRole('list',{name:'Events on the map, soonest first'});
    const active=strip.locator('.ev-mc.sel');
    await active.waitFor();
    const middle=strip.locator('[data-slug="event-1"]');
    assert.equal(await middle.getByRole('link',{name:'Open'}).getAttribute('href'),'/e/event-1');
    if(!touch){
      if(mode==='reduced') assert.equal(await middle.evaluate(el=>getComputedStyle(el).translate),'none');
      else assert.equal(await middle.evaluate(el=>getComputedStyle(el).translate),'0px 4px');
      // Let initial programmatic selection settle before simulating horizontal user scrolling.
      await page.waitForTimeout(680);
      await strip.evaluate(el=>el.scrollBy({left:window.mapCardCenterOffset(el,el.children[1]),behavior:'instant'}));
      await page.waitForFunction(()=>document.querySelector('.ev-mc.sel')?.dataset.slug==='event-1');
      const delta=await strip.evaluate(el=>window.mapCardCenterOffset(el,el.children[1]));
      assert.ok(Math.abs(delta)<2, mode + ' center offset: '+delta);
      assert.equal(await middle.evaluate(el=>getComputedStyle(el).opacity),'1');
    }
    await page.close();
  }
  console.log('Event fan and map depth passed desktop, RTL, touch and reduced-motion Chromium checks.');
} finally { await browser.close(); }
