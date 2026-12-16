import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const origin=process.env.LEDGERLINE_TEST_ORIGIN||'http://127.0.0.1:5378';
try{
 for(const [width,reducedMotion] of [[390,'reduce'],[1280,'no-preference']]){
  const page=await browser.newPage({viewport:{width,height:800},hasTouch:width<500,isMobile:width<500,reducedMotion});
  await page.goto(origin+'/test/browser/messages-personal-hide.html?chat=first');
  const menu=page.getByRole('button',{name:'Actions for message from Demo',exact:true});
  const remove=page.getByRole('button',{name:'Delete for me',exact:true});
  const undo=page.getByRole('button',{name:'Undo Delete for me',exact:true});
  const body=page.getByText('Sample 1',{exact:true});
  const visibleActions=locator=>locator.evaluate(el=>getComputedStyle(el.closest('.ch-foot')).opacity==='1');
  const clickActions=async locator=>{
   if(width>=500)await locator.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ch-message-content ")]').hover({position:{x:2,y:6}});
   await locator.click();
  };
  await menu.press('Enter');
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
  await clickActions(menu);
  await remove.click();
  await body.waitFor({state:'hidden'});
  await page.getByText('Couldn’t confirm deletion. Checking the conversation…',{exact:true}).waitFor();
  await body.waitFor();
  await page.evaluate(()=>window.failHide=false);

  await clickActions(menu);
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
  await page.goto(origin+'/test/browser/messages-personal-hide.html?chat=first&actions=1');
  const mine=page.getByRole('button',{name:'Actions for your message',exact:true});
  const groups=page.getByRole('group',{name:'Message actions',exact:true});
  await menu.waitFor();
  assert.equal(await groups.count(),0);
  if(width<500){
   const hit=await menu.boundingBox();assert.ok(hit.width>=44&&hit.height>=44);
   assert.equal(await visibleActions(menu),true);
  }else{
   await page.getByText('Inbox',{exact:true}).hover();
   assert.equal(await visibleActions(menu),false);
   assert.equal(await visibleActions(mine),false);
   await body.hover();
   assert.equal(await visibleActions(menu),true);
   assert.equal(await visibleActions(mine),false);
   await page.getByText('Inbox',{exact:true}).hover();
   assert.equal(await visibleActions(menu),false);
   await menu.focus();
   assert.equal(await visibleActions(menu),true);
  }
  await menu.press('Enter');
  assert.equal(await groups.count(),1);
  assert.equal(await page.getByRole('button',{name:'Reply to Demo',exact:true}).evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  assert.equal(await groups.count(),0);
  assert.equal(await menu.evaluate(el=>el===document.activeElement),true);
  await clickActions(menu);
  assert.equal(await page.getByRole('button',{name:'Report this message',exact:true}).isVisible(),true);
  await clickActions(mine);
  assert.equal(await page.getByRole('button',{name:'Report this message',exact:true}).isVisible(),false);
  assert.equal(await groups.count(),1);
  const unsend=page.getByRole('button',{name:'Unsend for everyone',exact:true});
  await unsend.waitFor();
  page.once('dialog', dialog=>dialog.dismiss());
  await unsend.click();
  await page.getByText('My sample',{exact:true}).waitFor();
  assert.equal(await groups.count(),0);
  await clickActions(mine);
  await page.getByRole('button',{name:'Reply to your message',exact:true}).click();
  const reply=page.getByText('Replying to yourself',{exact:true});
  await reply.waitFor();
  const close=page.getByRole('button',{name:'Close reply preview',exact:true});
  assert.equal(await close.textContent(),'');
  assert.equal(await close.locator('svg').count(),1);
  await close.click();
  await reply.waitFor({state:'hidden'});
  assert.equal(await page.locator('.ch-input').evaluate(el=>el===document.activeElement),true);
  await clickActions(menu);
  await page.getByRole('button',{name:'Report this message',exact:true}).click();
  await page.getByRole('combobox',{name:'Reason',exact:true}).selectOption('harassment');
  await page.getByRole('button',{name:'Send report',exact:true}).click();
  await page.getByText('Thanks. We will review it.',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.reportCalls),[{action:'report',id:'first',reason:'harassment',note:'',message:'1'}]);
  await page.close();
  console.log(width,reducedMotion,'passed');
 }
}finally{await browser.close()}
