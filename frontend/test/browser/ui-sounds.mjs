import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
const host = process.env.TEST_ORIGIN || 'http://127.0.0.1:5173';
try {
  for (const width of [390, 1366]) {
    const page = await browser.newPage({ viewport: { width, height: 820 }, isMobile: width < 500, hasTouch: width < 500 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const Audio = window.AudioContext;
      window.notes = [];
      window.AudioContext = class extends Audio {
        createOscillator() {
          const osc = super.createOscillator();
          const start = osc.start.bind(osc);
          const setFrequency = osc.frequency.setValueAtTime.bind(osc.frequency);
          let hz;
          osc.frequency.setValueAtTime = (...args) => { hz = args[0]; return setFrequency(...args); };
          osc.start = (...args) => { window.notes.push(hz); return start(...args); };
          return osc;
        }
      };
    });
    const wait = (ms = 100) => new Promise(resolve => setTimeout(resolve, ms));
    const notes = () => page.evaluate(() => window.notes.splice(0));
    await page.goto(host + '/test/browser/ui-sounds.html');
    await page.locator('body[data-ready=true]').waitFor();
    const preference = page.getByRole('switch', { name: 'Interface sounds' });
    const click = selector => width < 500 ? page.locator(selector).tap() : page.locator(selector).click();
    assert.equal(await preference.getAttribute('aria-checked'), 'false');
    await click('#ordinary'); await wait();
    assert.deepEqual(await notes(), []);
    await click('[data-sound-switch]'); await wait();
    assert.deepEqual(await notes(), [440]);
    await click('[data-sound-test]'); await wait(430);
    assert.deepEqual(await notes(), [523.25, 783.99]);
    await click('#ordinary'); await wait();
    assert.deepEqual(await notes(), [445]);
    await click('#toggle'); await wait();
    assert.deepEqual(await notes(), [440]);
    await click('#toggle'); await wait();
    assert.deepEqual(await notes(), [520]);
    await click('#checkbox'); await wait();
    assert.deepEqual(await notes(), [440]);
    await click('[data-coach-mic]'); await wait();
    await page.locator('#ordinary').evaluate(button => button.click());
    await wait();
    assert.deepEqual(await notes(), []);
    await page.locator('#ordinary').focus();
    await page.keyboard.press('Enter'); await wait();
    assert.deepEqual(await notes(), [445]);
    await click('#reject'); await wait(150);
    assert.deepEqual(await notes(), [445]);
    await click('#save'); await wait(450);
    assert.deepEqual(await notes(), [445, 523.25, 783.99]);
    await page.reload();
    await page.locator('body[data-ready=true]').waitFor();
    assert.equal(await preference.getAttribute('aria-checked'), 'true');
    await click('#ordinary'); await wait();
    assert.deepEqual(await notes(), [445]);
    await click('[data-sound-switch]'); await wait();
    await click('#ordinary'); await wait();
    assert.deepEqual(await notes(), []);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('Sound preference, touch and keyboard, switches and confirmed success passed at 390px and 1366px.');
} finally { await browser.close(); }
