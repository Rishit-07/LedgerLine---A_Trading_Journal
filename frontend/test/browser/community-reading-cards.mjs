/* Start Vite against frontend/, then run with Playwright available. */
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const url = (process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187') + '/test/browser/community-reading-cards.html';

try {
  for(const mobile of [false,true]){
    const page=await browser.newPage({
      viewport:mobile?{width:360,height:820}:{width:1080,height:860},
      hasTouch:mobile,isMobile:mobile,reducedMotion:mobile?'reduce':'no-preference',
    });
    const errors=[];
    page.on('pageerror',e=>errors.push(e));
    await page.goto(url+(mobile?'?dark':''));
    const article=page.locator('[data-general-id="19"]');
    const plain=page.locator('[data-general-id="21"]');
    await article.waitFor();
    assert.equal(await page.locator('.community-reading-card').count(),2);
    const readButton=article.getByRole('button',{name:'A repeatable post-trade review'});
    const css=await article.evaluate(el=>{
      const s=getComputedStyle(el);
      return [s.borderRadius,s.backgroundColor,s.borderColor,s.transitionDuration];
    });
    assert.equal(css[0],'28px');
    assert.equal(css[1],mobile?'rgb(28, 36, 51)':'rgb(255, 255, 255)');
    assert.equal(await plain.evaluate(el=>getComputedStyle(el).borderRadius),'18px');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.CARD_PREVIEW_DIR)await page.screenshot({path:process.env.CARD_PREVIEW_DIR+(mobile?'/club-articles-phone-dark.png':'/club-articles-desktop-light.png'),fullPage:true});
    if(mobile){
      assert.equal(css[3],'0s');
      assert.ok((await readButton.boundingBox()).height>=40);
    }else{
      await article.hover();
      await article.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
      assert.notEqual(await article.evaluate(el=>getComputedStyle(el).borderColor),css[2]);
    }
    await article.getByRole('button',{name:'Show image'}).click();
    assert.equal(await article.locator('.general-attachment img').evaluate(el=>getComputedStyle(el).borderRadius),'16px');
    await page.keyboard.press('Tab');
    await readButton.focus();
    assert.ok(await readButton.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>=2));
    await page.keyboard.press('Enter');
    const heading=page.getByRole('heading',{name:'A repeatable post-trade review',level:2});
    await heading.waitFor();
    assert.equal(await heading.evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('.community-reading-card').count(),1);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('Editorial article cards passed desktop light hover and mobile dark/reduced-motion checks.');
} finally { await browser.close(); }
