/* Start Vite against frontend/, then run with Playwright and Chromium available. */
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const url=(process.env.LEDGERLINE_TEST_ORIGIN||'http://127.0.0.1:5187')+'/test/browser/route-filters.html';
try {
  for(const width of [360,1280]){
    const page=await browser.newPage({ viewport:{width,height:760}, hasTouch:width<500, isMobile:width<500 });
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message); console.error(error);});
    const summary=(name)=>page.locator('summary[aria-label='+JSON.stringify(name)+']');
    const open=async(route,name)=>{
      await page.goto(url+'?route='+route);
      await page.waitForSelector('[data-fixture-ready]',{state:'attached'});
      const trigger=summary(name);
      const box=await trigger.boundingBox();
      const cssWidth=await trigger.evaluate(el=>Number.parseFloat(getComputedStyle(el).inlineSize));
      assert.ok(width<500 ? box.width>=44 : cssWidth>=33.5, route+' trigger sizing at '+width+' ('+box.width+' rendered, '+cssWidth+' CSS)');
      await trigger.click();
      const panel=page.locator('.route-filter[open] .route-filter-panel');
      const panelBox=await panel.boundingBox();
      assert.ok(panelBox.x>=0&&panelBox.x+panelBox.width<=width, route+' panel does not clip horizontally');
    };
    await open('history','Trade filters');
    await page.getByRole('button',{name:'Wins',exact:true}).click();
    assert.equal(await page.locator('[data-trade-table] tbody tr').count(),1);
    assert.match(await page.locator('[data-trade-table] tbody').innerText(),/WINNER/);
    assert.equal(await page.getByRole('button',{name:'Wins',exact:true}).getAttribute('aria-pressed'),'true');
    await page.getByRole('combobox',{name:'Market',exact:true}).selectOption('preferred');
    await page.getByRole('button',{name:'Clear filters',exact:true}).click();
    assert.equal(await page.locator('[data-trade-table] tbody tr').count(),3);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.route-filter[open]').count(),0);
    assert.equal(await summary('Trade filters').evaluate(el=>el===document.activeElement),true);

    await open('feed','Feed filters, Latest');
    await page.getByRole('button',{name:'Saved',exact:true}).click();
    const saved=summary('Feed filters, 1 active, Saved');
    assert.equal(await saved.evaluate(el=>el===document.activeElement),true);
    assert.ok((await page.evaluate(()=>fixtureCalls)).some(path=>/filter=saved/.test(path)));
    await saved.click();
    assert.equal(await page.getByRole('button',{name:'Saved',exact:true}).getAttribute('aria-pressed'),'true');

    await open('admin','Filter users by plan, All plans');
    await page.getByRole('button',{name:'Pro (37)',exact:true}).click();
    const pro=summary('Filter users by plan, 1 active, Pro');
    await pro.waitFor();
    assert.equal(await pro.evaluate(el=>el===document.activeElement),true);
    assert.ok((await page.evaluate(()=>fixtureCalls)).some(path=>/plan=pro/.test(path)));
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS: compact History, Community and Admin filters at 360px and 1280px');
} finally { await browser.close(); }
