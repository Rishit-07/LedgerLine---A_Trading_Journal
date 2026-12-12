import assert from 'node:assert/strict';
const {default:puppeteer}=await import(process.env.PUPPETEER_MODULE||'puppeteer-core');
const host=process.env.TEST_ORIGIN||'http://127.0.0.1:5173';
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();
 for(const width of [320,1280])for(const kind of ['block','suspend','ban']){
   await page.setViewport({width,height:720});
   await page.goto(host+'/test/browser/account-restriction.html?kind='+kind);
   await page.waitForSelector('dialog[open]');
   assert.equal(await page.$eval('dialog',el=>el.dataset.kind),kind);
   assert.equal(await page.$eval('dialog a',el=>el.getAttribute('href')),'/support?topic=account#contact');
   assert.ok(await page.$eval('dialog article',el=>el.getBoundingClientRect().width<=innerWidth));
   assert.equal(await page.$eval('[data-restriction-time]',el=>el.hidden),kind!=='suspend');
   assert.ok(await page.$eval('[data-dialogue]',el=>el.textContent.length>15));
   await page.keyboard.press('Escape');
   if(kind==='block'){
     await page.waitForSelector('dialog',{hidden:true});
     assert.equal(await page.$eval('main button',el=>el===document.activeElement),true);
     await page.evaluate(()=>window.show());
     assert.equal(await page.$('dialog[open]'),null);
   }else assert.ok(await page.$('dialog[open]'));
 }
 console.log('Restriction variants checked on phone and desktop: accessible help, expiry, dismissal and focus.');
}finally{await browser.close();}
