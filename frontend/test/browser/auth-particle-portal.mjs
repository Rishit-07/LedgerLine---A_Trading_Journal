import assert from 'node:assert/strict';
const { default: puppeteer } = await import(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const origin = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox','--disable-setuid-sandbox']});
try {
 for (const [width,height] of [[390,740],[1366,768]]) {
  const page = await browser.newPage();
  await page.setViewport({width,height,hasTouch:width<500,isMobile:width<500});
  await page.setRequestInterception(true);
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.origin!==origin)return req.abort();
    if(url.pathname.startsWith('/api/'))return req.respond({
      status:200,contentType:'application/json',body:JSON.stringify(url.pathname==='/api/passkeys/available'?{available:true}:{}),
    });
    return req.continue();
  });
  await page.evaluateOnNewDocument(()=>{
    sessionStorage.setItem('ledgerline-theme','dark');
    Object.defineProperty(navigator,'connection',{value:{effectiveType:'4g',saveData:false}});
  });
  await page.goto(origin+'/auth');
  await page.waitForSelector('.auth-portal [data-email-toggle]',{visible:true});
  const consent=await page.$('::-p-text(Essential only)');if(consent)await consent.click();
  const full='[data-auth-particle=full]', small='[data-auth-particle=small]';
  await page.waitForSelector(full+'[data-painted]',{visible:true});
  assert.deepEqual(await page.$eval('.auth-portal',el=>({
   color:getComputedStyle(el).backgroundColor,
   horizontal:document.documentElement.scrollWidth<=innerWidth,
   heading:getComputedStyle(el.querySelector('h1')).fontFamily.split(',')[0],
   form:getComputedStyle(el.querySelector('[data-email-toggle]')).fontFamily.split(',')[0],
  })),{color:'rgb(0, 0, 0)',horizontal:true,heading:'"Instrument Serif"',form:'"Schibsted Grotesk Variable"'});
  const snapshot=()=>page.$eval(full+' canvas', el=>el.toDataURL());
  const first=await snapshot();
  await page.waitForFunction(first=>document.querySelector('[data-auth-particle=full] canvas').toDataURL()!==first,{timeout:5000},first);
  await page.click('[data-page-theme]');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.auth-portal')).backgroundColor==='rgb(255, 255, 255)');
  await page.waitForSelector('[data-passkey]',{visible:true});
  await page.click('[data-auth-mode=signup]');
  const selected=width<761?small:full;
  await page.waitForSelector(selected+'[data-painted]',{visible:true});
  assert.equal(await page.$eval('[data-passkey]',el=>el.getClientRects().length),0);
  assert.equal(await page.$eval('#auth-display-name',el=>el.disabled),false);
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.waitForFunction(sel=>{
    const host=document.querySelector(sel);
    return matchMedia('(prefers-reduced-motion: reduce)').matches && getComputedStyle(host.querySelector('canvas')).display==='none'
      && getComputedStyle(host.querySelector('.auth-portal-static')).visibility==='visible';
  },{timeout:5000},selected).catch(async error=>{
    const state=await page.$eval(selected,el=>({matched:matchMedia('(prefers-reduced-motion: reduce)').matches,
      painted:el.hasAttribute('data-painted'),display:getComputedStyle(el.querySelector('canvas')).display,
      mark:getComputedStyle(el.querySelector('.auth-portal-static')).visibility}));
    throw new Error('Reduced-motion display at '+width+' px: '+JSON.stringify(state),{cause:error});
  });
  await page.close();
 }
 console.log('Auth portal: mobile and laptop appearance, motion, theme, passkey gate and reduced-motion passed.');
} finally { await browser.close(); }
