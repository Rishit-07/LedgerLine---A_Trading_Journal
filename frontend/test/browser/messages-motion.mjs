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
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:800}});
  await page.goto(origin+'/test/browser/messages-motion.html?chat=fixture&pending');
  const input=page.getByRole('textbox',{name:'Message',exact:true});
  const send=page.getByRole('button',{name:'Send message',exact:true});
  const attach=page.getByRole('button',{name:'Files can be sent once they accept'});
  const hint=page.locator('#chat-request-next-step');
  await hint.waitFor();
  assert.match(await hint.textContent(),/3 text messages left.*unlock when they accept/);
  assert.equal(await input.getAttribute('aria-describedby'),'chat-request-next-step');
  assert.equal(await input.isEditable(),true);
  assert.equal(await attach.isEnabled(),false);
  for(const [index,next] of [[1,'2 text messages left'],[2,'1 text message left'],[3,'No text messages left']]){
   const body='Test message '+index;
   await page.evaluate(()=>{window.releaseMessage=null;window.releaseRefresh=null;window.holdRefresh=true;});
   await input.fill(body);
   await send.click();
   await page.waitForFunction(()=>typeof window.releaseMessage==='function');
   await page.evaluate(()=>window.releaseMessage());
   // Read the committed count even while the latest-thread refresh is still pending.
   await hint.filter({hasText:next}).waitFor();
   await page.waitForFunction(()=>typeof window.releaseRefresh==='function');
   await page.evaluate(()=>{window.holdRefresh=false;window.releaseRefresh();});
   await page.getByText(body,{exact:true}).waitFor();
  }
  assert.equal(await input.isEditable(),false);
  assert.equal(await attach.isEnabled(),false);
  await page.goto(origin+'/test/browser/messages-motion.html?chat=fixture&pending');
  await hint.filter({hasText:'No text messages left'}).waitFor();
  assert.equal(await input.isEditable(),false);
  await page.evaluate(()=>window.simulateRecipientAccepting());
  await hint.waitFor({state:'detached'});
  assert.equal(await input.isEditable(),true);
  await page.close();
  console.log(width,'pending allowance, reload, and recipient acceptance passed');
 }
}finally{await browser.close()}
