/* Start Vite against frontend/, then run with Playwright and Chromium available. */
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const url=(process.env.LEDGERLINE_TEST_ORIGIN||'http://127.0.0.1:5187')+'/test/browser/mobile-toolbar.html';
try{
  for(const width of [320,390,1280]){
    const mobile=width<=760;
    const page=await browser.newPage({viewport:{width,height:700},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url);
    await page.waitForSelector('[data-fixture-ready]',{state:'attached'});
    const top=page.locator('.dash-toolbar');
    const trigger=page.getByRole('button',{name:'Search or jump to a page'});
    assert.equal(await trigger.locator('span').isVisible(),!mobile);
    assert.equal(await trigger.locator('kbd').isVisible(),!mobile);
    if(mobile){
      const triggerBox=await trigger.boundingBox();
      assert.ok(triggerBox.width>=44&&triggerBox.width<=46, 'icon is a compact touch target');
      const scrollbar=page.locator('.workspace-content');
      const menu=page.locator('.dash-sidebar');
      const contentGap=await scrollbar.evaluate(el=>Number.parseFloat(getComputedStyle(el).paddingBlockStart));
      assert.ok(contentGap<=8, 'compact top seam');
      const before=await top.boundingBox(), menuBefore=await menu.boundingBox();
      assert.ok(before.x>=0&&before.x+before.width<=width&&before.height<70);
      await scrollbar.evaluate(el=>{el.scrollTop=400;});
      await page.waitForFunction(()=>document.querySelector('.workspace-content').scrollTop>=400);
      assert.deepEqual(await top.boundingBox(),before,'toolbar stays fixed while content scrolls');
      assert.deepEqual(await menu.boundingBox(),menuBefore,'bottom menu stays fixed while content scrolls');
      await trigger.tap();
    }else{
      assert.ok((await trigger.boundingBox()).width>250,'desktop finder keeps its existing width');
      await page.keyboard.press('Control+k');
    }
    const dialog=page.getByRole('dialog',{name:'Jump to a page'});
    const input=dialog.getByRole('searchbox',{name:'Search pages'});
    await dialog.waitFor();
    assert.ok(await input.evaluate(el=>el===document.activeElement));
    if(mobile){
      const box=await dialog.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=width&&box.width<=340&&box.height<=320&&box.y<90,'compact finder opens near top without clipping');
    }
    await input.fill('billing');
    assert.ok(await dialog.getByRole('link',{name:'Subscriptions'}).isVisible());
    await input.press('ArrowDown');
    assert.ok(await dialog.getByRole('link',{name:'Subscriptions'}).evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    if(mobile)assert.ok(await trigger.evaluate(el=>el===document.activeElement));
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS: fixed mobile shell, compact page finder, ranking and keyboard controls at 320px, 390px and 1280px');
}finally{await browser.close();}
