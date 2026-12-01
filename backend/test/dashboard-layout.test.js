import test from 'node:test';
import assert from 'node:assert/strict';
import { validLayout } from '../src/dashboard-layout.js';

test('a layout needs known widgets, allowed sizes, no repeats and the rules widget', () => {
  assert.ok(validLayout([{ id: 'rules', size: 'M' }, { id: 'streak', size: 'S' }]));
  assert.ok(!validLayout([{ id: 'streak', size: 'S' }]));
  assert.ok(!validLayout([{ id: 'rules', size: 'S' }]));
  assert.ok(!validLayout([{ id: 'rules', size: 'M' }, { id: 'rules', size: 'L' }]));
  assert.ok(!validLayout([{ id: 'rules', size: 'M' }, { id: 'nope', size: 'S' }]));
  assert.ok(validLayout([{ id: 'rules', size: 'M' }, { id: 'mistakes', size: 'L' }, { id: 'badges', size: 'S' }, { id: 'plan', size: 'L' }, { id: 'events', size: 'M' }, { id: 'coach', size: 'L' }]));
  assert.ok(!validLayout([{ id: 'rules', size: 'M' }, { id: 'coach', size: 'S' }]));
  assert.ok(!validLayout([{ id: 'rules', size: 'M' }, { id: 'badges', size: 'L' }]));
  assert.ok(!validLayout('rules'));
});
