import assert from 'node:assert/strict';
const {default: puppeteer} = await import(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const browser = await puppeteer.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']});
const host=process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
const fixture=host+'/test/browser/billing-payment-history.html';
try {
  for(const [width,reduced] of [[320,true],[1366,false]]){
    const page=await browser.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setViewport({width,height:800});
    if(reduced)await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.goto(fixture+'?state=paid');
    await page.waitForSelector('.ll-payment-success[open]');
    assert.equal(await page.$eval('[data-payment-summary]',node=>node.textContent),'$11.11 USD · LedgerLine Pro Monthly');
    assert.equal(await page.$eval('.ll-payment-success',node=>node.scrollWidth<=node.clientWidth),true);
    assert.equal(await page.$eval('.ll-payment-medal svg',node=>getComputedStyle(node).animationDuration),reduced?'0s':'0.35s');
    if(!reduced)await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ll-payment-success footer')).opacity==='1');
    await page.click('.ll-payment-success button');
    await page.waitForFunction(()=>document.body.textContent.includes('LL-000101'));
    assert.equal(await page.$('.ll-payment-success'),null);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  const page=await browser.newPage();
  for(const query of ['?state=paid&review','?state=waiting']){
    await page.goto(fixture+query);
    await page.waitForFunction(()=>window.billingRequests.some(([path])=>path.includes('/status')));
    assert.equal(await page.$('.ll-payment-success'),null);
  }
  console.log('Payment success: verified status, real order total, receipt, mobile/desktop, reduced motion, review and waiting paths.');
}finally{await browser.close();}
