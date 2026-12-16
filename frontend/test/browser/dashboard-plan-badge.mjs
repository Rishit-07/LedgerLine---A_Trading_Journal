import assert from 'node:assert/strict';
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const origin=process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
try {
 for (const [width,reducedMotion] of [[1280,'no-preference'],[390,'reduce'],[320,'no-preference']]) {
  const page=await browser.newPage({viewport:{width,height:800},reducedMotion});
  await page.goto(origin+'/test/browser/dashboard-plan-badge.html');
  const badge=page.getByRole('link',{name:'Explore Pro',exact:true});
  await badge.waitFor();
  assert.equal(await badge.getAttribute('href'),'/subscriptions?plan=pro');
  assert.equal(await badge.evaluate(el=>el.closest('.dash-toolbar')?.querySelector('[data-workspace-streak]')===el.parentElement.previousElementSibling),true);
  assert.equal(await badge.evaluate(el=>!!el.closest('.dash-toolbar')?.querySelector('[data-bell]')),true);
  const bounds=await badge.boundingBox(),toolbar=await badge.evaluate(el=>[...el.closest('.dash-toolbar').querySelectorAll('.dash-jump,.am-trigger,.am-help-shortcut,[data-bell],[data-workspace-streak]')].map(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})));
  assert.ok(bounds.x>=0 && bounds.x+bounds.width<=width && toolbar.every(e=>e.left>=0 && e.right<=width),JSON.stringify({width,bounds,toolbar}));
  if(width<760)assert.ok(bounds.height>=44 && bounds.width>=44);
  assert.equal(await badge.evaluate(el=>getComputedStyle(el).animationName),reducedMotion==='reduce'?'none':'dash-plan-spotlight');
  assert.equal(await badge.evaluate(el=>getComputedStyle(el).animationIterationCount),'1');
  await page.evaluate(()=>window.updatePlan('mentor'));
  const manage=page.getByRole('link',{name:'Manage plan',exact:true});
  await manage.waitFor();
  assert.equal(await manage.getAttribute('href'),'/subscriptions?plan=mentor');
  assert.equal(await manage.evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.close();
 }
 console.log('Dashboard plan header placement, responsive bounds, state change and reduced motion passed');
} finally { await browser.close(); }
