/* Start Vite against frontend/, then run with Playwright and Chromium available. */
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const url=(process.env.LEDGERLINE_TEST_ORIGIN||'http://127.0.0.1:5187')+'/test/browser/workspace-overflow.html';
try {
  for(const width of [360,1280]){
    const page=await browser.newPage({viewport:{width,height:760},hasTouch:width<500,isMobile:width<500,acceptDownloads:true});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const summary=name=>page.locator('summary[aria-label='+JSON.stringify(name)+']');
    const action=name=>page.getByRole('button',{name,exact:true});
    const visible=async control=>{await control.waitFor();};
    const active=async control=>assert.ok(await control.evaluate(el=>el===document.activeElement));
    const load=async route=>{
      await page.goto(url+'?route='+route);
      await page.waitForSelector('[data-fixture-ready]',{state:'attached'});
    };
    const open=async name=>{
      const trigger=summary(name);
      await visible(trigger);
      // Check the resting hit area, not a frame in the release/restore animation.
      const control=await trigger.evaluate(async (el, touch)=>{
        for(let i=0;touch&&el.getBoundingClientRect().width<44&&i<20;i++){
          await new Promise(resolve=>requestAnimationFrame(resolve));
        }
        return el.getBoundingClientRect().toJSON();
      }, width<500);
      const target=await trigger.evaluate(el=>parseFloat(getComputedStyle(el).inlineSize));
      assert.ok(width<500?control.width>=44:target>=33.5, name+" "+width+" "+JSON.stringify({control,target}));
      if(width<500) await trigger.tap(); else await trigger.click();
      const panel=page.locator('.workspace-overflow[open] .workspace-overflow-panel');
      await visible(panel);
      const box=await panel.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=width, name+' panel clips at '+width+'px');
      return trigger;
    };
    await load('history');
    assert.equal(await action('Import CSV').isVisible(),false);
    const csv=await open('Trade CSV actions');
    await action('Import CSV').click();
    await visible(page.getByRole('dialog',{name:'Import CSV'}));
    await action('Close import').click();
    await active(csv);
    await open('Trade CSV actions');
    const download=page.waitForEvent('download');
    await action('Export CSV').click();
    assert.equal((await download).suggestedFilename(),'ledgerline-trade-history.csv');
    await active(csv);
    await load('history&shortcut=1#export');
    await visible(action('Export CSV'));
    await active(action('Export CSV'));
    await page.keyboard.press('Escape');
    await active(csv);

    await load('reports');
    await visible(action('Export PDF'));
    await open('Report period: This week');
    await action('This month').click();
    await visible(summary('Report period: This month'));
    assert.equal((await page.evaluate(()=>fixtureCalls))[0][0],'/api/reports?period=month');
    await open('AI review type: Full report');
    await action('Patterns').click();
    await active(summary('AI review type: Patterns'));
    await action('Generate patterns').click();
    await visible(page.getByText('Review ready'));
    const [[,],[endpoint, method, body]]=await page.evaluate(()=>fixtureCalls);
    assert.equal(endpoint,'/api/ai/report');
    assert.equal(method,'POST');
    assert.equal(body.kind,'patterns');
    assert.equal(body.period,'month');

    await load('clubs&viewer=owner');
    await visible(action('Follow Trader'));
    await open('Manage Trader');
    await page.getByRole('combobox',{name:'Role for Trader'}).selectOption('helper');
    await action('Save role for Trader').click();
    assert.equal((await page.evaluate(()=>fixtureCalls))[0].action,'role_assign');
    await action('Ban Trader').click();
    await visible(page.getByRole('dialog',{name:'Ban Trader?'}));
    await action('Cancel').click();
    await active(summary('Manage Trader'));
    assert.equal((await page.evaluate(()=>fixtureCalls)).length,1);
    await open('Manage Trader');
    await action('Remove Trader').focus();
    await page.keyboard.press('Escape');
    await active(summary('Manage Trader'));
    await load('clubs&viewer=mod');
    await open('Manage Trader');
    await visible(action('Remove Trader'));
    assert.equal(await action('Ban Trader').count(),0);
    assert.equal(await action('Save role for Trader').count(),0);
    await load('clubs&viewer=member');
    assert.equal(await summary('Manage Trader').count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS: History CSV, Report period and review mode, and Club Roster actions at 360px and 1280px');
} finally { await browser.close(); }
