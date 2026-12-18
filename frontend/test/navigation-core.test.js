import test from 'node:test';
import assert from 'node:assert/strict';
import { pathLengths, snap, progress, stepPositions, turnIcon, meters } from '../src/features/events/navigation-core.js';

// A straight road going north, about 2.2 km, then east about 1.1 km.
const path = [[12.00, 77.00], [12.01, 77.00], [12.02, 77.00], [12.02, 77.01]];
const route = { path, seconds: 600, steps: [
  { text: 'Head north', at: path[0] }, { text: 'Turn right', at: path[2] }, { text: 'Arrive', at: path[3] }] };
const cum = pathLengths(path), at = stepPositions(route, cum);

test('path lengths and step positions grow along the road', () => {
  assert.ok(Math.abs(cum[3] - (meters(path[0], path[2]) + meters(path[2], path[3]))) < 1);
  assert.deepEqual(at.map(Math.round), [0, Math.round(cum[2]), Math.round(cum[3])]);
});

test('a position on the road is on route and counts down the distance left', () => {
  const p = progress(route, cum, at, [12.005, 77.0]);
  assert.equal(p.offRoute, false); assert.equal(p.step, 0);
  assert.ok(Math.abs(p.metersLeft - (cum[3] - 556)) < 15);
  assert.ok(p.secondsLeft > 0 && p.secondsLeft < 600);
});

test('after the corner the next step is current', () => {
  assert.equal(progress(route, cum, at, [12.0205, 77.003]).step, 1);
});

test('far from the road is off route, and the end is arrival', () => {
  assert.equal(progress(route, cum, at, [12.005, 77.01]).offRoute, true);
  assert.equal(progress(route, cum, at, [12.02, 77.0099]).arrived, true);
  assert.equal(snap(path, cum, [12.01, 77.0]).off < 1, true);
});

test('turn arrows come from the wording', () => {
  assert.equal(turnIcon('Turn left onto X'), 'back'); assert.equal(turnIcon('Turn right'), 'forward');
  assert.equal(turnIcon('You have arrived'), 'pin'); assert.equal(turnIcon('Continue'), 'up');
});

import { spokenDistance, duePrompts } from '../src/features/events/navigation-core.js';
test('distances are said the way people say them', () => {
  assert.equal(spokenDistance(280), '300 metres'); assert.equal(spokenDistance(42), '40 metres');
  assert.equal(spokenDistance(1000), '1 kilometre'); assert.equal(spokenDistance(2700), '2.7 kilometres');
});
test('a turn is announced once ahead and once at the corner, never while off route', () => {
  const said = new Set();
  const g = (toNext, over = {}) => ({ step: 0, toNext, offRoute: false, ...over });
  assert.deepEqual(duePrompts(route, g(900), said), []);
  assert.deepEqual(duePrompts(route, g(290), said), ['In 300 metres, Turn right']);
  assert.deepEqual(duePrompts(route, g(250), said), []);
  assert.deepEqual(duePrompts(route, g(40), said), ['Turn right']);
  assert.deepEqual(duePrompts(route, g(30), said), []);
  assert.deepEqual(duePrompts(route, g(10, { offRoute: true }), new Set()), []);
});

import { acceptFix, recentSpeed, liveSeconds, promptDistances } from '../src/features/events/navigation-core.js';
test('vague fixes are ignored after the first', () => {
  assert.equal(acceptFix(null, 900), true); assert.equal(acceptFix([1, 2], 900), false); assert.equal(acceptFix([1, 2], 12), true);
});
test('speed comes from the recent fixes and moves the time left', () => {
  const t0 = 1_000_000, fixes = [{ t: t0, lat: 12, lon: 77 }, { t: t0 + 30_000, lat: 12.0027, lon: 77 }]; // about 300 m in 30 s
  const v = recentSpeed(fixes, t0 + 31_000);
  assert.ok(v > 9 && v < 11);
  const g = { metersLeft: 5000, secondsLeft: 900 };
  assert.equal(liveSeconds(g, null), 900); assert.equal(liveSeconds(g, 0.3), 900);
  assert.ok(liveSeconds(g, 20) < 900 && liveSeconds(g, 4) > 900);
});
test('voice prompts come earlier when you are fast', () => {
  assert.equal(promptDistances(null).far, 300); assert.ok(promptDistances(30).far >= 700); assert.equal(promptDistances(null, 'walk').far, 120);
});

import { incidentPositions, dueIncidents } from '../src/features/events/navigation-core.js';
test('incidents ahead are spoken once, only when close enough', () => {
  const r = { ...route, incidents: [{ at: path[2], text: 'Road works' }, { at: path[3], text: 'Accident' }] };
  const pos = incidentPositions(r, cum), said = new Set();
  assert.deepEqual(dueIncidents(r, pos, 0, said), []);
  const first = dueIncidents(r, pos, pos[0] - 400, said);
  assert.deepEqual(first.map((x) => x.text), ['Road works']);
  assert.deepEqual(dueIncidents(r, pos, pos[0] - 300, said), []);
  assert.deepEqual(dueIncidents(r, pos, pos[0] + 10, said).map((x) => x.text), []);
});

import { toPoint } from '../src/features/events/navigation-core.js';
test('the server gets a lat/lon object, not a pair', () => {
  assert.deepEqual(toPoint([12.97, 77.59]), { lat: 12.97, lon: 77.59 });
});

import { readFileSync } from 'node:fs';
import * as core from '../src/features/events/navigation-core.js';
test('the navigation screen imports every core helper it calls', () => {
  const src = readFileSync(new URL('../src/features/events/discover-navigate.js', import.meta.url), 'utf8');
  const imported = src.match(/import \{([^}]*)\} from '\.\/navigation-core\.js'/)[1].split(',').map((x) => x.trim());
  for (const name of Object.keys(core)) {
    if (new RegExp(`\\b${name}\\(`).test(src.replace(/import[^;]*;/, ''))) assert.ok(imported.includes(name), `${name} is used but not imported`);
  }
});

import { bearingDeg, pointAlong, routeBearing, easeBearing } from '../src/features/events/navigation-core.js';
test('bearings point the way the route goes', () => {
  assert.ok(Math.abs(bearingDeg([12, 77], [12.01, 77])) < 1);          // north
  assert.ok(Math.abs(bearingDeg([12, 77], [12, 77.01]) - 90) < 1);     // east
  assert.ok(Math.abs(routeBearing(path, cum, 10) - 0) < 2);            // first leg goes north
  assert.ok(Math.abs(routeBearing(path, cum, cum[2] + 50) - 90) < 2);  // after the corner it goes east
  const mid = pointAlong(path, cum, cum[1] / 2); assert.ok(Math.abs(mid[0] - 12.005) < 0.0005);
});
test('the map eases the short way round', () => {
  assert.ok(easeBearing(350, 10, 1) > 350 && easeBearing(350, 10, 1) <= 370.001);
  assert.equal(Math.round(easeBearing(0, 90, 0.5)), 45);
});

import { leaveText } from '../src/features/events/navigation-core.js';
test('leave-by wording: a time when there is room, "now" when there is not', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const ahead = leaveText({ by: '2026-12-20T12:00:00Z', arriveBy: '2026-12-20T13:00:00Z', seconds: 1800, basis: 'predicted' }, now);
  assert.match(ahead.headline, /^Leave by /); assert.match(ahead.detail, /predicted traffic/);
  const tight = leaveText({ by: '2026-12-20T10:00:00Z', arriveBy: '2026-12-20T10:20:00Z', seconds: 1800, basis: 'now' }, now);
  assert.equal(tight.headline, 'Leave now'); assert.equal(tight.late, true); assert.match(tight.detail, /a little after/);
  assert.equal(leaveText(null), null);
});

import { countdownText } from '../src/features/events/event-countdown.js';
import { leaveSummary } from '../src/features/events/event-leave.js';
test('countdown words the time left and goes quiet once an event is over', () => {
  const now = Date.parse('2026-12-20T10:00:00Z'), at = (m) => new Date(now + m * 60000).toISOString();
  assert.equal(countdownText(at(25), at(85), now), 'Starts in 25 min');
  assert.equal(countdownText(at(190), at(250), now), 'Starts in 3 h 10 min');
  assert.equal(countdownText(at(60 * 24 + 180), at(60 * 26), now), 'Starts in 1 day 3 h');
  assert.equal(countdownText(at(60 * 24 * 5), at(60 * 24 * 5 + 60), now), 'Starts in 5 days');
  assert.equal(countdownText(at(-10), at(50), now), 'Live now');
  assert.equal(countdownText(at(-90), at(-30), now), '');
});
test('leave summary says when to leave, or only the drive time when there is no start time to plan for', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const out = { seconds: 1500, delaySeconds: 300, leave: { by: new Date(now + 3600e3).toISOString(), arriveBy: new Date(now + 5400e3).toISOString(), seconds: 1500, basis: 'predicted' } };
  assert.match(leaveSummary(out, now), /^Leave by .*25 min by car, 5 min of it traffic\./);
  assert.equal(leaveSummary({ seconds: 600, delaySeconds: 0 }, now), '10 min by car.');
  assert.equal(leaveSummary(null, now), '');
});

import { subscribeLinks } from '../src/features/events/discover-subscribe.js';
test('subscribe links point every calendar app at the same feed, for one city when chosen', () => {
  const all = subscribeLinks('https://ledgerline.example');
  assert.equal(all.https, 'https://ledgerline.example/api/event-feed');
  assert.equal(all.webcal, 'webcal://ledgerline.example/api/event-feed');
  assert.ok(all.google.startsWith('https://calendar.google.com/calendar/r?cid=webcal'));
  const blr = subscribeLinks('https://ledgerline.example', 'Bengaluru');
  assert.equal(blr.https, 'https://ledgerline.example/api/event-feed?city=Bengaluru');
  assert.match(blr.outlook, /name=Ledgerline%20events%20in%20Bengaluru/);
});

import { suggestReply, waitingLabel, replyFor } from '../src/features/tickets/replies.js';
test('suggested replies follow what is known about the customer', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  const base = { found: true, account: { name: 'Asha Rao', verified: true }, orders: [], imports: [], mtLinks: [] };
  assert.equal(suggestReply({ found: false }, {}), null);
  assert.equal(suggestReply(base, { subject: 'hi', topic: 'Bug' }, now), null);
  assert.match(suggestReply({ ...base, orders: [{ payment_state: 'pending', created_at: '2026-12-17T10:00:00Z' }] }, { subject: 'x', topic: 'Billing' }, now).text, /^Hi Asha,/);
  assert.match(suggestReply({ ...base, imports: [{ rows_total: 40, rows_new: 0 }] }, { subject: 'My import is empty', topic: 'Bug' }, now).why, /import/i);
  assert.match(replyFor('Fixed, please confirm', ''), /^Hi there,/);
});
test('waiting labels flag late tickets sooner when urgent', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  const at = (h) => new Date(now - h * 36e5).toISOString();
  assert.equal(waitingLabel({ status: 'resolved' }, now), null);
  assert.equal(waitingLabel({ status: 'open', unanswered: true, priority: 'Normal', updated_at: at(5) }, now).late, false);
  assert.equal(waitingLabel({ status: 'open', unanswered: true, priority: 'Urgent', updated_at: at(5) }, now).late, true);
  assert.equal(waitingLabel({ status: 'open', unanswered: false, priority: 'Normal', updated_at: at(80) }, now).text, 'Quiet for 3 days');
});
