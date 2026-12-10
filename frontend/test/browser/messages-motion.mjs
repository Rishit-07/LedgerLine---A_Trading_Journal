import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const origin=process.env.LEDGERLINE_TEST_ORIGIN||'http://127.0.0.1:5378';
try{
 for(const [width,reducedMotion] of [[390,'no-preference'],[1280,'no-preference'],[390,'reduce']]){
  const page=await browser.newPage({viewport:{width,height:800},hasTouch:width<500,isMobile:width<500,reducedMotion});
  await page.goto(origin+'/test/browser/messages-motion.html?chat=fixture');
  const input=page.getByRole('textbox',{name:'Message',exact:true});
  await input.waitFor();
  const send=page.getByRole('button',{name:'Send message',exact:true});
  const camera=page.getByRole('button',{name:/photo/i});
  assert.equal(await camera.isVisible(),true);
  await input.fill('Draft');
  assert.equal(await camera.isVisible(),false);
  assert.equal(await send.isVisible(),true);
  const changes=()=>page.evaluate(()=>window.recordedMotion.slice(0));
  assert.deepEqual(await changes(),reducedMotion==='reduce'?[]:['glyph']);
  await input.fill('Confirmed message');
  assert.deepEqual(await changes(),reducedMotion==='reduce'?[]:['glyph']);
  await send.click();
  await page.waitForFunction(()=>typeof window.releaseMessage==='function');
  assert.equal((await changes()).includes('confirmed'),false);
  await page.evaluate(()=>window.releaseMessage());
  await page.locator('[data-message-id="1"]').waitFor();
  if(reducedMotion==='reduce')assert.deepEqual(await changes(),[]);
  else await page.waitForFunction(()=>window.recordedMotion.includes('confirmed'));
  await page.close();
  console.log(width,reducedMotion,'passed');
 }
}finally{await browser.close()}
