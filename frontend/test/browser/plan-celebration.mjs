import assert from 'node:assert/strict';
const {default:puppeteer}=await import(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const host=process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']});
try{
  for(const [width,height] of [[360,700],[1366,768]]){
    const page=await browser.newPage();await page.setViewport({width,height});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    for(const kind of ['paid','grant','credited']){
      await page.goto(host+'/test/browser/plan-celebration.html?kind='+kind);
      await page.waitForSelector('dialog[open]');
      if(kind==='paid'){
        assert.equal(await page.$eval('dialog[open] h2',n=>n.textContent),'Payment confirmed');
        await page.click('dialog.ll-paid-scene button');
      }else assert.equal(await page.$('dialog.ll-paid-scene'),null);
      await page.waitForSelector('dialog.plan-ready[open] .pr-actions:not([inert])');
      assert.match(await page.$eval('dialog.plan-ready h2',n=>n.textContent),kind==='grant'? /Mentor/:/Pro/);
      await page.click('dialog.plan-ready .pr-actions button');
      await page.waitForSelector('dialog.rc-dialog[open]');
      if(kind==='paid'){
        assert.equal(await page.$eval('.rc-head h2',n=>n.textContent),'Payment received');
        assert.match(await page.$eval('.rc-actions',n=>n.textContent),/Download PDF/);
      }else{
        assert.doesNotMatch(await page.$eval('.rc-actions',n=>n.textContent),/Download PDF/);
        assert.equal(await page.$$eval('.rc-rows s',ns=>ns.length),kind==='grant'?2:0);
        assert.match(await page.$eval('.rc-sheet',n=>n.textContent),kind==='grant'?/\$0\.00.*Not a payment receipt/:/not proof of payment/);
      }
      await page.click('.rc-actions button:last-child');
      await page.waitForSelector('dialog[open]',{hidden:true});
      await page.evaluate(()=>window.play());
      assert.equal(await page.evaluate(()=>window.claims),1);
      assert.equal(await page.$('dialog[open]'),null);
    }
    // Same-session self-grant: the console's initial claim returned empty,
    // then the grant succeeded while the recipient remained signed in.
    await page.goto(host+'/test/browser/plan-celebration.html?kind=grant&delayed');
    await page.waitForFunction(()=>sessionStorage.getItem('ledgerline:plan-celebration-checked:fixture:grant:delayed')==='1');
    assert.equal(await page.$('dialog[open]'),null);
    await page.evaluate(()=>{void window.play(true);});
    await page.waitForSelector('dialog.plan-ready[open] .pr-actions:not([inert])');
    assert.match(await page.$eval('dialog.plan-ready h2',n=>n.textContent),/Mentor/);
    assert.equal(await page.$('dialog.ll-paid-scene'),null);
    await page.click('dialog.plan-ready .pr-actions button');
    await page.waitForSelector('dialog.rc-dialog[open]');
    assert.match(await page.$eval('.rc-sheet',n=>n.textContent),/Just kidding\. Mentor is yours, on us\..*\$0\.00.*Not a payment receipt/);
    await page.click('.rc-actions button:last-child');
    await page.waitForSelector('dialog[open]',{hidden:true});
    await page.evaluate(()=>window.play());
    assert.equal(await page.evaluate(()=>window.claims),2);
    await page.close();
  }
  console.log('Paid sequence, Pro/Mentor presentation, no-charge copy and repeat prevention passed.');
}finally{await browser.close();}
