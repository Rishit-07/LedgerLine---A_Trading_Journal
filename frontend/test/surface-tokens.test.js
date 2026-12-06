import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const [light, dark] = [...css.matchAll(/:root(?:\.dark)?\s*\{([^}]+)\}/g)]
  .map(([, block]) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)]
    .map(([, name, value]) => [name, value.trim()])));

function luminance(hex) {
  const digits = hex.slice(1);
  const color = digits.length === 3 ? [...digits].map(n => n + n).join('') : digits;
  assert.match(color, /^[0-9a-f]{6}$/i);
  return [.2126, .7152, .0722].reduce((total, weight, i) => {
    const s = parseInt(color.slice(i * 2, i * 2 + 2), 16) / 255;
    return total + weight * (s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4);
  }, 0);
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
}

for (const [theme, extras] of [['light', {}], ['dark', dark]]) {
  const tokens = { ...light, ...extras };
  test(theme + ' shared text and status colors meet AA on everyday surfaces', () => {
    for (const foreground of ['ink', 'mut', 'sub', 'acc', 'up', 'down']) {
      for (const surface of ['bg', 'raised-bg', 'inset-bg', 'float-bg']) {
        const ratio = contrast(tokens[foreground], tokens[surface]);
        assert.ok(ratio >= 4.5, `${foreground} on ${surface}: ${ratio.toFixed(2)}:1`);
      }
    }
    assert.ok(contrast(tokens['on-acc-fill'], tokens['acc-fill']) >= 4.5);
  });
}

test('shared spacing is on the 4px scale and dark panels lighten with depth', () => {
  for (const [name, size] of Object.entries(light).filter(([key]) => /^space-\d+$/.test(key))) {
    assert.equal(size, Number(name.split('-')[1]) * 4 + 'px');
  }
  assert.ok(luminance(dark.bg) < luminance(dark['raised-bg']));
  assert.ok(luminance(dark['raised-bg']) < luminance(dark['float-bg']));
});
