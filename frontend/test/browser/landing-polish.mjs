import assert from 'node:assert/strict';
const driver=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {chromium}=driver.default || driver;
const origin=process.env.TEST_ORIGIN || 'http://127.0.0.1:8510';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});

async function pageWith(options) {
  const page=await browser.newPage(options);
  page.setDefaultTimeout(7000);
  await page.route('**/*', (route) => {
    const url=new URL(route.request().url());
    if (url.origin!==origin) return route.abort();
    if (url.pathname==='/api/passkeys/available') return route.fulfill({json:{available:true}});
    if (url.pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  return page;
}
try {
  const page=await pageWith({viewport:{width:1366,height:850}});
  await page.goto(origin+'/?intro=0');
  const cta=page.getByRole('link',{name:'Start your journal'}).first();
  await cta.hover();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ed-hero-actions .ed-primary')).backgroundSize==='100% 100%');
  assert.equal(await cta.getAttribute('href'),'/auth');
  for (const [selector, animation] of [['#brokers .lp-mt-preview','ll-feature-open'],['#score > .landing-split > .n-out','ll-feature-aperture']]) {
    const art=page.locator(selector);
    await art.hover();
    assert.equal(await art.evaluate(e=>getComputedStyle(e,'::after').animationName),animation);
  }
  const small=await pageWith({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await small.goto(origin+'/?intro=0');
  const demo=small.locator('#brokers .lp-mt-preview');
  assert.equal(await demo.evaluate(e=>getComputedStyle(e,'::after').animationName),'none');
  assert.ok(await demo.isVisible());
  const auth=await pageWith({viewport:{width:390,height:844}});
  await auth.goto(origin+'/auth');
  const button=auth.getByRole('button',{name:'Sign in with a passkey',exact:true});
  await button.waitFor();
  assert.equal(await button.locator('svg[aria-hidden="true"]').count(),1);
  assert.ok(await button.isEnabled());
  console.log('Open, Aperture, Color Fill, reduced motion, and passkey icon passed (passkey availability mocked only).');
} finally {await browser.close();}
