import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const origin=process.env.LEDGERLINE_TEST_ORIGIN||'http://127.0.0.1:5378';
try{
 for(const [width,reducedMotion] of [[390,'reduce'],[1280,'no-preference']]){
  const page=await browser.newPage({viewport:{width,height:800},hasTouch:width<500,isMobile:width<500,reducedMotion});
  await page.goto(origin+'/test/browser/messages-personal-hide.html?chat=first');
  const remove=page.getByRole('button',{name:'Delete for me',exact:true});
  const undo=page.getByRole('button',{name:'Undo Delete for me',exact:true});
  const body=page.getByText('Sample 1',{exact:true});
  await remove.focus();
  await remove.press('Enter');
  await body.waitFor({state:'hidden'});
  assert.equal(await undo.evaluate(el=>el===document.activeElement),true);
  assert.deepEqual(await page.evaluate(()=>window.hideCalls),[]);
  await undo.press('Enter');
  await body.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.hideCalls),[]);
  assert.deepEqual(await page.evaluate(()=>window.windowRequested),[8000]);

  await page.evaluate(()=>window.failHide=true);
  await remove.click();
  await body.waitFor({state:'hidden'});
  await page.getByText('Couldn’t confirm deletion. Checking the conversation…',{exact:true}).waitFor();
  await body.waitFor();
  await page.evaluate(()=>window.failHide=false);

  await remove.click();
  if(width<500)await page.getByRole('button',{name:'Back to inbox',exact:true}).click();
  await page.getByRole('button',{name:/Thread 2/}).click();
  await page.getByText('Sample 2',{exact:true}).waitFor();
  assert.equal(await undo.isVisible(),false);
  await page.waitForFunction(()=>window.hideCalls.length===2);
  assert.deepEqual(await page.evaluate(()=>window.hideCalls.at(-1)),{action:'hide_message',id:'first',message:'1'});
  if(width<500)await page.getByRole('button',{name:'Back to inbox',exact:true}).click();
  await page.getByRole('button',{name:/Thread 1/}).click();
  await page.getByText('No messages yet. Say hello.',{exact:true}).waitFor();
  assert.equal(await body.isVisible(),false);
  await page.close();
  console.log(width,reducedMotion,'passed');
 }
}finally{await browser.close()}
