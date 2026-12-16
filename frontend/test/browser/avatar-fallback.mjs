const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
for(const width of [1280,390]){
const page=await browser.newPage({viewport:{width,height:720}});
await page.goto((process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:4287') + '/test/browser/avatar-fallback.html');
await page.waitForSelector('#valid img:visible');
assert.equal(await page.locator('#valid span').isVisible(),false);
assert.equal(await page.locator('#missing span').isVisible(),true);
assert.equal(await page.locator('#broken span').isVisible(),true);
assert.equal(await page.locator('#broken img').isVisible(),false);
assert.equal(await page.locator('#valid').evaluate(el=>getComputedStyle(el).borderRadius),'50%');
await page.evaluate(()=>window.replacePhoto(''));
assert.equal(await page.locator('#valid span').isVisible(),true);
await page.evaluate(()=>window.replacePhoto('valid'));
await page.waitForSelector('#valid img:visible');
assert.equal(await page.locator('#valid span').isVisible(),false);
await page.evaluate(()=>window.replacePhoto('data:image/png;base64,broken'));
await page.waitForFunction(()=>document.querySelector('#valid img').complete);
assert.equal(await page.locator('#valid span').isVisible(),true);
await page.close();
}
await browser.close();
console.log('Avatar DOM checks passed at 1280/390 px');
