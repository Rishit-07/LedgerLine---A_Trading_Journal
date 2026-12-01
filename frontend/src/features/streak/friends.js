/* The Friends tab of the Streak page: shared streaks, nudges, invites (link, QR, scan), battles, quests.
   Friends and opponents only ever see whether you kept your rules on a day. Never trades, results or notes. */
import { node, button } from '../../pages/workspace-ui.js';
import { communityAvatar } from '../../pages/profile-picture.js';
import { parseStreakInvite, streakInvitePath } from '../../streak-invite.js';
import { mountInline } from '../ledger-bot/index.js';
import { gsap } from 'gsap';
import './friends.css';

const NS = 'http://www.w3.org/2000/svg';
const icon = (d, size = 18, cls = '') => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); return s; };
const FLAME = 'M13 2c2 6 6 8 6 13a7 7 0 1 1-14 0c0-3 2-5 4-7 0 3 1 4 2 4 1-3 3-6 2-10Z';
const CHEST = 'M4 11h16v9H4z M4 11a8 5 0 0 1 16 0 M12 14v3';
const name = (f) => f.name || 'A Ledgerline member';
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const seen = { has: (k) => { try { return localStorage.getItem('fr:' + k) === '1'; } catch { return false; } }, add: (k) => { try { localStorage.setItem('fr:' + k, '1'); } catch { /* private mode */ } } };

export function bindFriends({ root, state, request, params, pin, dayNumber }) {
  const msg = node('p', '', 'sk-msg'); msg.setAttribute('role', 'status');
  const shared = node('section', '', 'n-out fr-card');
  const grid1 = node('div', '', 'fr-grid'); const inviteCard = node('section', '', 'n-out fr-card'), battleCard = node('section', '', 'n-out fr-card'); grid1.append(inviteCard, battleCard);
  const grid2 = node('div', '', 'fr-grid'); const questCard = node('section', '', 'n-out fr-card'), monthCard = node('section', '', 'n-out fr-card'); grid2.append(questCard, monthCard);
  root.replaceChildren(msg, shared, grid1, grid2);
  const say = (t) => { msg.textContent = t; clearTimeout(say.t); if (t) say.t = setTimeout(() => { msg.textContent = ''; }, 4000); };
  let data = { friends: [], me: null, month: { total: 0, target: 40 } }, battles = [], panel = null, questFriend = null, lastLink = '';
  const link = state.inviteCode ? new URL(streakInvitePath('/streak/invite', state.inviteCode), location.origin).href : '';

  const run = (fn, done) => async (event) => {
    const b = event?.currentTarget; if (b) b.disabled = true;
    try { await fn(); say(done || ''); await load(); } catch (e) { say(e.message); if (b) b.disabled = false; }
  };
  /* You: your own profile photo (initials if you have none), never the mascot. */
  const ledger = () => { const av = communityAvatar(data.me?.name ?? 'You', data.me?.avatar); av.classList.add('sk-me'); return av; };
  const pair = (friend) => { const w = node('span', '', 'sk-pair'); const av = communityAvatar(name(friend), friend.avatar); av.classList.add('sk-av'); w.append(ledger(), av); return w; };

  /* Full-screen moments: a friend streak, a finished day, a finished battle. */
  function overlay({ title, count, note, friend, tone = 'flame', strip, button: label = 'Continue' }) {
    const ov = node('div', '', 'fr-ov'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', title);
    const pairRow = node('div', '', 'fr-ov-pair'); pairRow.append(pair(friend));
    const num = node('div', '', 'fr-ov-num fr-' + tone);
    if (tone === 'flame') num.append(icon(FLAME, 54, 'fr-flame'), node('span', String(count)));
    else num.append(icon(CHEST, 54, 'fr-flame'), node('span', title));
    const done = button(label, () => close()); done.classList.add('btn-primary');
    ov.append(node('h2', tone === 'flame' ? title : ''), pairRow, num, node('p', note, 'fr-muted'));
    if (strip) ov.append(strip);
    ov.append(done);
    const prev = document.activeElement;
    function close() { document.removeEventListener('keydown', key); ov.remove(); prev?.focus?.(); }
    const key = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    document.body.append(ov); done.focus();
    if (!reduce()) {
      gsap.from(ov, { opacity: 0, duration: .25 });
      gsap.from(pairRow.children, { y: 24, opacity: 0, duration: .5, ease: 'back.out(1.6)' });
      if (tone === 'flame') { const el = num.querySelector('span'); const o = { v: Math.max(0, count - 1) }; gsap.to(o, { v: count, duration: .9, delay: .25, ease: 'power2.out', onUpdate: () => { el.textContent = String(Math.round(o.v)); } }); gsap.fromTo(num.querySelector('svg'), { scale: .4, opacity: 0 }, { scale: 1, opacity: 1, duration: .6, delay: .15, ease: 'back.out(2)' }); }
    }
  }
  const weekStrip = (f) => { const s = node('div', '', 'fr-weekstrip'); for (let i = 0; i < 7; i++) s.append(node('i', '', i < Math.min(7, f.week.mine) ? 'on' : '')); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'You kept your rules on ' + f.week.mine + ' of 7 days this week'); return s; };

  /* ---------- shared streaks ---------- */
  function paintShared(f, b) {
    const incoming = f.friends.filter((x) => x.status === 'pending' && !x.outgoing), active = f.friends.filter((x) => x.status === 'active');
    const challenges = b.filter((x) => x.status === 'pending' && !x.outgoing);
    const head = node('div', '', 'fr-head'); head.append(node('h2', 'Shared streaks'), button('Add new match', () => openPanel('streak', true)));
    shared.replaceChildren(head, node('p', 'Friends see only whether you kept your rules each day. Never your trades or results.', 'fr-muted'));
    for (const x of incoming) {
      const row = node('div', '', 'n-in fr-pending'); const text = node('p', ''); text.append(node('b', name(x)), ' invited you to start a shared streak.');
      const yes = button('Accept', run(() => request('/api/streak/friends/accept', 'POST', { id: x.id }), 'You are now streaking together.')); yes.classList.add('btn-primary');
      row.append(pair(x), text, button('Decline', run(() => request('/api/streak/friends/end', 'POST', { id: x.id }), 'Invite declined.')), yes); shared.append(row);
    }
    for (const x of challenges) {
      const row = node('div', '', 'n-in fr-pending'); const text = node('p', ''); text.append(node('b', name(x)), ' challenged you to a ' + x.lengthDays + '-day battle.');
      const yes = button('Accept', run(() => request('/api/streak/battles/respond', 'POST', { id: x.id, accept: true }), 'Battle started.')); yes.classList.add('btn-primary');
      row.append(text, button('Decline', run(() => request('/api/streak/battles/respond', 'POST', { id: x.id, accept: false }), 'Challenge declined.')), yes); shared.append(row);
    }
    const rows = node('div', '', 'fr-rows');
    for (const x of active) {
      const row = node('div', '', 'fr-row');
      const text = node('div', '', 'fr-grow'); text.append(node('b', 'You and ' + name(x)), node('small', x.shared > 0 ? (x.mineToday && x.theirsToday ? 'Both kept today' : x.mineToday ? 'You kept today, ' + name(x) + ' has not yet' : 'Keep your rules today to extend it') : 'Start today: keep your rules on the same day'));
      row.append(pair(x), text);
      const acts = node('div', '', 'fr-acts');
      if (!x.theirsToday) {
        const nudge = button(x.nudged ? 'Nudged' : 'Send a nudge', run(() => request('/api/streak/friends/nudge', 'POST', { id: x.id }), 'Nudge sent.')); nudge.disabled = x.nudged; nudge.setAttribute('aria-label', (x.nudged ? 'Nudged ' : 'Send a nudge to ') + name(x)); acts.append(nudge);
      }
      const open = node('button', '', 'fr-open'); open.type = 'button'; open.setAttribute('aria-label', 'Open streak with ' + name(x) + ', ' + x.shared + ' days');
      open.append(icon(FLAME, 20, 'fr-flame-sm'), node('b', String(x.shared)));
      open.addEventListener('click', () => overlay({ title: 'Streak with ' + name(x), count: x.shared, friend: x, note: x.shared ? 'You both kept your rules ' + x.shared + (x.shared === 1 ? ' day' : ' days') + ' in a row. A rest day pauses it for both of you.' : 'Keep your rules on the same day to light it.' }));
      acts.append(open, button('End', run(() => request('/api/streak/friends/end', 'POST', { id: x.id }), 'Friendship ended.')));
      row.append(acts); rows.append(row);
    }
    shared.append(rows);
    const add = node('button', '', 'fr-add'); add.type = 'button'; add.append(node('span', '+', 'fr-plus'), 'Add new match'); add.addEventListener('click', () => openPanel('streak', true)); shared.append(add);
  }

  /* ---------- invite ---------- */
  const shareText = 'Keep your trading rules with me on Ledgerline. Friends see only whether you kept your rules each day: ';
  function savePng(canvas, who) {
    const out = document.createElement('canvas'); out.width = 640; out.height = 760; const c = out.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, 640, 760); c.drawImage(canvas, 60, 60, 520, 520);
    c.fillStyle = '#1f1f1c'; c.font = '700 30px Schibsted Grotesk, sans-serif'; c.textAlign = 'center'; c.fillText('Scan to join ' + who + '’s streak', 320, 650);
    c.fillStyle = '#7b7a72'; c.font = '500 20px Schibsted Grotesk, sans-serif'; c.fillText('Ledgerline', 320, 692);
    const a = Object.assign(document.createElement('a'), { href: out.toDataURL('image/png'), download: 'ledgerline-invite.png' }); document.body.append(a); a.click(); a.remove();
  }
  function scanDialog() {
    const d = document.createElement('dialog'); d.className = 'n-out sk-dialog'; d.setAttribute('aria-label', 'Scan a friend’s code');
    const status = node('p', 'Point the camera at your friend’s Ledgerline QR code.', 'sk-msg'); status.setAttribute('role', 'status');
    const video = node('video', '', 'fr-video'); video.setAttribute('playsinline', ''); video.muted = true;
    const form = node('form', '', 'sk-add-form'), input = node('input', '', 'n-in'); input.setAttribute('aria-label', 'Friend invite link or code'); input.placeholder = 'Or paste a friend’s invite link';
    form.append(input, node('button', 'Send invite', 'btn btn-primary'));
    let stream, timer;
    const stop = () => { clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
    const accept = async (value) => {
      const code = parseStreakInvite(value);
      if (!code) { status.textContent = 'That code is not a Ledgerline invite.'; return false; }
      if (code.toLowerCase() === String(state.inviteCode).toLowerCase()) { status.textContent = 'That is your own code.'; return false; }
      try { await request('/api/streak/friends/invite', 'POST', { code }); stop(); d.close(); say('Invite sent.'); await load(); return true; } catch (e) { status.textContent = e.message; return false; }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); void accept(input.value); });
    d.append(node('h2', 'Scan a friend’s code'), video, status, form, button('Close', () => d.close()));
    d.addEventListener('close', () => { stop(); d.remove(); }); document.body.append(d); d.showModal();
    (async () => {
      if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) { video.hidden = true; status.textContent = 'This browser cannot scan codes. Paste your friend’s invite link instead.'; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); video.srcObject = stream; await video.play();
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] }); let busy = false;
        timer = setInterval(async () => { if (busy) return; busy = true; try { const [hit] = await detector.detect(video); if (hit) await accept(hit.rawValue); } catch { /* keep scanning */ } busy = false; }, 500);
      } catch { video.hidden = true; status.textContent = 'Camera permission was not given. Paste your friend’s invite link instead.'; }
    })();
  }
  function openPanel(kind, focus) { panel = panel === kind && !focus ? null : kind; paintInvite(); if (focus) inviteCard.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' }); }
  function paintInvite() {
    const f = data, active = f.friends.filter((x) => x.status === 'active'), outgoing = f.friends.filter((x) => x.status === 'pending' && x.outgoing);
    inviteCard.replaceChildren(node('h2', 'Invite friends'), node('p', 'Start a streak together, or challenge a friend to a battle. They join with their own account.', 'fr-muted'));
    const tiles = node('div', '', 'fr-tiles');
    for (const [key, title, text, d] of [['streak', 'Friend streak', 'Keep your rules on the same days. A day counts only when you both keep them.', FLAME], ['battle', 'Battle', '3, 7 or 14 days. The most clean days wins. Results never count.', 'M14 3l7 7-4 4-7-7z M3 21l6-6 M10 14l-4 4']]) {
      const t = node('button', '', 'n-out fr-tile'); t.type = 'button'; t.setAttribute('aria-pressed', String(panel === key));
      const ic = node('span', '', 'n-out fr-tile-ic'); ic.append(icon(d, 20)); t.append(ic, node('b', title), node('span', text, 'fr-muted')); t.addEventListener('click', () => openPanel(key)); tiles.append(t);
    }
    inviteCard.append(tiles);
    const field = node('div', '', 'n-in fr-link'); field.append(node('span', link ? link.replace(/^https?:\/\//, '') : 'Your invite link is not ready yet.'));
    const copy = button('Copy', async () => { if (!link) return; try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1800); } catch { say('Select the link and copy it.'); } }); copy.classList.add('btn-primary'); field.append(copy);
    inviteCard.append(field);
    const targets = node('div', '', 'fr-targets');
    const enc = encodeURIComponent(shareText + link);
    for (const [label, href, c] of [['WhatsApp', 'https://wa.me/?text=' + enc, '#25D366'], ['Messages', 'sms:?&body=' + enc, '#34A853'], ['Email', 'mailto:?subject=' + encodeURIComponent('Streak with me on Ledgerline') + '&body=' + enc, '#4F5BD5']]) {
      const a = node('a', '', 'btn fr-target'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.append(node('i', label[0], ''), label); a.firstChild.style.background = c; targets.append(a);
    }
    if (navigator.share) { const more = button('More', () => navigator.share({ title: 'Ledgerline streak', text: shareText, url: link }).catch(() => {})); targets.append(more); }
    inviteCard.append(targets);
    const qrw = node('div', '', 'fr-qr'); const canvas = node('canvas'); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'QR code for your invite link'); canvas.className = 'fr-qr-canvas';
    const qrt = node('div', ''); qrt.append(node('b', 'Or let them scan'), node('p', 'Open the phone camera, or scan from Ledgerline. Same rules as the link.', 'fr-muted'));
    const qrActions = node('div', '', 'fr-btns'); const saveBtn = button('Save image', () => { if (canvas.width > 300) savePng(canvas, state.displayName || 'my'); }); saveBtn.disabled = !link;
    qrActions.append(saveBtn, button('Scan a friend’s code', scanDialog)); qrt.append(qrActions); qrw.append(canvas, qrt); inviteCard.append(qrw);
    if (link) import('../../pages/streak-invite-qr.js').then(({ drawInviteQr }) => drawInviteQr(canvas, link)).catch(() => { qrw.hidden = true; });
    inviteCard.append(node('p', 'Your link is personal to you and anyone with it can send you an invite, which you accept or decline. Friends see only whether you kept your rules, never your trades or results.', 'fr-fine'));
    if (panel === 'streak') {
      const box = node('div', '', 'n-in fr-panel'); box.append(node('h4', 'Invite to a friend streak'), node('p', 'Paste your friend’s invite link or code. They see only that you invited them.', 'fr-muted'));
      const form = node('form', '', 'sk-add-form'), input = node('input', '', 'n-in'); input.required = true; input.maxLength = 512; input.setAttribute('aria-label', 'Friend invite link or code'); input.placeholder = 'Friend’s invite link or code';
      const incoming = params.get('invite'); if (incoming && parseStreakInvite(incoming)) input.value = incoming;
      const send = node('button', 'Send invite', 'btn btn-primary'); form.append(input, send);
      form.addEventListener('submit', async (e) => { e.preventDefault(); const code = parseStreakInvite(input.value); if (!code) return say('Enter a Ledgerline invite link or a friend’s code.'); if (code.toLowerCase() === String(state.inviteCode).toLowerCase()) return say('That is your own invite link. Share it with a friend instead.'); send.disabled = true; try { await request('/api/streak/friends/invite', 'POST', { code }); input.value = ''; say('Invite sent.'); panel = null; await load(); } catch (er) { say(er.message); } finally { send.disabled = false; } });
      box.append(form); inviteCard.append(box);
    }
    if (panel === 'battle') {
      const busy = new Set(battles.filter((x) => x.status === 'pending' || x.status === 'active').map((x) => x.name));
      const choices = active.filter((x) => !busy.has(x.name));
      const box = node('div', '', 'n-in fr-panel'); box.append(node('h4', 'Challenge a friend'), node('p', 'Whoever keeps their rules on more days wins. Nothing is staked.', 'fr-muted'));
      if (!choices.length) box.append(node('p', active.length ? 'You already have a battle with each friend.' : 'Add a friend first, then you can challenge them.', 'fr-muted'));
      else {
        let pick = choices[0].id, len = 7;
        const chips = (label, items, current, set) => { const g = node('div', '', 'fr-chips'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); const rebuild = () => { g.replaceChildren(...items.map(([v, t]) => { const c = node('button', t, 'btn fr-chip'); c.type = 'button'; c.setAttribute('aria-pressed', String(current() === v)); c.addEventListener('click', () => { set(v); rebuild(); }); return c; })); }; rebuild(); return g; };
        box.append(chips('Friend', choices.map((x) => [x.id, name(x)]), () => pick, (v) => { pick = v; }), chips('Length', [3, 7, 14].map((n) => [n, n + ' days']), () => len, (v) => { len = v; }));
        const go = button('Send challenge', run(() => request('/api/streak/battles', 'POST', { friendId: pick, lengthDays: len }), 'Challenge sent. They can accept it on this page.')); go.classList.add('btn-primary'); box.append(go);
      }
      inviteCard.append(box);
    }
    const waiting = [...outgoing.map((x) => ({ n: name(x), k: 'Friend streak invite', cancel: () => request('/api/streak/friends/end', 'POST', { id: x.id }) })), ...battles.filter((x) => x.status === 'pending' && x.outgoing).map((x) => ({ n: name(x), k: x.lengthDays + '-day battle challenge', cancel: () => request('/api/streak/battles/cancel', 'POST', { id: x.id }) }))];
    if (waiting.length) {
      const w = node('div', '', 'fr-waiting'); w.append(node('h4', 'Waiting for a reply'));
      for (const p of waiting) { const r = node('div', '', 'fr-wrow'); r.append(node('b', p.n), node('span', p.k, 'fr-muted'), button('Cancel', run(p.cancel, 'Cancelled.'))); w.append(r); }
      inviteCard.append(w);
    }
  }

  /* ---------- battles ---------- */
  const DAY_PATH = 'M5 12l5 5 9-10';
  function dayStrip(days, who) { const s = node('div', '', 'fr-days'); s.setAttribute('role', 'img'); const kept = days.filter(Boolean).length; s.setAttribute('aria-label', who + ': ' + kept + ' of ' + days.length + ' days kept'); for (const v of days) s.append(node('i', '', v === true ? 'on' : v === false ? 'off' : '')); return s; }
  function battleResult(x) {
    if (x.status !== 'completed' || seen.has('battle:' + x.id)) return false;
    seen.add('battle:' + x.id);
    const won = x.result === 'won', tie = x.result === 'tie';
    overlay({ tone: 'chest', title: won ? 'Battle won' : tie ? 'A tie' : 'Good battle', friend: x, note: (won ? 'You kept your rules on more days than ' + name(x) + '.' : tie ? 'You both kept the same number of days. Nobody loses.' : name(x) + ' kept more days this time. You can start another any time.') + ' ' + x.mine + ' to ' + x.theirs + ' clean days.', button: 'Continue' });
    return true;
  }
  function paintBattles() {
    battleCard.replaceChildren(node('h2', 'Battles'));
    const live = battles.filter((x) => x.status === 'active' || (x.status === 'completed')).slice(0, 4);
    if (!live.length) battleCard.append(node('p', 'No battles yet. Challenge a friend for 3, 7 or 14 days. Whoever keeps more days wins. Nothing is staked.', 'fr-muted'));
    for (const x of live) {
      const done = x.status === 'completed', box = node('div', '', 'fr-battle');
      const top = node('div', '', 'fr-top'); top.append(node('b', 'You vs ' + name(x)), node('span', x.lengthDays + '-day battle' + (done ? ', finished' : ', day ' + Math.min(x.lengthDays, Math.max(1, dayNumber(state, x.startedOn)))), 'fr-muted'));
      const bar = node('div', '', 'fr-bar'); const track = node('div', '', 'n-in fr-track'); const total = 2 * x.lengthDays;
      const a = node('div', '', 'fr-a'); a.style.width = (x.mine / total * 100) + '%'; const o = node('div', '', 'fr-b'); o.style.width = (x.theirs / total * 100) + '%';
      track.append(a, o); track.setAttribute('role', 'img'); track.setAttribute('aria-label', 'You ' + x.mine + ' days, ' + name(x) + ' ' + x.theirs + ' days'); const chest = node('span', '', 'fr-chest'); chest.append(icon(CHEST, 22)); bar.append(track, chest);
      const vs = node('div', '', 'fr-vs'); const you = node('div'); you.append(node('b', 'You'), node('span', String(x.mine), 'fr-you')); const them = node('div'); them.append(node('b', name(x)), node('span', String(x.theirs), 'fr-them')); vs.append(you, them);
      const status = x.mine === x.theirs ? 'Level so far' : x.mine > x.theirs ? 'You lead' : name(x) + ' leads';
      const line = done ? ({ won: 'You won this battle.', lost: 'Good battle. ' + name(x) + ' won this one.', tie: 'It ended in a tie.' })[x.result] + (x.forfeited ? (x.forfeited === 'me' ? ' You ended it early.' : ' ' + name(x) + ' ended it early.') : '') : status + '. A rest day pauses the battle for both of you.';
      box.append(top, bar, vs);
      if (x.mineDays) box.append(dayStrip(x.mineDays, 'You'), dayStrip(x.theirsDays, name(x)));
      box.append(node('p', line, 'fr-status'));
      if (!done) {
        const acts = node('div', '', 'fr-btns');
        acts.append(button('Send a cheer', run(() => request('/api/streak/battles/cheer', 'POST', { id: x.id }), 'Cheer sent.')), button('Forfeit', () => { if (confirm('Forfeit this battle? ' + name(x) + ' will be marked the winner. This cannot be undone.')) void run(() => request('/api/streak/battles/forfeit', 'POST', { id: x.id }), 'Battle ended.')(); }));
        box.append(acts);
      }
      battleCard.append(box);
    }
  }

  /* ---------- quests ---------- */
  function paintQuests() {
    const active = data.friends.filter((x) => x.status === 'active');
    questCard.replaceChildren();
    if (!active.length) {
      questCard.append(node('h2', 'Weekly quest'), node('p', 'Add a friend to start a weekly quest. Keep your rules together on 8 days this week.', 'fr-muted'));
    } else {
      const f = active.find((x) => x.id === questFriend) ?? active[0]; questFriend = f.id;
      const head = node('div', '', 'fr-head'); head.append(node('h2', 'Quest with ' + name(f)));
      if (active.length > 1) { const sel = node('select', '', 'n-in fr-select'); sel.setAttribute('aria-label', 'Quest friend'); for (const x of active) sel.append(new Option(name(x), x.id, false, x.id === f.id)); sel.addEventListener('change', () => { questFriend = sel.value; paintQuests(); }); head.append(sel); }
      const total = f.week.mine + f.week.theirs, target = 8;
      const scene = node('div', '', 'n-in fr-scene'); scene.append(pair(f));
      const bar = node('div', '', 'fr-bar'); const track = node('div', '', 'n-in fr-track'); const a = node('div', '', 'fr-a'), o = node('div', '', 'fr-b'); a.style.width = Math.min(100, f.week.mine / target * 100) + '%'; o.style.width = Math.min(100 - Math.min(100, f.week.mine / target * 100), f.week.theirs / target * 100) + '%'; track.append(a, o, node('span', Math.min(total, target) + ' / ' + target, 'fr-qn'));
      const chest = node('button', '', 'fr-chest' + (total >= target ? ' open' : '')); chest.type = 'button'; chest.append(icon(CHEST, 22)); chest.setAttribute('aria-label', total >= target ? 'Quest complete' : 'Keep your rules on ' + (target - total) + ' more days to finish this quest');
      chest.addEventListener('click', () => say(total >= target ? 'Quest complete. Nice week together.' : (target - total) + ' more clean days to go this week.'));
      bar.append(track, chest);
      const legend = node('div', '', 'fr-legend'); legend.append(node('span', 'You: ' + f.week.mine + ' clean days'), node('span', name(f) + ': ' + f.week.theirs + ' clean days'));
      questCard.append(head, scene, bar, node('p', 'Keep your rules on 8 days together this week. Both of you count toward the same bar.', 'fr-muted'), legend);
      const acts = node('div', '', 'fr-btns');
      const go = node('a', f.mineToday ? 'Kept for today' : 'Log your day', 'btn btn-primary'); go.href = '/dashboard'; if (f.mineToday) { go.removeAttribute('href'); go.setAttribute('aria-disabled', 'true'); } acts.append(go);
      if (!f.theirsToday) { const nudge = button(f.nudged ? 'Nudged' : 'Send a nudge', run(() => request('/api/streak/friends/nudge', 'POST', { id: f.id }), 'Nudge sent.')); nudge.disabled = f.nudged; acts.append(nudge); }
      questCard.append(acts);
    }
    const m = data.month, total = Math.min(m.total, m.target), label = new Date(m.label + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'long' });
    monthCard.replaceChildren();
    const mq = node('div', '', 'fr-mq'); const left = node('div'); left.append(node('b', label + ' quest'), node('div', '', 'fr-big')); left.lastChild.append(node('u', String(total)), ' / ' + m.target);
    const plate = node('div', '', 'n-in fr-plate'); const bot = node('span', '', 'fr-bot'); mountInline(bot, { state: total >= m.target ? 'cheer' : 'calm', size: 56, interactive: false }); plate.append(bot); mq.append(left, plate);
    const pills = node('div', '', 'fr-pills'); pills.setAttribute('role', 'img'); pills.setAttribute('aria-label', total + ' of ' + m.target + ' clean days'); for (let i = 0; i < m.target; i++) pills.append(node('i', '', i < total ? 'on' : ''));
    monthCard.append(mq, node('p', 'Clean days across you and your friends this month.' + (total < m.target ? ' ' + (m.target - total) + ' to go.' : ' Done.'), 'fr-muted'), pills);
  }

  async function load() {
    let f, b;
    try { [f, b] = await Promise.all([request('/api/streak/friends', 'GET'), request('/api/streak/battles', 'GET')]); } catch { say('Could not load your friends. Reload to try again.'); return; }
    data = f; battles = b.battles;
    const count = f.friends.filter((x) => x.status === 'pending' && !x.outgoing).length + battles.filter((x) => x.status === 'pending' && !x.outgoing).length;
    pin.textContent = count ? String(count) : ''; pin.hidden = !count;
    paintShared(f, battles); paintInvite(); paintBattles(); paintQuests();
    const day = state.today;
    if (root.hidden) return;   // full-screen moments wait until the Friends tab is open
    let shownMoment = false;   // one full-screen moment at a time; the next one appears on the next refresh
    for (const x of f.friends) if (x.status === 'active' && x.mineToday && x.theirsToday && x.shared > 0 && !seen.has('day:' + x.id + ':' + day)) { seen.add('day:' + x.id + ':' + day); overlay({ title: 'Day complete', count: x.shared, friend: x, note: 'You and ' + name(x) + ' both kept your rules today.', strip: weekStrip(x) }); shownMoment = true; break; }
    if (!shownMoment) for (const x of battles) if (battleResult(x)) break;
  }
  if (params.has('invite')) panel = 'streak';
  return { load, openInvite: () => openPanel('streak', true) };
}
