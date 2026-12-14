import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.TEST_ORIGIN || 'http://127.0.0.1:8516';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const channels=value=>value.match(/[\d.]+/g).map(Number);
const luminance=color=>channels(color).slice(0,3).map(x=>x/255)
  .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
  .reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
try{
 for(const width of [390,1366]){
  const page=await browser.newPage({viewport:{width,height:860},hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.addInitScript(()=>sessionStorage.setItem('ledgerline-theme','dark'));
  await page.goto(base+'/?intro=0');
  await page.locator('#trade-book').waitFor();
  const tones=await page.evaluate(()=>{
   const root=getComputedStyle(document.documentElement);
   const probe=document.createElement('div'); document.body.append(probe);
   const color=(token)=>{probe.style.backgroundColor='var('+token+')';return getComputedStyle(probe).backgroundColor;};
   const canvas=color('--bg'),card=color('--raised-bg'),floating=color('--float-bg'),inset=color('--inset-bg');
   const result={canvas,card,floating,inset,ink:color('--ink'),muted:color('--mut'),scheme:root.colorScheme,
    nav:getComputedStyle(document.querySelector('.lp-top')).backgroundColor};
   probe.remove();
   return result;
  });
  assert.equal(tones.scheme,'dark');
  assert.equal(tones.nav,tones.canvas);
  assert.ok(luminance(tones.inset)<luminance(tones.canvas)&&luminance(tones.canvas)<luminance(tones.card)&&luminance(tones.card)<luminance(tones.floating));
  for(const tone of [tones.canvas,tones.card,tones.floating]){
   assert.ok(contrast(luminance(tones.ink),luminance(tone))>=4.5);
   assert.ok(contrast(luminance(tones.muted),luminance(tone))>=4.5);
  }
  // Check adopted overlay classes without sending data or opening production accounts.
  const overlays=await page.evaluate(()=>{
   const result={};
   for(const cls of ['n-out dash-dialog','report-dialog','ev-venue-picker','club-dialog','chart-image-dialog']){
    const panel=document.createElement('dialog');panel.className=cls;
    document.body.append(panel);panel.showModal();
    result[cls]={fill:getComputedStyle(panel).backgroundColor,scrim:getComputedStyle(panel,'::backdrop').backgroundColor};
    panel.close();panel.remove();
   }
   return result;
  });
  for(const panel of Object.values(overlays)){
   assert.equal(panel.fill,tones.floating);
   assert.deepEqual(channels(panel.scrim),[5,9,16,.68]);
  }
  await page.goto(base+'/auth');
  await page.locator('.auth-portal').waitFor();
  assert.equal(await page.locator('.auth-portal').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 0, 0)');
  await page.getByRole('button',{name:'Light mode'}).click();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector(".auth-portal")).backgroundColor==="rgb(255, 255, 255)");
  const ticket=await page.locator('.auth-portal').evaluate(e=>({fill:getComputedStyle(e).backgroundColor,theme:document.documentElement.classList.contains('dark')}));
  assert.equal(ticket.theme,false);
  assert.equal(ticket.fill,'rgb(255, 255, 255)');
  await page.close();
 }
 console.log('Dark surface depth, text contrast, overlays, and pure black/white sign-in passed at phone and laptop widths.');
} finally {await browser.close();}
