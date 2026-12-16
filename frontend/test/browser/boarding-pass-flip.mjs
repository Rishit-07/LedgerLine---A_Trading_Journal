import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const route=(process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187')+'/test/browser/boarding-pass-flip.html';
try {
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    await page.goto(route);
    const slide=page.getByRole('button',{name:'Slide to show QR'});
    await slide.waitFor();
    assert.equal(await page.getByRole('img',{name:'Ticket QR code'}).count(),0);
    const box=await slide.boundingBox();
    assert.ok(box.x>=0 && box.x+box.width<=width);
    if(width===320){
      await page.mouse.move(box.x+21,box.y+box.height/2);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width*.85,box.y+box.height/2,{steps:8});
      await page.mouse.up();
    }else{
      await slide.focus();
      await page.keyboard.press('Enter');
    }
    await page.getByRole('img',{name:'Ticket QR code'}).locator('canvas').waitFor();
    assert.equal(await page.locator('canvas').evaluate(el=>window.decodeCanvas(el)),await page.evaluate(()=>payload));
    const media=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download ticket QR'}).click()]);
    const image='data:image/png;base64,'+(await readFile(await media[0].path())).toString('base64');
    const decoded=await page.evaluate(async src=>{const img=new Image();img.src=src;await img.decode();const copy=document.createElement('canvas');copy.width=img.naturalWidth;copy.height=img.naturalHeight;copy.getContext('2d').drawImage(img,0,0);return window.decodeCanvas(copy)},image);
    assert.equal(decoded,await page.evaluate(()=>payload));
    const details=page.getByRole('button',{name:'Show ticket details',exact:true});
    assert.equal(await details.textContent(),'Show ticket details');
    await details.click();
    assert.equal(await slide.textContent(),'Slide to show QR›››');
    assert.equal(await page.getByRole('img',{name:'Ticket QR code'}).count(),0);
    await page.evaluate(()=>pass.accept());
    await page.getByText('Entry accepted').waitFor();
    assert.equal(await page.locator('canvas,.ev-flip-actions').count(),0);
    assert.ok(await page.evaluate(()=>accepted));
    await page.getByRole('button',{name:'Continue'}).click();
    assert.ok(await page.evaluate(()=>continued));
    await page.goto(route+'?checked');
    await page.getByText('Entry accepted').waitFor();
    assert.equal(await page.getByRole('button',{name:'Download ticket QR'}).count(),0);
    await page.close();
  }
  console.log('Ticket flip, swipe, keyboard, QR scan/download and check-in passed at 320, 390 and 1280 pixels.');
} finally {await browser.close()}
