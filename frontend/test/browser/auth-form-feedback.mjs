import assert from 'node:assert/strict';
const { default: puppeteer } = await import(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const origin = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
const browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, headless:true,
  args:['--no-sandbox','--disable-setuid-sandbox'] });
try {
  for (const [width,height] of [[320,568],[390,740],[1366,768]]) {
    const page = await browser.newPage();
    await page.setViewport({width,height,hasTouch:width<500,isMobile:width<500});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.setRequestInterception(true);
    const requests=[];
    page.on('request', req => {
      const url=new URL(req.url());
      if (url.origin===origin) return url.pathname.startsWith('/api/') ? req.respond({status:503,body:'{}'}) : req.continue();
      if (url.hostname==='identitytoolkit.googleapis.com') {
        const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST, GET, OPTIONS'};
        if (req.method()==='OPTIONS') return req.respond({status:204,headers:cors});
        const action=url.pathname.split(':').at(-1);
        const reason={signUp:'EMAIL_EXISTS',signInWithPassword:'INVALID_LOGIN_CREDENTIALS'}[action];
        if (reason) requests.push(action);
        return req.respond({ status:reason?400:200, headers:cors,
          contentType:'application/json',body:JSON.stringify(reason?{error:{code:400,message:reason}}:{}) });
      }
      return req.abort();
    });
    const submit='.au-form button[type=submit]';
    const mode='[data-auth-mode=signup]';
    async function disclaimerBelowForm() {
      assert.ok(await page.$eval('.au-trading-disclaimer', el => {
        const box = el.getBoundingClientRect();
        const card = document.querySelector('.au-ticket').getBoundingClientRect();
        return box.height > 0 && box.top >= card.bottom + 7 && getComputedStyle(el).position === 'static';
      }), 'disclaimer should remain below the form card');
    }
    async function feedback(text,anchor){
      try {
        await page.waitForFunction(text=>document.querySelector('#auth-error')?.textContent.includes(text),{timeout:8000},text);
      } catch (error) {
        throw new Error('Expected '+text+'; got '+await page.$eval('#auth-error',el=>el.textContent)+'; auth calls: '+requests.join(','),{cause:error});
      }
      assert.deepEqual(await page.evaluate(anchor=>{
        const box=document.querySelector('.au-auth-feedback'), rect=box.getBoundingClientRect();
        return {next:document.querySelector(anchor).nextElementSibling===box,
          visible:rect.top>=0&&rect.bottom<=innerHeight+1,tone:box.dataset.tone,
          nested:getComputedStyle(document.querySelector('.au-ticket-body')).overflowY};
      },anchor),{next:true,visible:true,tone:'error',nested:'visible'});
    }
    await page.goto(origin+'/auth');
    await page.waitForSelector(mode);
    await disclaimerBelowForm();
    const essential = await page.$('::-p-text(Essential only)');
    if (essential) await essential.click();
    assert.ok(await page.$eval(mode,el=>el.getBoundingClientRect().bottom<=innerHeight));
    await page.click(submit);
    await feedback('Enter a valid email address.','.n-field:has(#auth-email)');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'auth-email');
    assert.deepEqual(requests,[]);
    await page.type('#auth-email','tester@example.test');
    await page.type('#auth-password','Password-1234');
    await page.click(submit);
    await feedback('Check your email and password',submit);
    assert.deepEqual(requests,['signInWithPassword']);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'auth-error');

    await page.click(mode);
    await disclaimerBelowForm();
    assert.equal(await page.$eval('.auth-page h1',el=>el.innerText),'Create your account.');
    assert.ok(await page.$eval('[for=auth-display-name]',el=>el.getBoundingClientRect().top<innerHeight));
    assert.ok(await page.$eval('[data-auth-method]',(el,selector)=>
      !!(document.querySelector(selector).compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING),submit));
    await page.type('#auth-display-name','Test Trader');
    await page.type('#auth-password','Password-1234');
    await page.click(submit);
    await feedback('Confirm that you are 18 or older','label:has([name=adult])');
    assert.equal(await page.evaluate(()=>document.activeElement.name),'adult');
    await page.click('[name=adult]');
    await page.click('[name=consent]');
    await page.click(submit);
    await feedback('This email already has an account',submit);
    assert.deepEqual(requests,['signInWithPassword','signUp']);
    await page.click('[data-auth-recovery]');
    assert.equal(await page.$eval('[data-auth-mode=signin]',el=>el.getAttribute('aria-pressed')),'true');
    assert.equal(await page.$eval('#auth-email',el=>el.value),'tester@example.test');
    assert.equal(await page.$eval('.au-auth-feedback',el=>el.hidden),true);
    await page.goto(origin+'/auth?mode=signup');
    await page.waitForSelector('[data-auth-mode=signup][aria-pressed=true]');
    await page.close();
  }
  console.log('Auth form: visible errors, consent validation and duplicate-account recovery passed on 320px, 390px and desktop.');
} finally { await browser.close(); }
