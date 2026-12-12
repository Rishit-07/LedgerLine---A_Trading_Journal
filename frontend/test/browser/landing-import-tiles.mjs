import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const host = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
try {
  for (const [width, columns] of [[320, 2], [390, 2], [430, 2], [1080, 3], [1440, 3]]) {
    const page = await browser.newPage({ viewport: { width, height: 820 }, reducedMotion: 'reduce', isMobile: width < 500, hasTouch: width < 500 });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== host) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { status: 'ok' } });
      return route.continue();
    });
    await page.goto(host + '/?intro=0#brokers');
    const panel = page.locator('#brokers .lp-mt-preview');
    await panel.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const measure = await panel.evaluate(el => {
      const { left, right, width } = el.getBoundingClientRect();
      const grid = el.querySelector('.lp-mt-tiles');
      return {
        panel: {left, right, width}, viewport: document.documentElement.clientWidth,
        columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        tiles: [...grid.children].map(tile => ({
          left: tile.getBoundingClientRect().left,
          right: tile.getBoundingClientRect().right,
          height: tile.getBoundingClientRect().height,
          overflow: tile.scrollWidth - tile.clientWidth,
        })),
        receiptText: el.lastElementChild.textContent,
      };
    });
    assert.equal(measure.columns, columns, `${width}px: number of columns`);
    assert.equal(measure.tiles.length, 6);
    assert.ok(measure.panel.left >= -1 && measure.panel.right <= measure.viewport + 1, `${width}px: panel fits viewport ${JSON.stringify(measure.panel)}`);
    for (const tile of measure.tiles) {
      assert.ok(tile.left >= measure.panel.left && tile.right <= measure.panel.right, `${width}px: tile fits panel`);
      assert.ok(tile.overflow <= 1 && tile.height > 0, `${width}px: tile content fits`);
    }
    assert.match(measure.receiptText, /3 trades imported/);
    console.log(`${width}px: all six tiles fit the ${columns}-column preview.`);
    await page.close();
  }
} finally { await browser.close(); }
