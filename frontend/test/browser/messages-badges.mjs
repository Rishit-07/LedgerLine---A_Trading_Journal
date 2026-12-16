import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const origin=process.env.LEDGERLINE_TEST_ORIGIN||'http://127.0.0.1:5378';
try {
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:800},hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
  await page.goto(origin+'/test/browser/messages-badges.html');
  const unread=page.getByRole('button',{name:'Unread, 105 unread messages',exact:true});
  const req=page.getByRole('button',{name:'Requests, 1 incoming request',exact:true});
  await unread.waitFor();
  assert.equal(await unread.locator('.ch-tab-pin').textContent(),'99+');
  assert.equal(await req.locator('.ch-tab-pin').textContent(),'1');
  assert.equal(await page.getByRole('button',{name:/New messages/}).getByRole('img',{name:'105 unread messages'}).textContent(),'99+');
  await req.click();
  assert.equal(await page.locator('.ch-row').count(),1);
  await page.getByRole('button',{name:/Incoming/}).getByRole('img',{name:'Incoming request'}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Outgoing/}).count(),0);
  await page.getByRole('button',{name:/Incoming/}).click();
  await page.getByRole('button',{name:'Decline',exact:true}).click();
  await page.getByRole('button',{name:'Requests',exact:true}).waitFor();
  await page.getByRole('button',{name:'All',exact:true}).click();
  await page.getByRole('button',{name:/New messages/}).click();
  await page.getByText('No messages yet. Say hello.',{exact:true}).waitFor();
  if(width<500)await page.getByRole('button',{name:'Back to inbox',exact:true}).click();
  await page.getByRole('button',{name:'Unread',exact:true}).waitFor({timeout:8000});
  assert.equal(await page.getByRole('img',{name:'105 unread messages'}).count(),0);
  await page.close();
 }
 console.log('Messages unread/request pins passed on desktop and mobile.');
}finally{await browser.close();}
