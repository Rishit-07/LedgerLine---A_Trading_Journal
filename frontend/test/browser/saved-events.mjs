import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const url = (process.env.TEST_ORIGIN || 'http://127.0.0.1:5187') + '/test/browser/saved-events.html';
try {
  for (const width of [1280,390]) {
    const page = await browser.newPage({viewport:{width,height:800},reducedMotion:'reduce'});
    await page.goto(url);
    const saved = page.getByRole('tab',{name:'Saved'});
    await saved.click();
    await page.getByRole('link',{name:/Journal workshop.*Declined/}).waitFor();
    await page.getByRole('link',{name:/Last month’s meetup.*Ended/}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Calendar',exact:true}).isVisible(),false);
    await page.goto(url + '?mode=empty&tab=saved');
    await page.getByText('No saved events yet').waitFor();
    assert.equal(await saved.getAttribute('aria-selected'),'true');
    await page.goto(url + '?mode=waiting');
    await page.getByText(/You can reapply on/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Request again'}).count(),0);
    await page.goto(url + '?mode=ready');
    await page.getByRole('button',{name:'Request again'}).click();
    await page.getByRole('heading',{name:'Request sent'}).waitFor();
    assert.equal(await page.evaluate(() => calls.filter((x) => x.body?.action === 'register').length),1);
    await page.goto(url + '?mode=past');
    await page.getByRole('heading',{name:'This event has ended'}).waitFor();
    await page.getByRole('button',{name:'Remove from saved'}).click();
    await page.getByRole('button',{name:'Remove from saved'}).waitFor({state:'detached'});
    assert.equal(await page.evaluate(() => calls.find((x) => x.body?.action === 'save').body.on),false);
    await page.close();
  }
  console.log('Saved events, ended status, cooldown and reapply passed on desktop and mobile.');
} finally {await browser.close();}
