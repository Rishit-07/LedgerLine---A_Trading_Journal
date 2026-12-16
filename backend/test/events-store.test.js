import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { eventsStore } from '../src/events.js';

const url = process.env.STREAK_TEST_DATABASE_URL;
const opts = { skip: !url && 'needs STREAK_TEST_DATABASE_URL with migrations applied' };
const pool = url ? new pg.Pool({ connectionString: url, max: 12 }) : null;
const made = [];

/** Runs fn with a store in its own committed transaction, the way the API does. */
async function as(fn) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const store = eventsStore(async (sql, p) => (await db.query(sql, p)).rows, { lookupUid: async (email) => email.split('@')[0] });
    const out = await fn(store);
    await db.query('COMMIT');
    return out;
  } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}
const user = async () => { const id = 'evt-test-' + randomUUID(); await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [id]); made.push(id); return id; };
const base = (o = {}) => ({ title: 'Sunday journal review', format: 'in_person', cityKey: 'mumbai-in', venue: 'The Collective, Hill Road', startsAt: new Date(Date.now() + 864e5).toISOString(), endsAt: new Date(Date.now() + 864e5 + 36e5).toISOString(), tz: 'Asia/Kolkata', ...o });
const rejects = (p, status) => assert.rejects(p, (e) => e.status === status);

test.after(async () => { if (!pool) return; if (made.length) await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid = ANY($1)', [made]); await pool.end(); });

test('create, privacy of venue and meeting link, discover rules', opts, async () => {
  const host = await user(), guest = await user(), club = randomUUID();
  const avatar = Buffer.from([1, 2, 3, 4]);
  await pool.query('INSERT INTO user_profile(user_id, display_name, profile_picture) VALUES ($1,$2,$3)', [host, 'Event host', avatar]);
  const pub = await as((s) => s.create(host, base({ title: 'Public one' })));
  const unl = await as((s) => s.create(host, base({ title: 'Unlisted one', visibility: 'unlisted' })));
  await rejects(as((s) => s.create(host, base({ visibility: 'club' }))), 400); // club only needs a club host
  await rejects(as((s) => s.create(host, base({ hostClubId: club }))), 403);
  await rejects(as((s) => s.create(host, base({ cityKey: '1,2' }))), 400); // no client coordinates
  const list = await as((s) => s.discover(guest));
  assert.ok(list.events.some((e) => e.slug === pub.slug)); assert.ok(!list.events.some((e) => e.slug === unl.slug));
  assert.ok(list.events.every((e) => e.venue === undefined && e.locked === true || e.myRole));
  const seen = await as((s) => s.view(guest, pub.slug));
  assert.equal(seen.follow.host, false);
  assert.deepEqual(seen.hosts, [{ name: 'Event host', role: 'host', avatar: avatar.toString('base64') }]);
  assert.equal(seen.event.venue, undefined); assert.equal(seen.event.locked, true); assert.equal(seen.guests, undefined); // showGuests is off
  assert.equal((await as((s) => s.view(guest, unl.slug))).event.title, 'Unlisted one'); // by link it opens
  await as((s) => s.register(guest, pub.slug, {}));
  assert.equal((await as((s) => s.view(guest, pub.slug))).event.venue, 'The Collective, Hill Road');
});

test('club only events are hidden from non-members, even by link', opts, async () => {
  const host = await user(), member = await user(), outsider = await user();
  const club = (await pool.query(`INSERT INTO clubs(owner_id,name,description) VALUES($1,'Evt test club','x') RETURNING id`, [host])).rows[0].id;
  await pool.query('INSERT INTO club_members(user_id,club_id) VALUES($1,$2)', [member, club]);
  try {
    const { slug } = await as((s) => s.create(host, base({ title: 'Club night', visibility: 'club', hostClubId: club })));
    assert.equal((await as((s) => s.view(member, slug))).event.title, 'Club night');
    await rejects(as((s) => s.view(outsider, slug)), 404);
    await rejects(as((s) => s.register(outsider, slug, {})), 404);
    assert.ok(!(await as((s) => s.discover(member))).events.some((e) => e.slug === slug)); // never in Discover
  } finally { await pool.query('DELETE FROM clubs WHERE id=$1', [club]); }
});

test('registration form: required answers enforced, old answers keep their question when the form changes', opts, async () => {
  const host = await user(), g = await user();
  const { slug } = await as((s) => s.create(host, base({ form: [{ type: 'long', label: 'Why come?', required: true }, { type: 'choice', label: 'Level', options: ['New', 'Old'], required: false }] })));
  const form = (await as((s) => s.view(g, slug))).form;
  await assert.rejects(as((s) => s.register(g, slug, {})), (e) => e.status === 422 && form[0].id in e.problems);
  await as((s) => s.register(g, slug, { [form[0].id]: 'Learn' }));
  const regId = (await pool.query(`SELECT r.id FROM event_registrations r JOIN events e ON e.id=r.event_id WHERE e.slug=$1`, [slug])).rows[0].id;
  await as((s) => s.saveForm(host, slug, [{ type: 'short', label: 'Totally new question', required: true }]));
  const row = (await pool.query('SELECT answers FROM event_registrations WHERE id=$1', [regId])).rows[0];
  assert.equal(row.answers[0].label, 'Why come?'); assert.equal(row.answers[0].value, 'Learn');
  const m = await as((s) => s.manage(host, slug));
  assert.equal(m.guests[0].answers[0].label, 'Why come?');
});

test('approval flow: request, venue hidden, approve gives a ticket, and declined requests cool down', opts, async () => {
  const host = await user(), a = await user(), b = await user(), stranger = await user();
  const { slug } = await as((s) => s.create(host, base({ requireApproval: true })));
  assert.equal((await as((s) => s.register(a, slug, {}))).status, 'pending');
  assert.equal((await as((s) => s.register(b, slug, {}))).status, 'pending');
  const v = await as((s) => s.view(a, slug)); assert.equal(v.event.venue, undefined); assert.equal(v.ticket, undefined);
  const pending = (await as((s) => s.manage(host, slug))).guests;
  await rejects(as((s) => s.decide(stranger, slug, pending[0].id, true)), 404);
  await as((s) => s.decide(host, slug, pending[0].id, true));
  await as((s) => s.decide(host, slug, pending[1].id, false));
  const got = await as((s) => s.view(a, slug));
  assert.equal(got.viewer.status, 'going'); assert.ok(got.ticket.token.length === 22); assert.equal(got.event.venue, 'The Collective, Hill Road');
  assert.equal((await as((s) => s.view(b, slug))).viewer.status, 'declined');
  const { viewer: { reapplyAt } } = await as((s) => s.view(b, slug));
  await assert.rejects(as((s) => s.register(b, slug, {})), (e) => e.status === 429 && e.retryAt === reapplyAt);
  await as((s) => s.setSaved(b, slug, true));
  const saved = (await as((s) => s.mine(b))).saved.find((e) => e.slug === slug);
  assert.equal(saved.myStatus, 'declined');
  assert.equal(saved.venue, undefined);
  await pool.query("UPDATE event_registrations SET updated_at=now()-interval '24 hours 1 second' WHERE id=$1", [pending[1].id]);
  const attempts = await Promise.all([as((s) => s.register(b, slug, {})), as((s) => s.register(b, slug, {}))]);
  assert.ok(attempts.every((a) => a.status === 'pending'));
  assert.equal(attempts.filter((a) => a.already).length, 1);
  await rejects(as((s) => s.decide(host, slug, pending[1].id, false, pending[1].at)), 409);
  await pool.query("UPDATE events SET starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour' WHERE slug=$1", [slug]);
  assert.equal((await as((s) => s.mine(b))).saved.find((e) => e.slug === slug).past, true);
  await rejects(as((s) => s.register(b, slug, {})), 409);
  await rejects(as((s) => s.decide(host, slug, pending[0].id, false)), 409); // already answered
});

test('capacity race: 9 people at once for 3 places gives exactly 3 going and 6 waiting', opts, async () => {
  const host = await user(); const people = await Promise.all(Array.from({ length: 9 }, user));
  const { slug } = await as((s) => s.create(host, base({ capacity: 3 })));
  const results = await Promise.all(people.map((p) => as((s) => s.register(p, slug, {}))));
  assert.equal(results.filter((r) => r.status === 'going').length, 3);
  assert.equal(results.filter((r) => r.status === 'waitlisted').length, 6);
  const m = await as((s) => s.manage(host, slug)); assert.equal(m.counts.going, 3); assert.equal(m.counts.waitlist, 6);
});

test('parallel retries of the same RSVP create exactly one registration and ticket', opts, async () => {
  const host = await user(), guest = await user();
  const { slug } = await as((s) => s.create(host, base({ capacity: 1 })));
  const results = await Promise.all([1, 2, 3].map(() => as((s) => s.register(guest, slug, {}))));
  assert.ok(results.every((r) => r.status === 'going'));
  assert.equal(results.filter((r) => !r.already).length, 1);
  const counts = (await pool.query(`SELECT count(DISTINCT r.id)::int AS registrations, count(t.id)::int AS tickets
    FROM events e JOIN event_registrations r ON r.event_id=e.id
    LEFT JOIN event_tickets t ON t.registration_id=r.id WHERE e.slug=$1`, [slug])).rows[0];
  assert.deepEqual(counts, { registrations: 1, tickets: 1 });
});

test('concurrent approvals for the last seat are serialized and retries do not issue another ticket', opts, async () => {
  const host = await user(), a = await user(), b = await user();
  const { slug } = await as((s) => s.create(host, base({ capacity: 1, requireApproval: true })));
  await Promise.all([a, b].map((uid) => as((s) => s.register(uid, slug, {}))));
  const { guests } = await as((s) => s.manage(host, slug));
  const results = await Promise.all(guests.map((g) => as((s) => s.decide(host, slug, g.id, true))));
  assert.deepEqual(results.map((r) => r.status).sort(), ['going', 'waitlisted']);
  const winner = guests[results.findIndex((r) => r.status === 'going')];
  assert.deepEqual(await as((s) => s.decide(host, slug, winner.id, true)), { status: 'going', already: true });
  const { rows } = await pool.query('SELECT t.id FROM event_tickets t JOIN events e ON e.id=t.event_id WHERE e.slug=$1', [slug]);
  assert.equal(rows.length, 1);
});

test('host approval reclaims an expired offer and does not seat after cancellation', opts, async () => {
  const host = await user(), a = await user(), b = await user(), c = await user();
  const { slug } = await as((s) => s.create(host, base({ capacity: 1, requireApproval: true })));
  await Promise.all([a, b, c].map((uid) => as((s) => s.register(uid, slug, {}))));
  const { guests } = await as((s) => s.manage(host, slug));
  await as((s) => s.decide(host, slug, guests[0].id, true));
  await as((s) => s.decide(host, slug, guests[1].id, true));
  const { rows: [seated] } = await pool.query('SELECT user_id FROM event_registrations WHERE id=$1', [guests[0].id]);
  await as((s) => s.cancelMine(seated.user_id, slug));
  await pool.query("UPDATE event_registrations SET offer_expires_at=now()-interval '1 minute' WHERE id=$1", [guests[1].id]);
  assert.equal((await as((s) => s.decide(host, slug, guests[2].id, true))).status, 'going');

  const event = await as((s) => s.create(host, base({ requireApproval: true })));
  await as((s) => s.register(a, event.slug, {}));
  const req = (await as((s) => s.manage(host, event.slug))).guests[0];
  await as((s) => s.cancelEvent(host, event.slug));
  await rejects(as((s) => s.decide(host, event.slug, req.id, true)), 409);
});

test('waitlist: oldest is offered the freed seat, 12 hours to confirm, then it passes on', opts, async () => {
  const host = await user(); const [a, b, c] = [await user(), await user(), await user()];
  const { slug } = await as((s) => s.create(host, base({ capacity: 1 })));
  await as((s) => s.register(a, slug, {})); await as((s) => s.register(b, slug, {})); await as((s) => s.register(c, slug, {}));
  await as((s) => s.cancelMine(a, slug));
  assert.equal((await as((s) => s.view(b, slug))).viewer.status, 'offered'); // oldest waiter, not c
  assert.equal((await as((s) => s.view(c, slug))).viewer.status, 'waitlisted');
  assert.equal((await as((s) => s.view(b, slug))).ticket, undefined); // an offer is not a ticket yet
  await pool.query(`UPDATE event_registrations SET offer_expires_at=now()-interval '1 minute' WHERE user_id=$1`, [b]);
  assert.equal((await as((s) => s.confirmOffer(b, slug))).status, 'expired'); // too late
  assert.equal((await as((s) => s.view(c, slug))).viewer.status, 'offered'); // passed to the next person
  assert.equal((await as((s) => s.confirmOffer(c, slug))).status, 'going');
  assert.deepEqual(await as((s) => s.confirmOffer(c, slug)), { status: 'going', already: true });
});

test('tickets are single use under a race, work by code, and die on cancel', opts, async () => {
  const host = await user(), staff = await user(), g = await user(), h = await user();
  const { slug } = await as((s) => s.create(host, base()));
  await as((s) => s.setRole(host, slug, { email: staff + '@x.test', role: 'checkin' }));
  await as((s) => s.register(g, slug, {})); await as((s) => s.register(h, slug, {}));
  const t = (await as((s) => s.view(g, slug))).ticket;
  const peek = await as((s) => s.scan(staff, slug, { token: t.token, peek: true }));
  assert.equal(peek.result, 'valid'); // peek never consumes
  const tries = await Promise.all([1, 2, 3, 4].map(() => as((s) => s.scan(staff, slug, { token: t.token }))));
  assert.equal(tries.filter((r) => r.result === 'valid').length, 1); assert.equal(tries.filter((r) => r.result === 'used').length, 3);
  assert.equal((await as((s) => s.scan(staff, slug, { token: 'A'.repeat(22) }))).result, 'not_on_list');
  assert.equal((await as((s) => s.scan(staff, slug, { token: 'bad token' }))).result, 'not_on_list');
  const other = (await as((s) => s.view(h, slug))).ticket;
  assert.equal((await as((s) => s.scan(staff, slug, { code: other.code.toLowerCase() }))).result, 'valid');
  const { slug: slug2 } = await as((s) => s.create(host, base({ title: 'Other event' })));
  assert.equal((await as((s) => s.scan(host, slug2, { token: t.token }))).result, 'not_on_list'); // a ticket works only for its own event
  const doneId = (await as((x) => x.manage(host, slug))).guests.find((x) => x.status === 'checked_in').id;
  await as((s) => s.checkin(staff, slug, doneId, true));
  await as((s) => s.cancelMine(g, slug));
  assert.equal((await as((s) => s.scan(staff, slug, { token: t.token }))).result, 'not_on_list');
  await rejects(as((s) => s.scan(g, slug, { token: t.token })), 404); // a guest cannot scan
});

test('only the original host can remove the checked-in guest; their seat and ticket are revoked', opts, async () => {
  const host = await user(), co = await user(), staff = await user(), guest = await user(), waiting = await user();
  const { slug } = await as((s) => s.create(host, base({ capacity: 1 })));
  await as((s) => s.setRole(host, slug, { email: co + '@x', role: 'co_host' }));
  await as((s) => s.setRole(host, slug, { email: staff + '@x', role: 'checkin' }));
  await as((s) => s.register(guest, slug, {}));
  await as((s) => s.register(waiting, slug, {}));
  const view = await as((s) => s.view(guest, slug));
  await as((s) => s.checkin(staff, slug, view.viewer.registrationId));
  const checked = await as((s) => s.view(guest, slug));
  const { registrationId: id, checkedInAt: at } = checked.viewer;
  await rejects(as((s) => s.removeGuest(co, slug, id, at)), 403);
  await rejects(as((s) => s.removeGuest(staff, slug, id, at)), 403);
  await rejects(as((s) => s.removeGuest(guest, slug, id, at)), 404);
  await rejects(as((s) => s.removeGuest(host, slug, id, 'stale')), 409);
  assert.equal((await as((s) => s.removeGuest(host, slug, id, at))).status, 'cancelled');
  const { rows:[history] } = await pool.query('SELECT status, decided_by, checked_in_at FROM event_registrations WHERE id=$1', [id]);
  assert.equal(history.status, 'cancelled');
  assert.equal(history.decided_by, host);
  assert.equal(history.checked_in_at.toISOString(), at);
  assert.equal((await as((s) => s.manage(host, slug))).counts.checkedIn, 0);
  assert.equal((await as((s) => s.view(waiting, slug))).viewer.status, 'offered');
  assert.equal((await as((s) => s.scan(staff, slug, { token: checked.ticket.token }))).result, 'not_on_list');
  await rejects(as((s) => s.removeGuest(host, slug, id, at)), 409);
});

test('undo reverses check-in without cancelling; the host can then remove the registration', opts, async () => {
  const host = await user(), guest = await user(), waiting = await user();
  const { slug } = await as((s) => s.create(host, base({ capacity: 1 })));
  await as((s) => s.register(guest, slug, {}));
  await as((s) => s.register(waiting, slug, {}));
  const first = await as((s) => s.view(guest, slug));
  const id = first.viewer.registrationId;
  await as((s) => s.checkin(host, slug, id));
  const checked = (await as((s) => s.manage(host, slug))).guests.find((g) => g.id === id);
  assert.equal((await as((s) => s.checkin(host, slug, id, true))).status, 'going');
  const undone = await as((s) => s.manage(host, slug));
  const going = undone.guests.find((g) => g.id === id);
  assert.equal(undone.counts.going, 1);
  assert.equal(undone.counts.checkedIn, 0);
  assert.equal(going.status, 'going');
  assert.equal(going.canRemove, true);
  assert.equal((await as((s) => s.scan(host, slug, { token: first.ticket.token, peek: true }))).result, 'valid');
  await rejects(as((s) => s.removeGuest(host, slug, id, checked.checkedInAt)), 409);
  await rejects(as((s) => s.removeGuest(host, slug, id, null, 'stale')), 409);
  assert.equal((await as((s) => s.removeGuest(host, slug, id, null, going.registrationUpdatedAt))).status, 'cancelled');
  const removed = await as((s) => s.manage(host, slug));
  assert.equal(removed.counts.going, 0);
  assert.ok(!removed.guests.some((g) => g.id === id));
  assert.equal((await as((s) => s.view(waiting, slug))).viewer.status, 'offered');
  assert.equal((await as((s) => s.scan(host, slug, { token: first.ticket.token, peek: true }))).result, 'not_on_list');
});

test('the host can remove their own RSVP without losing event management', opts, async () => {
  const host = await user();
  const { slug } = await as((s) => s.create(host, base()));
  await as((s) => s.register(host, slug, {}));
  const { guests: [own] } = await as((s) => s.manage(host, slug));
  assert.equal(own.canRemove, true);
  await as((s) => s.removeGuest(host, slug, own.id, null, own.registrationUpdatedAt));
  const after = await as((s) => s.manage(host, slug));
  assert.equal(after.role, 'host');
  assert.equal(after.guestTotal, 0);
});

test('role matrix over the API: what each role may do and read', opts, async () => {
  const host = await user(), co = await user(), staff = await user(), guest = await user(), nobody = await user();
  const { slug } = await as((s) => s.create(host, base({ title: 'Matrix event', requireApproval: true, form: [{ type: 'short', label: 'Phone', required: false }] })));
  await as((s) => s.setRole(host, slug, { email: co + '@x', role: 'co_host' }));
  await as((s) => s.setRole(host, slug, { email: staff + '@x', role: 'checkin' }));
  const f = (await as((s) => s.view(guest, slug))).form; await as((s) => s.register(guest, slug, { [f[0].id]: '98xxx' }));
  const regId = (await as((s) => s.manage(host, slug))).guests[0].id;
  // reading: names for everyone on the team, answers for host and co-host only
  assert.equal((await as((s) => s.manage(host, slug))).guests[0].answers[0].value, '98xxx');
  assert.equal((await as((s) => s.manage(co, slug))).guests[0].answers[0].value, '98xxx');
  const sm = await as((s) => s.manage(staff, slug)); assert.deepEqual(sm.guests, []); assert.equal(sm.fullList, false); // staff must search by name
  await rejects(as((s) => s.manage(nobody, slug)), 404); await rejects(as((s) => s.manage(guest, slug)), 404);
  // writing
  await rejects(as((s) => s.decide(staff, slug, regId, true)), 403);
  await rejects(as((s) => s.update(staff, slug, { title: 'x' })), 403);
  await rejects(as((s) => s.saveForm(staff, slug, [])), 403);
  await rejects(as((s) => s.message(staff, slug, { body: 'hi' })), 403);
  await rejects(as((s) => s.setRole(staff, slug, { email: nobody + '@x', role: 'checkin' })), 403);
  await rejects(as((s) => s.cancelEvent(co, slug)), 403); await rejects(as((s) => s.cancelEvent(staff, slug)), 403);
  await rejects(as((s) => s.setSwitches(co, slug, { cohostCanCancel: true })), 403);
  await rejects(as((s) => s.removeRole(co, slug, staff)), 403);
  await rejects(as((s) => s.setRole(co, slug, { userId: staff, role: 'co_host' })), 403); // only the host changes a role
  assert.equal((await as((s) => s.decide(co, slug, regId, true))).status, 'going');
  assert.equal((await as((s) => s.update(co, slug, { title: 'Matrix event 2' }))).slug, slug);
  assert.equal((await as((s) => s.message(co, slug, { body: 'Doors open at 10:45' }))).sent, 1);
  await rejects(as((s) => s.message(co, slug, { body: 'Buy EURUSD now, target price 1.10' })), 422); // no signals
  // switches
  await as((s) => s.setSwitches(host, slug, { cohostCanInvite: false })); await rejects(as((s) => s.setRole(co, slug, { email: nobody + '@x', role: 'checkin' })), 403);
  await as((s) => s.setSwitches(host, slug, { cohostCanInvite: true })); await as((s) => s.setRole(co, slug, { email: nobody + '@x', role: 'checkin' }));
  await as((s) => s.setSwitches(host, slug, { staffSeeList: true })); assert.equal((await as((s) => s.manage(staff, slug))).guests.length > 0, true);
  assert.equal((await as((s) => s.manage(staff, slug))).guests[0].answers, undefined); // never answers
  await as((s) => s.setSwitches(host, slug, { cohostCanCancel: true }));
  assert.equal((await as((s) => s.cancelEvent(co, slug))).status, 'cancelled');
  await rejects(as((s) => s.register(nobody, slug, {})), 409);
});

test('guest list is names only and only when the host turned it on', opts, async () => {
  const host = await user(), a = await user(), b = await user();
  const on = await as((s) => s.create(host, base({ showGuests: true }))), off = await as((s) => s.create(host, base({ title: 'Quiet one' })));
  await as((s) => s.register(a, on.slug, {})); await as((s) => s.register(a, off.slug, {}));
  const v = await as((s) => s.view(b, on.slug)); assert.equal(v.guests.length, 1); assert.equal(typeof v.guests[0], 'string');
  assert.equal((await as((s) => s.view(b, off.slug))).guests, undefined);
});

test('an attendee sees only their own check-in status and its actual timestamp', opts, async () => {
  const host = await user(), guest = await user(), other = await user();
  const { slug } = await as((s) => s.create(host, base()));
  await as((s) => s.register(guest, slug, {}));
  await rejects(as((s) => s.myTicketStatus(other, slug)), 404);
  const ready = await as((s) => s.myTicketStatus(guest, slug));
  assert.deepEqual(ready, { registrationId: ready.registrationId, status: 'going', eventStatus: 'live', checkedInAt: null });
  const t = (await as((s) => s.view(guest, slug))).ticket;
  assert.equal((await as((s) => s.scan(host, slug, { token: t.token, peek: true }))).result, 'valid');
  assert.deepEqual(await as((s) => s.myTicketStatus(guest, slug)), ready);
  const accepted = await as((s) => s.scan(host, slug, { token: t.token }));
  assert.equal(accepted.result, 'valid');
  assert.deepEqual(await as((s) => s.myTicketStatus(guest, slug)),
    { ...ready, status: 'checked_in', checkedInAt: accepted.at });
  assert.equal((await as((s) => s.view(guest, slug))).viewer.checkedInAt, accepted.at);
  assert.equal((await as((s) => s.scan(host, slug, { token: t.token }))).result, 'used');
  await as((s) => s.checkin(host, slug, ready.registrationId, true));
  assert.deepEqual(await as((s) => s.myTicketStatus(guest, slug)), ready);
});

test('opt-in addresses are discoverable, private addresses and online links are not', opts, async () => {
  const host = await user(), guest = await user();
  const address = '200 Test Road';
  const { slug } = await as((s) => s.create(host, base({ title: 'Meet in town', venue: address, venuePublic: true, requireApproval: true })));
  await as((s) => s.register(guest, slug, {}));
  assert.equal((await as((s) => s.discover(guest))).events.find((e) => e.slug === slug).venue, address);
  assert.equal((await as((s) => s.view(guest, slug))).event.venue, address);
  await as((s) => s.update(host, slug, { visibility: 'unlisted' }));
  assert.equal((await as((s) => s.view(guest, slug))).event.venue, undefined);
  await as((s) => s.update(host, slug, { visibility: 'public' }));
  assert.equal((await as((s) => s.view(guest, slug))).event.venue, undefined);
  await as((s) => s.update(host, slug, { format: 'online', meetingUrl: 'https://example.com/meeting', venuePublic: true }));
  const online = (await as((s) => s.view(guest, slug))).event;
  assert.equal(online.venue, undefined);
  assert.equal(online.meetingUrl, undefined);
  await assert.rejects(as((s) => s.create(host, base({ venue: '', venuePublic: true }))), (e) => Boolean(e.problems?.venue));
});

test('covers are separate from listing data, can be replaced or removed, and respect access', opts, async () => {
  const host = await user(), guest = await user();
  const cover = { image: Buffer.from('image'), thumbnail: Buffer.from('thumbnail') };
  const { slug } = await as((s) => s.create(host, base({ title: 'Covers' }), cover));
  const event = (await as((s) => s.discover(guest))).events.find((e) => e.slug === slug);
  assert.ok(event.coverImageVersion && !event.coverImage);
  assert.equal((await as((s) => s.coverImage(guest, slug, 'thumb'))).data, cover.thumbnail.toString('base64'));
  await rejects(as((s) => s.update(guest, slug, {}, null)), 404);
  await as((s) => s.update(host, slug, { title: 'Updated title' }));
  assert.equal((await as((s) => s.view(guest, slug))).event.coverImageVersion, event.coverImageVersion);
  await as((s) => s.update(host, slug, {}, { ...cover, image: Buffer.from('replacement') }));
  assert.notEqual((await as((s) => s.view(guest, slug))).event.coverImageVersion, event.coverImageVersion);
  await as((s) => s.update(host, slug, {}, null));
  await rejects(as((s) => s.coverImage(guest, slug, 'full')), 404);
  const club = (await pool.query("INSERT INTO clubs(owner_id,name,description) VALUES($1,'Cover privacy test','test') RETURNING id", [host])).rows[0].id;
  try {
    const privateEvent = await as((s) => s.create(host, base({ visibility: 'club', hostClubId: club }), cover));
    await rejects(as((s) => s.coverImage(guest, privateEvent.slug, 'full')), 404);
    assert.equal((await as((s) => s.coverImage(host, privateEvent.slug, 'full'))).data, cover.image.toString('base64'));
  } finally { await pool.query('DELETE FROM clubs WHERE id=$1', [club]); }
});

test('a bad registration question never partially saves an event edit', opts, async () => {
  const host = await user();
  const { slug } = await as((s) => s.create(host, base({ title: 'QA' })));
  await assert.rejects(as((s) => s.update(host, slug, { title: 'Would leak', form: [{ type: 'choice', label: 'One?', options: ['one'] }] })), (e) => Boolean(e.problems?.['q0-options']));
  assert.equal((await as((s) => s.view(host, slug))).event.title, 'QA');
});

test('a precise venue pin is opt-in and independent of Discover’s city globe', opts, async () => {
  const host = await user(), guest = await user();
  const pin = { lat: 19.08123, lon: 72.883456 };
  const { slug } = await as((s) => s.create(host, base({ title: 'Pin privacy', venue: '', venuePin: pin, requireApproval: true })));
  const get = (uid) => as((s) => s.view(uid, slug)).then((r) => r.event);
  const listed = () => as((s) => s.discover(guest)).then((r) => r.events.find((e) => e.slug === slug));
  assert.deepEqual((await get(host)).venuePin, pin);
  assert.equal((await get(guest)).venuePin, undefined);
  assert.equal((await listed()).venuePin, undefined);
  await as((s) => s.update(host, slug, { venuePublic: true }));
  assert.deepEqual((await get(guest)).venuePin, pin);
  assert.deepEqual((await listed()).venuePin, pin);
  assert.deepEqual((await listed()).pin, { lat: 19.076, lon: 72.8777 });
  await as((s) => s.update(host, slug, { venuePublic: false }));
  assert.equal((await listed()).venuePin, undefined);
  await as((s) => s.update(host, slug, { visibility: 'unlisted', venuePublic: true }));
  assert.equal((await get(guest)).venuePin, undefined);
  await assert.rejects(as((s) => s.update(host, slug, { venuePin: { lat: 90, lon: 0 } })), (e) => Boolean(e.problems?.venuePin));
  await as((s) => s.update(host, slug, { format: 'online', meetingUrl: 'https://example.com/room' }));
  assert.equal((await get(host)).venuePin, undefined);
  assert.equal((await get(guest)).meetingUrl, undefined);
});

test('online meeting links and calendar exports require confirmed registration', opts, async () => {
  const host = await user(), guest = await user();
  const meeting = 'https://example.com/online-room';
  const { slug } = await as((s) => s.create(host, base({ title: 'Online RSVP', format: 'online', meetingUrl: meeting, requireApproval: true })));
  await as((s) => s.register(guest, slug, {}));
  assert.equal((await as((s) => s.view(guest, slug))).event.meetingUrl, undefined);
  await rejects(as((s) => s.ics(guest, slug)), 403);
  const pending = (await as((s) => s.manage(host, slug))).guests[0];
  await as((s) => s.decide(host, slug, pending.id, true));
  assert.equal((await as((s) => s.view(guest, slug))).event.meetingUrl, meeting);
  assert.ok((await as((s) => s.ics(guest, slug))).text.includes(meeting));
});

test('host-only delete removes the event and its dependencies across HTTP surfaces', opts, async (t) => {
  const { createServer } = await import('node:http');
  const { createEventsApi } = await import('../src/events-api.js');
  const { notify } = await import('../src/notifications.js');
  const [host, cohost, staff, guest, outsider] = await Promise.all(Array.from({ length: 5 }, user));
  const { slug } = await as((s) => s.create(host, base({ form: [{ type: 'short', label: 'Why come?' }] }),
    { image: Buffer.from('image'), thumbnail: Buffer.from('thumb') }));
  const { id: eventId } = await as((s) => s.load(slug));
  const unrelated = await as((s) => s.create(host, base({ title: 'Unrelated event' })));
  await as((s) => s.setRole(host, slug, { userId: cohost, role: 'co_host' }));
  await as((s) => s.setRole(host, slug, { userId: staff, role: 'checkin' }));
  await as((s) => s.setSwitches(host, slug, { cohostCanCancel: true }));
  await as((s) => s.register(guest, slug, {}));
  await as((s) => s.message(host, slug, { audience: 'going', body: 'Doors open at 6.' }));
  const { ticket } = await as((s) => s.view(guest, slug));
  assert.ok(ticket.token);
  await pool.query("UPDATE events SET host_google_event_id='host-cal' WHERE id=$1", [eventId]);
  await pool.query("UPDATE event_registrations SET google_event_id='guest-cal' WHERE event_id=$1 AND user_id=$2", [eventId, guest]);
  const target = '/e/' + slug;
  assert.ok(await notify(pool, guest, 'event_updates', { title: 'Before deletion', target, eventId, inAppOnly: true }));
  const unrelatedNotice = await notify(pool, guest, 'event_updates', { title: 'Different event', target: '/e/' + unrelated.slug, inAppOnly: true });
  assert.ok(unrelatedNotice);
  const calendar = [];
  const app = createEventsApi(pool, async (req) => ({ uid: req.headers['x-test-user'] }), {
    calendar: { remove: async (...args) => { calendar.push(args); } },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const call = (uid, query, body) => fetch(`http://127.0.0.1:${server.address().port}/api/events${query}`, {
    headers: { 'x-test-user': uid, 'content-type': 'application/json' },
    ...(body && { method: 'POST', body: JSON.stringify({ slug, ...body }) }),
  });
  const event = '?slug=' + slug;
  const deletion = { action: 'deleteEvent', confirm: true };
  for (const [uid, status] of [[cohost, 403], [staff, 403], [guest, 404], [outsider, 404]]) {
    assert.equal((await call(uid, '', deletion)).status, status);
  }
  assert.equal((await call(host, '', { action: 'deleteEvent' })).status, 400);
  const cohostView = await (await call(cohost, event + '&manage=1')).json();
  assert.equal(cohostView.permissions.cancel, true);
  assert.equal(cohostView.permissions.delete, false);
  assert.equal((await (await call(host, event + '&manage=1')).json()).permissions.delete, true);
  assert.equal((await call(host, event + '&coverImage=thumb')).status, 200);
  assert.equal((await (await call(host, event + '&ticket=' + ticket.token)).json()).result, 'valid');
  const done = await call(host, '', deletion);
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { status: 'deleted' });
  assert.deepEqual(calendar.sort(), [[guest, 'guest-cal'], [host, 'host-cal']].sort());
  for (const query of [event, event + '&manage=1', event + '&coverImage=thumb', event + '&ics=1', event + '&ticket=' + ticket.token]) {
    assert.equal((await call(host, query)).status, 404, query);
  }
  assert.equal((await call(guest, event + '&myTicketStatus=1')).status, 404);
  assert.equal((await call(host, '', { action: 'scan', token: ticket.token })).status, 404);
  assert.equal((await call(host, '', deletion)).status, 404);
  for (const [uid, scope] of [[guest, 'discover'], [guest, 'mine'], [host, 'mine'], [cohost, 'mine'], [staff, 'mine']]) {
    const list = (await (await call(uid, '?scope=' + scope)).json()).events;
    assert.ok(!list.some((item) => item.slug === slug), `${uid} ${scope}`);
  }
  assert.equal((await call(host, '?slug=' + unrelated.slug)).status, 200);
  for (const table of ['event_form_fields', 'event_cover_images', 'event_roles', 'event_registrations', 'event_tickets', 'event_messages']) {
    assert.equal((await pool.query(`SELECT 1 FROM ${table} WHERE event_id=$1`, [eventId])).rowCount, 0, table);
  }
  assert.equal((await pool.query('SELECT 1 FROM notifications WHERE target_url=$1', [target])).rowCount, 0);
  assert.equal((await pool.query('SELECT 1 FROM notifications WHERE id=$1', [unrelatedNotice.id])).rowCount, 1);
  assert.equal(await notify(pool, guest, 'event_reminders', { title: 'Late reminder', target, eventId, inAppOnly: true }), null);
});

test('a cancelled event can still be deleted by its host', opts, async () => {
  const host = await user();
  const { slug } = await as((s) => s.create(host, base()));
  assert.equal((await as((s) => s.cancelEvent(host, slug))).status, 'cancelled');
  assert.equal((await as((s) => s.load(slug))).status, 'cancelled');
  assert.equal((await as((s) => s.deleteEvent(host, slug))).status, 'deleted');
  await rejects(as((s) => s.load(slug)), 404);
});

test('hosts can page and filter guests; restricted staff search all confirmed attendees without seeing answers', opts, async () => {
  const [host, staff] = await Promise.all([user(), user()]);
  const { slug } = await as((s) => s.create(host, base()));
  const { id } = await as((s) => s.load(slug));
  const prefix = 'evt-paged-' + randomUUID();
  await as((s) => s.setRole(host, slug, { userId: staff, role: 'checkin' }));
  try {
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) SELECT $1 || n FROM generate_series(1,505) n', [prefix]);
    await pool.query(`INSERT INTO event_registrations(event_id, user_id, status, created_at, answers)
      SELECT $1, $2 || n, CASE WHEN n=505 THEN 'pending' ELSE 'going' END, now() + n * interval '1 millisecond',
      '[{"label":"Private prompt","value":"A private answer"}]'::jsonb FROM generate_series(1,505) n`, [id, prefix]);
    await pool.query(`INSERT INTO user_profile(user_id, display_name) VALUES ($1, 'Late % arrival'), ($2, 'Pending name')`, [prefix + 504, prefix + 505]);
    const firstPage = await as((s) => s.manage(host, slug));
    assert.equal(firstPage.guestTotal, 505);
    assert.equal(firstPage.guests.length, 25);
    const lastPage = await as((s) => s.manage(host, slug, { page: 30 }));
    assert.equal(lastPage.guestPage, 21);
    assert.equal(lastPage.guests.at(-1).name, 'Pending name');
    assert.equal((await as((s) => s.manage(host, slug, { filter: 'pending' }))).guestTotal, 1);
    assert.deepEqual((await as((s) => s.manage(staff, slug, { query: 'Pending name' }))).guests, []);
    assert.deepEqual((await as((s) => s.manage(staff, slug, { query: 'l' }))).guests, []);
    const staffResult = await as((s) => s.manage(staff, slug, { query: '% ARRIVAL' }));
    assert.equal(staffResult.guestTotal, undefined);
    assert.equal(staffResult.guests[0].name, 'Late % arrival');
    assert.equal(staffResult.guests[0].answers, undefined);
    await as((s) => s.checkin(staff, slug, staffResult.guests[0].id));
    assert.equal((await as((s) => s.manage(staff, slug, { query: 'arrival' }))).guests[0].status, 'checked_in');
  } finally { await pool.query('DELETE FROM ledgerline_accounts WHERE starts_with(firebase_uid,$1)', [prefix]); }
});

test('parallel permission changes persist independently and team roles can be edited or removed', opts, async () => {
  const [host, staff, co] = await Promise.all([user(), user(), user()]);
  const { slug } = await as((s) => s.create(host, base()));
  await Promise.all(['cohostCanInvite', 'cohostCanCancel', 'staffSeeList'].map((key) => as((s) => s.setSwitches(host, slug, { [key]: true }))));
  assert.deepEqual((await as((s) => s.manage(host, slug))).switches, { cohostCanInvite: true, cohostCanCancel: true, staffSeeList: true });
  await as((s) => s.setRole(host, slug, { userId: staff, role: 'checkin' }));
  await as((s) => s.setRole(host, slug, { userId: co, role: 'co_host' }));
  await rejects(as((s) => s.setRole(co, slug, { userId: staff, role: 'co_host' })), 403);
  await as((s) => s.setRole(host, slug, { userId: staff, role: 'co_host' }));
  assert.equal((await as((s) => s.manage(staff, slug))).permissions.message, true);
  await as((s) => s.removeRole(host, slug, staff));
  await rejects(as((s) => s.manage(staff, slug)), 404);
});

test('host messages target real recipients; message history is private to host and co-host', opts, async () => {
  const [host, staff, co, guest] = await Promise.all([user(), user(), user(), user()]);
  const { slug } = await as((s) => s.create(host, base()));
  await as((s) => s.setRole(host, slug, { userId: staff, role: 'checkin' }));
  await as((s) => s.setRole(host, slug, { userId: co, role: 'co_host' }));
  await as((s) => s.register(guest, slug, {}));
  await rejects(as((s) => s.message(host, slug, { audience: 'pending', body: 'Meeting time changed.' })), 409);
  await rejects(as((s) => s.message(host, slug, { body: 'a'.repeat(301) })), 422);
  assert.deepEqual((await as((s) => s.manage(host, slug))).messages, []);
  let effects = [];
  const result = await as(async (s) => {
    effects = s.effects;
    return await s.message(co, slug, { body: 'Doors open early today.' });
  });
  const { notify } = await import('../src/notifications.js');
  await Promise.all(effects.map((effect) => effect({ notify: (uid, kind, detail) => notify(pool, uid, kind, { ...detail, inAppOnly: true }) })));
  assert.equal(result.sent, 1);
  const inbox = (await pool.query(`SELECT user_id,body FROM notifications WHERE target_url=$1 AND kind='event_messages'`, ['/e/' + slug])).rows;
  assert.deepEqual(inbox, [{ user_id: guest, body: 'Doors open early today.' }]);
  const [latest] = (await as((s) => s.manage(host, slug))).messages;
  assert.equal(latest.body, 'Doors open early today.');
  assert.equal(latest.audience, 'going');
  assert.equal(latest.recipients, 1);
  assert.equal((await as((s) => s.manage(co, slug))).messages[0].id, latest.id);
  assert.equal((await as((s) => s.manage(staff, slug))).messages, undefined);
  await rejects(as((s) => s.manage(guest, slug)), 404);
});

test('My Events exposes direct check-in only for active in-person event team', opts, async () => {
  const [host, cohost, staff, guest] = await Promise.all([user(), user(), user(), user()]);
  const { slug } = await as((s) => s.create(host, base()));
  const online = await as((s) => s.create(host, base({ format: 'online' })));
  await as((s) => s.setRole(host, slug, { userId: cohost, role: 'co_host' }));
  await as((s) => s.setRole(host, slug, { userId: staff, role: 'checkin' }));
  await as((s) => s.register(guest, slug, {}));
  for (const uid of [host, cohost, staff]) {
    const event = (await as((s) => s.mine(uid))).events.find((e) => e.slug === slug);
    assert.equal(event.canOpenCheckIn, true);
    assert.equal((await as((s) => s.manage(uid, slug))).permissions.scan, true);
  }
  assert.equal((await as((s) => s.mine(guest))).events.find((e) => e.slug === slug).canOpenCheckIn, false);
  assert.equal((await as((s) => s.mine(host))).events.find((e) => e.slug === online.slug).canOpenCheckIn, false);
  await rejects(as((s) => s.manage(guest, slug)), 404);
  await pool.query(`UPDATE events SET starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour' WHERE slug=$1`, [slug]);
  assert.equal((await as((s) => s.mine(host))).events.find((e) => e.slug === slug).canOpenCheckIn, false);
  await as((s) => s.cancelEvent(host, slug));
  assert.equal((await as((s) => s.mine(host))).events.find((e) => e.slug === slug).canOpenCheckIn, false);
});

test('Get Ready reports real Google Calendar sync and guards private state', opts, async (t) => {
  const { createServer } = await import('node:http');
  const { createEventsApi } = await import('../src/events-api.js');
  const { createEventCalendar } = await import('../src/event-google.js');
  const [host, attendee, pending] = await Promise.all([user(), user(), user()]);
  const { slug } = await as((s) => s.create(host, base({ requireApproval: true })));
  await as((s) => s.register(attendee, slug, {}));
  await as((s) => s.register(pending, slug, {}));
  const reg = (await as((s) => s.view(attendee, slug))).viewer.registrationId;
  await as((s) => s.decide(host, slug, reg, true));
  assert.equal((await as((s) => s.view(pending, slug))).calendar, undefined);
  assert.deepEqual((await as((s) => s.view(attendee, slug))).calendar, { connected: false, synced: false });
  let googleAvailable = false, googleRequest = null;
  const fakeGoogle = async (url, init) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return Response.json(init.body.get('grant_type') === 'authorization_code' ?
        { refresh_token: 'testtoken', scope: 'https://www.googleapis.com/auth/calendar.events' } : { access_token: 'testaccess' });
    }
    googleRequest = { url, init };
    return googleAvailable ? Response.json({ id: 'google-entry' }) : Response.json({}, { status: 502 });
  };
  const calendar = createEventCalendar(pool, { fetchImpl: fakeGoogle, env: { GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test' } });
  const server = createServer(createEventsApi(pool, async (req) => ({ uid: req.headers['x-test-user'] }), { calendar }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const call = (uid, action, body) => fetch(`http://127.0.0.1:${server.address().port}/api/events`, {
    method: 'POST', headers: { 'x-test-user': uid, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, slug, ...body }),
  });
  assert.equal((await call(pending, 'syncCalendar')).status, 409);
  assert.equal((await call(attendee, 'googleConnect', { code: 'test-authorization-code' })).status, 200);
  assert.equal((await call(attendee, 'syncCalendar')).status, 502);
  assert.deepEqual((await as((s) => s.view(attendee, slug))).calendar, { connected: true, synced: false });
  googleAvailable = true;
  assert.deepEqual(await (await call(attendee, 'syncCalendar')).json(), { synced: true });
  assert.equal(JSON.parse(googleRequest.init.body).summary, 'Sunday journal review');
  assert.deepEqual((await as((s) => s.view(attendee, slug))).calendar, { connected: true, synced: true });
  assert.deepEqual(await (await call(attendee, 'syncCalendar')).json(), { synced: true });
  assert.equal(googleRequest.init.method, 'PUT');
  await as((s) => s.cancelEvent(host, slug));
  assert.equal((await call(attendee, 'syncCalendar')).status, 409);
});

test('Google Meet host-only flow confirms current details, reuses pending creation and keeps the resulting link private', opts, async (t) => {
  const { createServer } = await import('node:http');
  const { createEventsApi } = await import('../src/events-api.js');
  const { createEventCalendar } = await import('../src/event-google.js');
  const { hostCalendarEventId } = await import('../src/event-meet.js');
  const [host, cohost, guest, pending, outsider] = await Promise.all(Array.from({ length: 5 }, user));
  const { slug } = await as((s) => s.create(host, base({ format: 'online', about: 'Read this first.', requireApproval: true })));
  await as((s) => s.setRole(host, slug, { userId: cohost, role: 'co_host' }));
  await as((s) => s.register(guest, slug, {}));
  await as((s) => s.register(pending, slug, {}));
  const reg = (await as((s) => s.view(guest, slug))).viewer.registrationId;
  await as((s) => s.decide(host, slug, reg, true));
  const original = (await as((s) => s.load(slug)));
  const expected = { title: original.title, about: original.about, tz: original.tz, startsAt: original.starts_at.toISOString(), endsAt: original.ends_at.toISOString() };
  const capture = [];
  const records = new Map();
  const fetchImpl = async (u, options) => {
    const url = new URL(u), meth = options.method;
    if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'not-real' });
    const body = options.body && JSON.parse(options.body);
    capture.push({ meth, url, body });
    const id = url.pathname.split('/').at(-1);
    if (meth === 'GET') return records.has(id) ? Response.json(records.get(id)) : Response.json({}, { status: 404 });
    if (meth === 'POST') {
      if (records.has(body.id)) return Response.json({}, { status: 409 });
      const entry = { ...body, conferenceData: { createRequest: { ...body.conferenceData.createRequest, status: { statusCode: 'pending' } } } };
      records.set(body.id, entry);
      return Response.json(entry);
    }
    throw Error('Unexpected fake Google method ' + meth);
  };
  const calendar = createEventCalendar(pool, { env: { GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test' }, fetchImpl });
  const server = createServer(createEventsApi(pool, async (req) => ({ uid: req.headers['x-test-user'] }), { calendar }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const call = (uid, query, body) => fetch(`http://127.0.0.1:${server.address().port}/api/events${query}`, {
    headers: { 'x-test-user': uid, 'content-type': 'application/json' },
    ...(body && { method: 'POST', body: JSON.stringify({ slug, ...body }) }),
  });
  const event = '?slug=' + slug;
  const make = { action: 'createGoogleMeet', confirm: true, expected };
  assert.deepEqual((await (await call(host, event + '&manage=1')).json()).googleMeet, { available: true, connected: false });
  assert.equal((await (await call(cohost, event + '&manage=1')).json()).googleMeet, undefined);
  assert.equal((await (await call(pending, event)).json()).googleMeet, undefined);
  assert.equal((await call(cohost, '', make)).status, 403);
  assert.equal((await call(guest, '', make)).status, 404);
  assert.equal((await call(host, '', { ...make, confirm: false })).status, 400);
  assert.equal((await call(host, '', { ...make, expected: { ...expected, about: 'Changed' } })).status, 409);
  assert.equal((await call(host, '', make)).status, 409);
  assert.equal(capture.length, 0);
  await pool.query('INSERT INTO event_google_tokens(user_id,refresh_token_enc) VALUES($1,$2)', [host, 'not-real']);
  assert.deepEqual((await (await call(host, event)).json()).googleMeet, { available: true, connected: true });
  const both = await Promise.all([call(host, '', make), call(host, '', make)]);
  for (const r of both) assert.deepEqual(await r.json(), { status: 'pending' });
  const id = hostCalendarEventId(original.id);
  assert.equal(records.size, 1);
  assert.ok(records.has(id));
  const writes = capture.filter((entry) => entry.meth === 'POST');
  assert.ok(writes.length >= 1);
  for (const write of writes) {
    assert.equal(write.url.searchParams.get('conferenceDataVersion'), '1');
    assert.equal(write.url.searchParams.get('sendUpdates'), 'none');
    assert.equal(write.body.attendees, undefined);
    assert.equal(write.body.id, id);
    assert.equal(write.body.summary, expected.title);
    assert.match(write.body.description, /^Read this first\./);
    assert.equal(write.body.start.dateTime, expected.startsAt);
    assert.equal(write.body.end.timeZone, expected.tz);
    assert.equal(write.body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
    assert.equal(write.body.conferenceData.createRequest.requestId, writes[0].body.conferenceData.createRequest.requestId);
  }
  const meetingUrl = 'https://meet.google.com/abc-defg-hij';
  const entry = records.get(id);
  entry.conferenceData = { conferenceSolution: { key: { type: 'hangoutsMeet' } }, entryPoints: [{ entryPointType: 'video', uri: meetingUrl }] };
  assert.deepEqual(await (await call(host, '', make)).json(), { status: 'ready', meetingUrl });
  assert.equal((await (await call(guest, event)).json()).event.meetingUrl, meetingUrl);
  assert.equal((await (await call(pending, event)).json()).event.meetingUrl, undefined);
  assert.equal((await (await call(outsider, event)).json()).event.meetingUrl, undefined);
  assert.equal((await (await call(host, event)).json()).googleMeet.available, false);
  assert.equal((await call(host, '', make)).status, 409);
});

test('manual meeting link is host-controlled, privacy-gated, validated and safe against in-flight Meet results', opts, async () => {
  const [host, cohost, guest, pending] = await Promise.all(Array.from({ length: 4 }, user));
  const { meetDetails } = await import('../src/event-meet.js');
  const { slug } = await as((s) => s.create(host, base({ format: 'online', requireApproval: true })));
  await as((s) => s.setRole(host, slug, { userId: cohost, role: 'co_host' }));
  await as((s) => s.register(guest, slug, {}));
  await as((s) => s.register(pending, slug, {}));
  const reg = (await as((s) => s.view(guest, slug))).viewer.registrationId;
  await as((s) => s.decide(host, slug, reg, true));
  await pool.query('INSERT INTO event_google_tokens(user_id,refresh_token_enc) VALUES($1,$2)', [host, 'not-real']);
  const original = await as((s) => s.load(slug));
  const snapshot = await as((s) => s.prepareGoogleMeet(host, slug, meetDetails(original)));
  const result = { status: 'ready', meetingUrl: 'https://meet.google.com/abc-defg-hij' };
  const meetingUrl = 'https://example.test/private-session';
  const body = { meetingUrl, expectedLink: '' };
  await rejects(as((s) => s.setMeetingLink(cohost, slug, body)), 403);
  await rejects(as((s) => s.setMeetingLink(guest, slug, body)), 404);
  for (const value of ['http://example.test', 'https://user:password@example.test', 'javascript:whatever', 'https://host.test/path space']) {
    await rejects(as((s) => s.setMeetingLink(host, slug, { ...body, meetingUrl: value })), 422);
  }
  assert.deepEqual(await as((s) => s.setMeetingLink(host, slug, body)), { meetingUrl });
  await rejects(as((s) => s.update(cohost, slug, { meetingUrl: '' })), 403);
  await as((s) => s.update(cohost, slug, { about: 'Co-host can still edit details.' }));
  assert.equal((await as((s) => s.load(slug))).meeting_url_private, meetingUrl);
  await rejects(as((s) => s.finishGoogleMeet(host, snapshot, result)), 409);
  const updated = await as((s) => s.load(slug));
  assert.equal(updated.title, original.title);
  assert.equal(+updated.starts_at, +original.starts_at);
  assert.equal(updated.format, original.format);
  assert.equal((await as((s) => s.view(guest, slug))).event.meetingUrl, meetingUrl);
  assert.equal((await as((s) => s.view(pending, slug))).event.meetingUrl, undefined);
  await rejects(as((s) => s.setMeetingLink(host, slug, { meetingUrl: '', expectedLink: '' })), 409);
  assert.deepEqual(await as((s) => s.setMeetingLink(host, slug, { meetingUrl: '', expectedLink: meetingUrl })), { meetingUrl: '' });
  await as((s) => s.update(host, slug, { about: 'Changed details' }));
  await rejects(as((s) => s.finishGoogleMeet(host, snapshot, result)), 409);
  assert.equal((await as((s) => s.view(guest, slug))).event.meetingUrl, '');
  const physical = (await as((s) => s.create(host, base()))).slug;
  await rejects(as((s) => s.setMeetingLink(host, physical, body)), 409);
  await as((s) => s.cancelEvent(host, slug));
  await rejects(as((s) => s.setMeetingLink(host, slug, body)), 409);
});

test('insights: views count signed-in viewers once, the team is not counted, rates and answer tallies are right, staff never see them', opts, async () => {
  const host = await user(), staff = await user(), a = await user(), b = await user();
  const { slug } = await as((s) => s.create(host, base({ title: 'Insights night', form: [{ type: 'choice', label: 'Experience', options: ['New', 'Seasoned'], required: true }], capacity: 4 })));
  await as((s) => s.setRole(host, slug, { userId: staff, role: 'checkin' }));
  const fieldId = (await as((s) => s.view(a, slug))).form[0].id;
  await as((s) => s.view(a, slug)); await as((s) => s.view(b, slug)); await as((s) => s.view(host, slug));
  await as((s) => s.register(a, slug, { [fieldId]: 'New' })); await as((s) => s.register(b, slug, { [fieldId]: 'Seasoned' }));
  const guest = (await as((s) => s.manage(host, slug))).guests.find((g) => g.status === 'going');
  await as((s) => s.checkin(host, slug, guest.id));
  const m = await as((s) => s.manage(host, slug));
  assert.equal(m.insights.views, 2); assert.equal(m.insights.signups, 2);
  assert.equal(m.insights.funnel.going + m.insights.funnel.checked_in, 2);
  assert.equal(m.insights.rates.conversion, 1); assert.equal(m.insights.rates.checkIn, 0.5); assert.equal(m.insights.rates.fill, 0.5);
  assert.equal(m.insights.days.length, 30); assert.equal(m.insights.days.at(-1).total, 2);
  assert.deepEqual(m.insights.choices[0].options.map((o) => o.n), [1, 1]);
  assert.equal((await as((s) => s.manage(staff, slug))).insights, undefined);
  const csv = await as((s) => s.exportGuests(host, slug));
  assert.match(csv.text, /^"Name","Status","Registered","Experience"/);
  assert.equal(csv.text.split('\r\n').length, 3);
  await rejects(as((s) => s.exportGuests(staff, slug)), 403);
});

test('weekly series, saved events, follows and post-event feedback', opts, async () => {
  const host = await user(), guest = await user(), other = await user();
  await rejects(as((s) => s.create(host, base({ repeat: { every: 'day', count: 3 } }))), 400);
  await rejects(as((s) => s.create(host, base({ repeat: { every: 'week', count: 13 } }))), 400);
  const made3 = await as((s) => s.create(host, base({ title: 'Weekly review', tz: 'Asia/Kolkata', repeat: { every: 'week', count: 3 } })));
  assert.equal(made3.count, 3); assert.equal(new Set(made3.slugs).size, 3);
  const times = (await pool.query('SELECT starts_at FROM events WHERE slug = ANY($1) ORDER BY starts_at', [made3.slugs])).rows.map((r) => +r.starts_at);
  assert.equal(times[1] - times[0], 7 * 864e5); assert.equal(times[2] - times[1], 7 * 864e5);

  const { slug } = await as((s) => s.create(host, base({ title: 'Feedback night' })));
  // saving
  assert.deepEqual(await as((s) => s.setSaved(guest, slug, true)), { saved: true });
  assert.equal((await as((s) => s.view(guest, slug))).saved, true);
  assert.ok((await as((s) => s.mine(guest))).saved.some((e) => e.slug === slug));
  assert.ok((await as((s) => s.discover(guest))).events.find((e) => e.slug === slug).saved);
  await as((s) => s.setSaved(guest, slug, false));
  assert.equal((await as((s) => s.view(guest, slug))).saved, false);
  // following
  await rejects(as((s) => s.setFollow(host, slug, 'host', true)), 400);
  await rejects(as((s) => s.setFollow(guest, slug, 'club', true)), 400);
  await as((s) => s.setFollow(guest, slug, 'host', true));
  assert.equal((await as((s) => s.view(guest, slug))).follow.host, true);
  assert.equal((await as((s) => s.discover(guest))).events.find((e) => e.slug === slug).following, true);
  assert.equal((await as((s) => s.view(other, slug))).follow.host, false);
  await as((s) => s.setFollow(guest, slug, 'host', false));
  // feedback: checked-in guests only, after the event ends
  const reg = await as((s) => s.register(guest, slug, {}));
  assert.equal(reg.status, 'going');
  await rejects(as((s) => s.feedback(guest, slug, { rating: 5 })), 403); // not checked in
  const rid = (await as((s) => s.view(guest, slug))).viewer.registrationId;
  await as((s) => s.checkin(host, slug, rid));
  await rejects(as((s) => s.feedback(guest, slug, { rating: 5 })), 409); // not over yet
  await pool.query(`UPDATE events SET starts_at=now()-interval '3 hours', ends_at=now()-interval '1 hour' WHERE slug=$1`, [slug]);
  await rejects(as((s) => s.feedback(guest, slug, { rating: 9 })), 400);
  await rejects(as((s) => s.feedback(guest, slug, { rating: 4, comment: 'You made a profit, buy the dip' })), 422);
  await as((s) => s.feedback(guest, slug, { rating: 4, comment: 'Good room, started late.' }));
  await as((s) => s.feedback(guest, slug, { rating: 5, comment: 'Good room, started late.' })); // changing your mind is allowed
  assert.equal((await as((s) => s.view(guest, slug))).feedback.mine.rating, 5);
  const m = await as((s) => s.manage(host, slug));
  assert.equal(m.feedback.count, 1); assert.equal(m.feedback.average, 5); assert.equal(m.feedback.comments[0].text, 'Good room, started late.');
  assert.equal(m.feedback.comments[0].name, undefined);
});

test('agenda and links for guests, recap after the event, series link, waitlist position, host stats', opts, async () => {
  const host = await user(), g1 = await user(), g2 = await user(), outsider = await user();
  const { slugs } = await as((s) => s.create(host, base({ title: 'Series night', capacity: 1, agenda: '18:00 doors\n18:30 review round', resources: [{ label: 'Worksheet', url: 'https://example.com/w' }], repeat: { every: 'week', count: 2 } })));
  const [first, second] = slugs;
  await rejects(as((s) => s.update(host, first, { resources: [{ label: 'x', url: 'http://insecure.example' }] })), 400);
  await rejects(as((s) => s.update(host, first, { agenda: 'Buy the dip, profit target 5%' })), 400);
  // only people who are going (and the team) see the agenda
  assert.equal((await as((s) => s.view(outsider, first))).details, undefined);
  await as((s) => s.register(g1, first, {}));
  const going = await as((s) => s.view(g1, first));
  assert.equal(going.details.resources[0].label, 'Worksheet'); assert.match(going.details.agenda, /doors/);
  assert.equal(going.series.position, 1); assert.equal(going.series.total, 2); assert.equal(going.series.next.slug, second);
  assert.equal((await as((s) => s.view(host, first))).details.agenda.length > 0, true);
  // waitlist position
  assert.equal((await as((s) => s.register(g2, first, {}))).status, 'waitlisted');
  assert.equal((await as((s) => s.view(g2, first))).viewer.position, 1);
  // recap: not before the end, never for outsiders to post, only going guests read it
  await rejects(as((s) => s.postRecap(host, first, 'We covered risk rules.')), 409);
  await rejects(as((s) => s.postRecap(g1, first, 'Hi')), 404);
  const rid = going.viewer.registrationId;
  await as((s) => s.checkin(host, first, rid));
  await pool.query(`UPDATE events SET starts_at=now()-interval '3 hours', ends_at=now()-interval '1 hour' WHERE slug=$1`, [first]);
  await rejects(as((s) => s.postRecap(host, first, 'You made a profit of 5%')), 422);
  await as((s) => s.postRecap(host, first, 'We covered risk rules. Next: position sizing.'));
  assert.match((await as((s) => s.view(g1, first))).recap.text, /risk rules/);
  assert.equal((await as((s) => s.view(outsider, first))).recap, undefined);
  const stats = (await as((s) => s.mine(host))).hostStats;
  assert.equal(stats.events, 2); assert.equal(stats.showRate, 1);
});

test('People lists only public-portfolio members who were checked in at the same event', opts, async () => {
  const { communityApi } = await import('../src/community.js');
  const host = await user(), a = await user(), b = await user(), c = await user();
  for (const [id, vis] of [[a, 'public'], [b, 'public'], [c, 'private']]) {
    await pool.query(`INSERT INTO user_profile (user_id, display_name, onboarded_at) VALUES ($1,$2,now())`, [id, 'Member ' + id.slice(-4)]);
    await pool.query(`INSERT INTO portfolios (user_id, visibility) VALUES ($1,$2)`, [id, vis]);
  }
  const { slug } = await as((s) => s.create(host, base({ title: 'Meet and review' })));
  for (const id of [a, b, c]) {
    await as((s) => s.register(id, slug, {}));
    const rid = (await as((s) => s.view(id, slug))).viewer.registrationId;
    await as((s) => s.checkin(host, slug, rid));
  }
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const seenByA = (await communityApi(q).people(a)).profiles;
  const bRow = seenByA.find((p) => p.name === 'Member ' + b.slice(-4));
  assert.equal(bRow.metAt, 'Meet and review');
  assert.equal(seenByA.some((p) => p.name === 'Member ' + c.slice(-4)), false); // private portfolio never appears
});

test('club page events: public ones for anyone, club-only for members, unlisted never', opts, async () => {
  const host = await user(), member = await user(), outsider = await user();
  const club = (await pool.query(`INSERT INTO clubs(owner_id,name,description) VALUES($1,'Cal club','x') RETURNING id`, [host])).rows[0].id;
  await pool.query('INSERT INTO club_members(user_id,club_id) VALUES($1,$2)', [member, club]);
  try {
    await as((s) => s.create(host, base({ title: 'Open night', hostClubId: club })));
    await as((s) => s.create(host, base({ title: 'Members night', visibility: 'club', hostClubId: club })));
    await as((s) => s.create(host, base({ title: 'Hidden night', visibility: 'unlisted', hostClubId: club })));
    const titles = async (uid) => (await as((s) => s.clubEvents(uid, club))).events.map((e) => e.title).sort();
    assert.deepEqual(await titles(member), ['Members night', 'Open night']);
    assert.deepEqual(await titles(outsider), ['Open night']);
    await rejects(as((s) => s.clubEvents(member, 'nope')), 400);
  } finally { await pool.query('DELETE FROM clubs WHERE id=$1', [club]); }
});

test('event reports enforce visibility, stay private, and allow audited reversible discovery moderation', opts, async () => {
  const { eventReportQueue, reviewEventReport } = await import('../src/event-moderation.js');
  const host = await user(), reporter = await user(), stranger = await user(), reviewer = await user();
  const q = async (sql, params) => (await pool.query(sql, params)).rows;
  const withReview = async (action, id) => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const result = await reviewEventReport(async (sql, params) => (await db.query(sql, params)).rows, reviewer, { action, id });
      await db.query('COMMIT');
      return result;
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
  };
  const { slug } = await as(s => s.create(host, base({ title: 'Report moderation test' })));
  const [event] = await q('SELECT id FROM events WHERE slug=$1', [slug]);
  const reportIds = [];
  try {
    await q("UPDATE events SET visibility='club' WHERE id=$1", [event.id]);
    await rejects(as(s => s.report(stranger, slug, { category:'spam' })), 404);
    await q("UPDATE events SET visibility='public' WHERE id=$1", [event.id]);
    assert.deepEqual(await as(s => s.report(reporter, slug, { category:'other', reason:'Misleading access request' })), { reported:true, alreadyOpen:false });
    assert.deepEqual(await as(s => s.report(reporter, slug, { category:'spam' })), { reported:true, alreadyOpen:true });
    const [report] = await q('SELECT id FROM event_reports WHERE event_id=$1', [event.id]);
    reportIds.push(report.id);
    const queue = await eventReportQueue(q, new URLSearchParams());
    const row = queue.reports.find(r => r.id === report.id);
    assert.equal(row.reason, 'Misleading access request');
    assert.equal(row.publicSlug, slug);
    assert.equal(Object.hasOwn(row, 'reporter_id'), false);
    assert.equal(Object.hasOwn(row, 'venue_private'), false);
    await withReview('exclude', report.id);
    assert.ok(!(await as(s => s.discover(reporter))).events.some(e => e.slug === slug));
    assert.equal((await as(s => s.view(reporter, slug))).event.slug, slug);
    await withReview('restore', report.id);
    assert.ok((await as(s => s.discover(reporter))).events.some(e => e.slug === slug));
    await withReview('dismiss', report.id);
    await rejects(withReview('resolve', report.id), 409);
    await as(s => s.deleteEvent(host, slug));
    const after = await eventReportQueue(q, new URLSearchParams({status:'dismissed'}));
    const saved = after.reports.find(r => r.id === report.id);
    assert.equal(saved.eventExists, false);
    assert.equal(saved.publicSlug, null);
    const audit = await q('SELECT action,detail FROM admin_audit_log WHERE target=$1 ORDER BY id', [report.id]);
    assert.deepEqual(audit.map(a => a.action), ['event_report_exclude','event_report_restore','event_report_dismiss']);
    assert.ok(!JSON.stringify(audit).includes('Misleading access request'));
  } finally {
    await q('DELETE FROM event_reports WHERE event_id=$1 OR id = ANY($2::uuid[])', [event.id, reportIds]);
  }
});

test('route target is the exact venue pin and only for people who may see it', opts, async () => {
  const host = await user(), guest = await user();
  const pin = { lat: 19.08123, lon: 72.883456 };
  const { slug } = await as((s) => s.create(host, base({ title: 'Route privacy', venue: '', venuePin: pin })));
  assert.deepEqual(await as((s) => s.routeTarget(host, slug)), pin);
  await rejects(as((s) => s.routeTarget(guest, slug)), 404); // a private venue gives a stranger no route
  await as((s) => s.update(host, slug, { venuePublic: true }));
  assert.deepEqual(await as((s) => s.routeTarget(guest, slug)), pin);
  await as((s) => s.update(host, slug, { venuePublic: false }));
  await rejects(as((s) => s.routeTarget(guest, slug)), 404);
  await rejects(as((s) => s.routeTarget(guest, 'no-such-event')), 404);
});
