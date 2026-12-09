import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const origin = process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5361';
try {
 for (const width of [360,1280]) {
  const page = await browser.newPage({viewport:{width,height:800},hasTouch:width<500,isMobile:width<500});
  await page.goto(origin + '/test/browser/notification-settings.html');
  await page.waitForSelector('[data-ready]',{state:'attached'});
  const toggle = page.getByRole('switch',{name:'Community: in-app'});
  const status = page.getByRole('status');
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.equal(await page.getByRole('switch',{name:'Community: push'}).isEnabled(),false);
  assert.match(await page.locator('#notif-delivery-readiness').innerText(),/Push delivery is unavailable/);
  await page.evaluate(()=>window.holdNext=true);
  await toggle.click();
  await page.waitForFunction(()=>typeof window.releaseSave==='function');
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.equal(await page.getByLabel('Quiet hours',{exact:true}).isEnabled(),false);
  await page.evaluate(()=>window.releaseSave());
  await page.waitForFunction(()=>document.querySelector('.notif-settings-status').textContent.includes('in-app off'));
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await page.evaluate(()=>window.failNext=true);
  await page.getByLabel('Quiet hours',{exact:true}).selectOption('off');
  await page.waitForFunction(()=>document.querySelector('.notif-settings-status').hasAttribute('data-settings-error'));
  assert.equal(await page.getByLabel('Quiet hours',{exact:true}).inputValue(),'22-07');
  assert.match(await status.innerText(),/unavailable/);
  await page.getByLabel('Delivery',{exact:true}).selectOption('daily');
  await page.waitForFunction(()=>document.querySelector('.notif-settings-status').textContent==='Delivery saved.');
  await page.evaluate(()=>window.updateStreak({timezone:'Europe/Paris',exchanges:['BSE']}));
  await page.getByLabel('Journal reminder',{exact:true}).selectOption('21:00');
  await page.waitForFunction(()=>document.querySelector('.notif-settings-status').textContent==='Journal reminder saved.');
  assert.deepEqual(await page.evaluate(()=>window.sent.at(-1)), ['/api/streak/preferences','PUT',{timezone:'Europe/Paris',exchanges:['BSE'],reminderTime:'21:00'}]);
  await page.getByLabel('Journal reminder',{exact:true}).selectOption('');
  await page.waitForFunction(()=>document.querySelector('.notif-settings-status').textContent==='Journal reminder saved.');
  assert.equal(await page.evaluate(()=>window.sent.at(-1)[2].reminderTime),null);
  assert.equal(await page.locator('.notif-always button').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  await page.close();
  console.log(width, 'Notification preference behavior passed');
 }
} finally { await browser.close(); }
