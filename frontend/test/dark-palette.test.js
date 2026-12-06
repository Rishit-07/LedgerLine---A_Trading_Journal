import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const controls = readFileSync(new URL('../src/styles/controls.css', import.meta.url), 'utf8');
const dark = source.match(/:root\.dark\s*\{([^}]*)}/)?.[1] ?? '';
const light = source.match(/:root\s*\{([^}]*)}/)?.[1] ?? '';
const token = (text, name) => text.match(new RegExp(`--${name}:\\s*([^;]*);`))?.[1].trim();
const rgb = (hex) => {
  const expanded = /^#[0-9a-f]{3}$/i.test(hex) ? hex.replace(/[0-9a-f]/ig, value => value + value) : hex;
  assert.match(expanded, /^#[0-9a-f]{6}$/i);
  return expanded.slice(1).match(/../g).map(value => parseInt(value, 16));
};
const mix = (first, second, proportion) => first.map((value, index) => value * proportion + second[index] * (1 - proportion));
const luminance = (color) => color
  .map(value => value / 255)
  .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
  .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
const contrast = (a, b) => {
  const values = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (values[1] + .05) / (values[0] + .05);
};
const palette = (name) => rgb(token(dark, name));

test('dark background, raised cards and inset controls retain accessible typography', () => {
  const surfaces = ['bg', 'raised-bg', 'inset-bg'];
  assert.ok(luminance(palette('raised-bg')) > luminance(palette('bg')));
  assert.ok(luminance(palette('inset-bg')) < luminance(palette('bg')));
  for (const surface of surfaces) {
    for (const label of ['ink', 'sub', 'mut', 'acc']) {
      const ratio = contrast(palette(label), palette(surface));
      assert.ok(ratio >= 4.5, `${label} on ${surface} contrast: ${ratio}`);
    }
    const glow = token(dark,'glow').match(/[\d.]+/g).map(Number);
    assert.ok(contrast(palette('acc'), mix(glow.slice(0,3), palette(surface), glow[3])) >= 4.5,
      `Accent links and ghost buttons remain legible over the glow on ${surface}.`);
  }
});

test('white primary labels and dark outlines meet the contrast minimums', () => {
  const fill = palette('acc-fill');
  const darkControls = controls.match(/:root\.dark\s*\{([^}]*)}/)?.[1] ?? '';
  for (const name of ['field-border', 'btn-secondary-edge']) {
    const pct = Number(token(darkControls, name).match(/var\(--ink\)\s+(\d+)%/)?.[1]) / 100;
    const edge = mix(palette('ink'), palette('bg'), pct);
    for (const surface of ['bg', 'raised-bg', 'inset-bg']) {
      assert.ok(contrast(edge, palette(surface)) >= 3, `${name} on ${surface}`);
    }
  }
  assert.ok(contrast(fill, palette('raised-bg')) >= 3);
});

test('both themes retain readable white labels on saturated primary buttons, including hover sheen', () => {
  for (const theme of [light, dark]) {
    const sheen = Number(token(theme, 'btn-sheen').match(/\/\s*(\d*\.?\d+)/)?.[1]);
    assert.ok(Number.isFinite(sheen));
    const label = rgb(token(theme, 'on-acc-fill'));
    const fill = rgb(token(theme, 'acc-fill'));
    assert.deepEqual(label, [255, 255, 255]);
    assert.ok(contrast(label, fill) >= 4.5);
    assert.ok(contrast(label, mix(label, fill, sheen)) >= 4.5);
    assert.ok(contrast(fill, rgb(token(theme, 'raised-bg') ?? token(theme, 'bg'))) >= 3);
  }
});

test('light panels and inset controls remain distinct from the canvas', () => {
  const surface = name => rgb(token(light, name));
  assert.ok(luminance(surface('raised-bg')) > luminance(surface('bg')));
  assert.ok(luminance(surface('inset-bg')) < luminance(surface('bg')));
  assert.notDeepEqual(surface('acc'), surface('acc-fill'));
});
