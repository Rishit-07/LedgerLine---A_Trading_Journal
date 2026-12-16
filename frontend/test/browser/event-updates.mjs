import assert from 'node:assert/strict';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const route = (process.env.LEDGERLINE_TEST_ORIGIN || 'http://127.0.0.1:5187') + '/test/browser/event-updates.html';
try {
  for (const width of [1280,390]) {
    const page = await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    if (width===390) await page.addInitScript(() => document.documentElement.classList.add('dark'));
    await page.goto(route + '?inbox');
    const first = page.locator('.notif-row[data-id="1"]');
    const title = await first.locator('.notif-headline').boundingBox();
    const copy = await first.locator('.notif-snip').boundingBox();
    assert.ok(copy.y >= title.y + title.height);
    assert.equal(await first.locator('.notif-source-name').textContent(),'Demo (live)');
    assert.equal(await page.locator('.notif-row[data-id="2"] .notif-context').textContent(),'Demo (live)');
    assert.equal(await page.locator('.notif-row[data-id="3"] strong').first().textContent(),'<Club>');
    const photo = page.locator('.notif-row[data-id="4"] .notif-photo');
    await photo.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('.notif-row[data-id="4"] img')?.naturalWidth > 0);
    const av = await photo.evaluate((el) => {
      const a=el.getBoundingClientRect(), b=el.firstElementChild.getBoundingClientRect();
      return {delta:Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y),Math.abs(a.width-b.width),Math.abs(a.height-b.height)),bg:getComputedStyle(el.firstElementChild).backgroundColor};
    });
    assert.ok(av.delta<=1 && av.bg!=='rgba(0, 0, 0, 0)');
    const broken = page.locator('.notif-row[data-id="5"] .notif-photo');
    await broken.scrollIntoViewIfNeeded();
    await broken.locator('img').waitFor({state:'detached'});
    assert.ok((await broken.textContent()).trim());

    await page.goto(route);
    const updates = page.getByRole('region',{name:'Event updates'});
    await updates.waitFor();
    assert.equal(await page.evaluate(() => calls.length),0);
    await updates.locator('summary').click();
    await updates.getByText('Doors open soon.').waitFor();
    assert.equal(await page.evaluate(() => calls[0].path),'/api/notifications?event=demo');
    assert.equal(await updates.getByText('Request sent').count(),0);
    await updates.getByRole('button',{name:'Load earlier updates'}).click();
    await updates.getByText('Request sent').waitFor();
    await page.route('**/messages?chat=*', r => r.fulfill({contentType:'text/html',body:'Messages'}));
    await updates.getByRole('button',{name:'Message host'}).click();
    await page.waitForURL('**/messages?chat=aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa');

    await page.goto(route + '?visitor');
    assert.equal(await updates.getByRole('button',{name:'Message host'}).count(),0);
    assert.equal(await updates.getByRole('link',{name:'LedgerLine support'}).getAttribute('href'),'/support#contact');
    await page.close();
  }
  console.log('Inbox and event updates passed at desktop and mobile widths.');
} finally { await browser.close(); }
