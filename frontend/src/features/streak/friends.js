/* The Friends tab of the Streak page: shared streaks, nudges, invites (link, QR, scan), battles, quests.
   Friends and opponents only ever see whether you kept your rules on a day. Never trades, results or notes. */
import { node, button } from '../../pages/workspace-ui.js';
import { communityAvatar } from '../../pages/profile-picture.js';
import { parseStreakInvite, streakInvitePath } from '../../streak-invite.js';
import { gsap } from 'gsap';
import { nextBattleMoment, rememberBattleResult } from './battle-moments.js';
import './friends.css';

const NS = 'http://www.w3.org/2000/svg';
const icon = (d, size = 18, cls = '') => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); return s; };
const FLAME = 'M13 2c2 6 6 8 6 13a7 7 0 1 1-14 0c0-3 2-5 4-7 0 3 1 4 2 4 1-3 3-6 2-10Z';
const CHEST = 'M4 11h16v9H4z M4 11a8 5 0 0 1 16 0 M12 14v3';
const pri = (b) => { b.classList.remove('btn-secondary'); b.classList.add('btn-primary'); return b; };
/* The treasure chest from the design boards. It is only a picture of the goal; it promises nothing. */
function chestArt(size = 44) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 48 44'); s.setAttribute('width', size); s.setAttribute('height', size * 44 / 48); s.setAttribute('aria-hidden', 'true');
  for (const [tag, a] of [['rect', { x: 4, y: 20, width: 40, height: 22, rx: 5, fill: '#FF8A2C' }], ['path', { d: 'M4 22a20 16 0 0 1 40 0z', fill: '#FFC24A' }], ['rect', { x: 20, y: 8, width: 8, height: 34, rx: 2, fill: '#8C86E8' }], ['rect', { x: 21.5, y: 24, width: 5, height: 6, rx: 1.5, fill: '#fff' }]]) { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); s.append(e); }
  return s;
}
const name = (f) => f.name || 'A Ledgerline member';
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const seen = { has: (k) => { try { return localStorage.getItem('fr:' + k) === '1'; } catch { return false; } }, add: (k) => { try { localStorage.setItem('fr:' + k, '1'); } catch { /* private mode */ } } };

export function bindFriends({ root, state, request, params, pin, dayNumber, signal, uid }) {
  const msg = node('p', '', 'sk-msg'); msg.setAttribute('role', 'status');
  const shared = node('section', '', 'n-out fr-card');
  const grid = node('div', '', 'fr-grid');
  const inviteColumn = node('div', '', 'fr-column'), battleColumn = node('div', '', 'fr-column');
  const inviteCard = node('section', '', 'n-out fr-card'), battleCard = node('section', '', 'n-out fr-card');
  const questCard = node('section', '', 'n-out fr-card'), monthCard = node('section', '', 'n-out fr-card');
  inviteColumn.append(inviteCard, questCard); battleColumn.append(battleCard, monthCard);
  grid.append(inviteColumn, battleColumn);
  root.replaceChildren(msg, shared, grid);
  const say = (t) => { msg.textContent = t; clearTimeout(say.t); if (t) say.t = setTimeout(() => { msg.textContent = ''; }, 4000); };
  let data = { friends: [], me: null, month: null }, battles = [], panel = null, questFriend = null, momentOpen = false;
  const link = state.inviteCode ? new URL(streakInvitePath('/streak/invite', state.inviteCode), location.origin).href : '';

  const run = (fn, done) => async (event) => {
    const b = event?.currentTarget; if (b) b.disabled = true;
    try { await fn(); say(done || ''); await load(); } catch (e) { say(e.message); if (b) b.disabled = false; }
  };
  /* You: your own profile photo (initials if you have none), never the mascot. */
  const ledger = () => { const av = communityAvatar(data.me?.name ?? 'You', data.me?.avatar); av.classList.add('sk-me'); return av; };
  const pair = (friend) => { const w = node('span', '', 'sk-pair'); const av = communityAvatar(name(friend), friend.avatar); av.classList.add('sk-av'); w.append(ledger(), av); return w; };

  /* Full-screen moments: a friend streak, a finished day, a finished battle. */
  function overlay({ title, count, note, friend, tone = 'flame', strip, card, button: label = 'Continue', more }) {
    if (signal?.aborted || momentOpen) return;
    momentOpen = true;
    const ov = node('div', '', 'fr-ov fr-ov-' + tone); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', title);
    const pairRow = node('div', '', 'fr-ov-pair'); pairRow.append(pair(friend));
    const done = button(label, () => close()); pri(done); done.classList.add('fr-ov-go');
    const prev = document.activeElement;
    function close() { document.removeEventListener('keydown', key); signal?.removeEventListener('abort', close); ov.remove(); momentOpen = false; if (prev?.isConnected && !signal?.aborted) prev.focus?.(); }
    const key = (e) => { if (e.key === 'Escape') close(); };
    if (tone === 'flame') {
      const num = node('div', '', 'fr-ov-num'); num.append(node('span', String(count)));
      ov.append(pairRow, num, node('p', count === 1 ? 'day shared streak' : 'day shared streak', 'fr-ov-unit'), node('p', note, 'fr-ov-note'), node('span', 'Rules kept by both of you', 'n-out fr-ov-chip'));
      if (strip) ov.append(strip);
    } else {
      ov.append(node('h2', title, 'fr-ov-win'), node('p', note, 'fr-muted'));
      if (card) ov.append(card);
    }
    ov.append(done);
    if (more) { const link = node('button', more[0], 'fr-ov-more'); link.type = 'button'; link.addEventListener('click', () => { close(); more[1](); }); ov.append(link); }
    document.addEventListener('keydown', key, { signal });
    signal?.addEventListener('abort', close, { once:true });
    document.body.append(ov); done.focus();
    if (!reduce()) {
      gsap.from(ov, { opacity: 0, duration: .25 });
      gsap.from(pairRow.children, { y: 24, opacity: 0, duration: .5, ease: 'back.out(1.6)' });
      if (tone === 'flame') { const el = ov.querySelector('.fr-ov-num span'); const o = { v: Math.max(0, count - 1) }; gsap.to(o, { v: count, duration: .9, delay: .25, ease: 'power2.out', onUpdate: () => { el.textContent = String(Math.round(o.v)); } }); }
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
      const yes = button('Accept', run(() => request('/api/streak/friends/accept', 'POST', { id: x.id }), 'You are now streaking together.')); pri(yes);
      const who = communityAvatar(name(x), x.avatar); who.classList.add('sk-av', 'fr-solo'); row.append(who, text, button('Decline', run(() => request('/api/streak/friends/end', 'POST', { id: x.id }), 'Invite declined.')), yes); shared.append(row);
    }
    for (const x of challenges) {
      const row = node('div', '', 'n-in fr-pending'); const text = node('p', ''); text.append(node('b', name(x)), ' challenged you to a ' + x.lengthDays + '-day battle.');
      const yes = button('Accept', run(() => request('/api/streak/battles/respond', 'POST', { id: x.id, accept: true }), 'Battle started.')); pri(yes);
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
    c.imageSmoothingEnabled = false;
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
    const dispose = () => { signal?.removeEventListener('abort', dispose); stop(); d.remove(); };
    d.addEventListener('close', dispose);
    signal?.addEventListener('abort', dispose, { once:true });
    document.body.append(d); d.showModal();
    (async () => {
      if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) { video.hidden = true; status.textContent = 'This browser cannot scan codes. Paste your friend’s invite link instead.'; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!d.isConnected || signal?.aborted) { stop(); return; }
        video.srcObject = stream; await video.play();
        if (!d.isConnected || signal?.aborted) { stop(); return; }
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
      const selected = panel === key;
      const t = node('button', '', 'n-out fr-tile'); t.type = 'button'; t.dataset.inviteOption = key;
      t.setAttribute('aria-expanded', String(selected)); t.setAttribute('aria-controls', 'fr-invite-' + key);
      const ic = node('span', '', 'n-out fr-tile-ic'); ic.append(icon(d, 20));
      const action = node('span', selected ? 'Hide setup' : (key === 'streak' ? 'Invite a friend' : 'Set up a battle'), 'fr-tile-action');
      action.append(icon(selected ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6', 16));
      t.append(ic, node('b', title), node('span', text, 'fr-muted'), action);
      t.addEventListener('click', () => { openPanel(key); inviteCard.querySelector('[data-invite-option="' + key + '"]')?.focus({ preventScroll: true }); });
      tiles.append(t);
    }
    inviteCard.append(tiles);
    const field = node('div', '', 'n-in fr-link'); field.append(node('span', link ? link.replace(/^https?:\/\//, '') : 'Your invite link is not ready yet.'));
    const copy = button('Copy', async () => { if (!link) return; try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1800); } catch { say('Select the link and copy it.'); } }); pri(copy); field.append(copy);
    inviteCard.append(field);
    const targets = node('div', '', 'fr-targets');
    const enc = encodeURIComponent(shareText + link);
    const tile = (label, c, el) => { el.classList.add('n-out', 'fr-target'); const i = node('i', label === 'More' ? '…' : label[0]); i.style.background = c; el.append(i, node('span', label)); targets.append(el); };
    for (const [label, href, c] of [['WhatsApp', 'https://wa.me/?text=' + enc, '#25A05A'], ['Messages', 'sms:?&body=' + enc, '#3A8EE0'], ['Email', 'mailto:?subject=' + encodeURIComponent('Streak with me on Ledgerline') + '&body=' + enc, '#E0557A']]) {
      const a = node('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; tile(label, c, a);
    }
    const more = node('button'); more.type = 'button'; more.addEventListener('click', async () => { try { if (navigator.share) await navigator.share({ title: 'Ledgerline streak', text: shareText, url: link }); else { await navigator.clipboard.writeText(link); say('Link copied.'); } } catch { /* cancelled */ } }); tile('More', '#77766F', more);
    inviteCard.append(targets);
    const qrw = node('div', '', 'fr-qr'); const canvas = node('canvas'); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'QR code for your invite link'); canvas.className = 'fr-qr-canvas'; canvas.hidden = true;
    const qrt = node('div', '', 'fr-qr-text');
    const qrTitle = node('b', 'Scan an invite');
    const qrHint = node('p', 'Use Ledgerline to scan a friend’s code.', 'fr-muted');
    qrt.append(qrTitle, qrHint);
    const qrActions = node('div', '', 'fr-btns'); const saveBtn = button('Save image', () => savePng(canvas, state.displayName || 'my')); saveBtn.hidden = true;
    qrActions.append(saveBtn, button('Scan a friend’s code', scanDialog)); qrt.append(qrActions); qrw.append(canvas, qrt); inviteCard.append(qrw);
    if (link) import('../../pages/streak-invite-qr.js').then(async ({ drawScannableInviteQr }) => {
      const { bindShareQrPreview } = await import('../../components/share-card-qr.js');
      await drawScannableInviteQr(canvas, link);
      if (!canvas.isConnected) return;
      const setQr = bindShareQrPreview(canvas, qrHint);
      setQr(link);
      canvas.hidden = saveBtn.hidden = false;
      qrTitle.textContent = 'Or let them scan';
      qrHint.textContent = 'Open the phone camera, or scan from Ledgerline. Same rules as the link.';
    }).catch(() => { qrHint.textContent = 'Couldn’t load your QR code. You can still copy your invite link or scan a friend’s code.'; });
    inviteCard.append(node('p', 'Your link is personal to you and anyone with it can send you an invite, which you accept or decline. Friends see only whether you kept your rules, never your trades or results.', 'fr-fine'));
    if (panel === 'streak') {
      const box = node('div', '', 'n-in fr-panel'); box.append(node('h4', 'Invite to a friend streak'), node('p', 'Paste your friend’s invite link or code. They see only that you invited them.', 'fr-muted'));
      const form = node('form', '', 'sk-add-form'), input = node('input', '', 'n-in'); input.required = true; input.maxLength = 512; input.setAttribute('aria-label', 'Friend invite link or code'); input.placeholder = 'Friend’s invite link or code';
      const incoming = params.get('invite'); if (incoming && parseStreakInvite(incoming)) input.value = incoming;
      const send = node('button', 'Send invite', 'btn btn-primary'); form.append(input, send);
      form.addEventListener('submit', async (e) => { e.preventDefault(); const code = parseStreakInvite(input.value); if (!code) return say('Enter a Ledgerline invite link or a friend’s code.'); if (code.toLowerCase() === String(state.inviteCode).toLowerCase()) return say('That is your own invite link. Share it with a friend instead.'); send.disabled = true; try { await request('/api/streak/friends/invite', 'POST', { code }); input.value = ''; say('Invite sent.'); panel = null; await load(); } catch (er) { say(er.message); } finally { send.disabled = false; } });
      box.id = 'fr-invite-streak'; box.append(form); tiles.after(box);
    }
    if (panel === 'battle') {
      const busy = new Set(battles.filter((x) => x.status === 'pending' || x.status === 'active').map((x) => x.name));
      const choices = active.filter((x) => !busy.has(x.name));
      const box = node('div', '', 'n-in fr-panel'); box.append(node('h4', 'Challenge a friend'), node('p', 'Whoever keeps their rules on more days wins. Nothing is staked.', 'fr-muted'));
      if (!choices.length) box.append(node('p', active.length ? 'You already have a battle with each friend.' : 'Add a friend first, then you can challenge them.', 'fr-muted'));
      else {
        let pick = choices[0].id, len = 7;
        const chips = (label, items, current, set) => {
          const g = node('div', '', 'fr-chips'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
          for (const [value, text] of items) {
            const chip = node('button', text, 'btn btn-secondary fr-chip'); chip.type = 'button';
            chip.setAttribute('aria-pressed', String(current() === value));
            chip.addEventListener('click', () => {
              set(value);
              for (const option of g.children) option.setAttribute('aria-pressed', String(option === chip));
            });
            g.append(chip);
          }
          return g;
        };
        box.append(chips('Friend', choices.map((x) => [x.id, name(x)]), () => pick, (v) => { pick = v; }), chips('Length', [3, 7, 14].map((n) => [n, n + ' days']), () => len, (v) => { len = v; }));
        const go = button('Send challenge', run(() => request('/api/streak/battles', 'POST', { friendId: pick, lengthDays: len }), 'Challenge sent. They can accept it on this page.')); pri(go); box.append(go);
      }
      box.id = 'fr-invite-battle'; tiles.after(box);
    }
    for (const key of ['streak', 'battle']) if (panel !== key) {
      const closed = node('div'); closed.id = 'fr-invite-' + key; closed.hidden = true; tiles.after(closed);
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
    if (x.status !== 'completed' || momentOpen || signal?.aborted) return;
    rememberBattleResult(uid, x.id);
    const won = x.result === 'won', tie = x.result === 'tie';
    const total = 2 * x.lengthDays; const card = node('div', '', 'n-out fr-ov-card');
    const bar = node('div', '', 'fr-bar'); const track = node('div', '', 'n-in fr-track'); const a1 = node('div', '', 'fr-a'), o1 = node('div', '', 'fr-b'); a1.style.width = (x.mine / total * 100) + '%'; o1.style.width = (x.theirs / total * 100) + '%'; track.append(a1, o1); const ch = node('span', '', 'fr-chest-art'); ch.append(chestArt(48)); bar.append(track, ch);
    const days = (n) => n + (n === 1 ? ' clean day' : ' clean days'); const vs = node('div', '', 'fr-vs'); const y = node('div'); y.append(node('b', 'You'), node('span', days(x.mine), 'fr-you')); const t = node('div'); t.append(node('b', name(x)), node('span', days(x.theirs), 'fr-them')); vs.append(y, t);
    card.append(node('b', 'Keep your rules for ' + x.lengthDays + ' days'), bar, vs);
    const note = x.forfeited === 'me' ? 'You ended this battle early.' : x.forfeited === 'them'
      ? name(x) + ' ended this battle early.'
      : tie ? 'The battle ended in a tie.' : won ? 'You won this battle.' : name(x) + ' won this battle.';
    overlay({ tone: 'chest', title: won ? 'Battle won!' : tie ? 'A tie' : 'Good battle', friend: x, card,
      note: x.lengthDays + '-day battle. ' + note, more: ['Start another battle', () => openPanel('battle', true)] });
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
      track.append(a, o); track.setAttribute('role', 'img'); track.setAttribute('aria-label', 'You ' + x.mine + ' days, ' + name(x) + ' ' + x.theirs + ' days'); const chest = node('span', '', 'fr-chest-art'); chest.append(chestArt(48)); bar.append(track, chest);
      const days = (n) => n + (n === 1 ? ' clean day' : ' clean days');
      const vs = node('div', '', 'fr-vs'); const you = node('div'); you.append(node('b', 'You'), node('span', days(x.mine), 'fr-you')); const them = node('div'); them.append(node('b', name(x)), node('span', days(x.theirs), 'fr-them')); vs.append(you, them);
      const left = Math.max(0, x.lengthDays - Math.max(1, dayNumber(state, x.startedOn)));
      const lead = x.mine === x.theirs ? 'You are level.' : x.mine > x.theirs ? 'You lead by ' + (x.mine - x.theirs) + ' clean ' + (x.mine - x.theirs === 1 ? 'day' : 'days') + '.' : name(x) + ' leads by ' + (x.theirs - x.mine) + ' clean ' + (x.theirs - x.mine === 1 ? 'day' : 'days') + '.';
      const line = done ? ({ won: 'You won this battle.', lost: 'Good battle. ' + name(x) + ' won this one.', tie: 'It ended in a tie.' })[x.result] + (x.forfeited ? (x.forfeited === 'me' ? ' You ended it early.' : ' ' + name(x) + ' ended it early.') : '') : lead + ' ' + left + (left === 1 ? ' day' : ' days') + ' left.';
      box.append(top, bar, vs, node('p', line, 'fr-status'));
      if (!done) {
        const acts = node('div', '', 'fr-btns');
        acts.append(button('Send a cheer', run(() => request('/api/streak/battles/cheer', 'POST', { id: x.id }), 'Cheer sent.')), button('Forfeit', () => { if (confirm('Forfeit this battle? ' + name(x) + ' will be marked the winner. This cannot be undone.')) void run(() => request('/api/streak/battles/forfeit', 'POST', { id: x.id }), 'Battle ended.')(); }));
        box.append(acts);
      } else {
        const result = button('View result', () => battleResult(x));
        result.setAttribute('aria-label', 'View battle result with ' + name(x));
        box.append(result);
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
      const chest = node('button', '', 'fr-chest-art'); chest.type = 'button'; chest.append(chestArt(48)); chest.setAttribute('aria-label', total >= target ? 'Quest complete' : 'Keep your rules on ' + (target - total) + ' more days to finish this quest');
      chest.addEventListener('click', () => say(total >= target ? 'Quest complete. Nice week together.' : (target - total) + ' more clean days to go this week.'));
      bar.append(track, chest);
      const legend = node('div', '', 'fr-legend');
      for (const [cls, who, n] of [['me', 'You', f.week.mine], ['them', name(f), f.week.theirs]]) { const r = node('div', '', 'fr-lg'); r.append(node('i', '', cls), node('b', who), node('span', n + (n === 1 ? ' clean day' : ' clean days'))); legend.append(r); }
      const acts = node('div', '', 'fr-btns');
      const go = node('a', f.mineToday ? 'Kept for today' : 'Log your day', 'btn btn-primary'); go.href = '/dashboard'; if (f.mineToday) { go.removeAttribute('href'); go.setAttribute('aria-disabled', 'true'); } acts.append(go);
      if (!f.theirsToday) { const nudge = button(f.nudged ? 'Nudged' : 'Send a nudge', run(() => request('/api/streak/friends/nudge', 'POST', { id: f.id }), 'Nudge sent.')); nudge.disabled = f.nudged; acts.append(nudge); }
      const wrap = node('div', '', 'fr-quest'); const l = node('div', '', 'fr-quest-l'), r = node('div', '', 'fr-quest-r'); l.append(scene, bar); r.append(node('p', 'Keep your rules on 8 days together this week. Both of you count toward the same bar.', 'fr-muted fr-quest-copy'), legend, acts); wrap.append(l, r);
      questCard.append(head, wrap);
    }
    const m = data.month;
    if (!m?.daily || !m.label || !m.today || !Number.isFinite(m.points) || !Number.isFinite(m.pointsTarget) || m.pointsTarget <= 0) {
      monthCard.replaceChildren(node('h2', 'Daily quests'), node('p', 'Daily quests are unavailable right now. Try again in a moment.', 'fr-muted'));
      return;
    }
    const monthName = (month, year) => new Intl.DateTimeFormat('en-GB', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(month + '-01'));
    const label = monthName(m.label);
    const badgeIcon = 'M12 2l2.6 2.1 3.3.1 1.1 3.1 2.7 2-.9 3.2.9 3.2-2.7 2-1.1 3.1-3.3.1L12 23l-2.6-2.1-3.3-.1L5 17.7l-2.7-2 .9-3.2-.9-3.2 2.7-2 1.1-3.1 3.3-.1L12 2z M8.5 12.5l2.3 2.3 4.7-4.7';
    const badge = node('span', '', 'n-in fr-month-badge'); badge.append(icon(badgeIcon, 36));
    badge.classList.toggle('is-earned', m.badgeEarned === true);
    const mq = node('div', '', 'fr-mq'), header = node('div');
    header.append(node('h2', label + ' quest'));
    if (m.badgeAvailable) header.append(node('p', label + ' badge · ' + (m.badgeEarned ? 'Earned' : 'Not earned yet'), 'fr-muted'));
    else header.append(node('p', 'Your quests still count. The badge is temporarily unavailable.', 'fr-muted'));
    mq.append(header, badge); monthCard.replaceChildren(mq);
    const meter = (label, current, target) => {
      const bar = node('progress', '', 'fr-goal-meter'); bar.max = target; bar.value = Math.min(current, target);
      bar.setAttribute('aria-label', label); return bar;
    };
    const earnedPoints = Math.min(m.points, m.pointsTarget);
    const lead = node('div', '', 'n-in fr-month-lead');
    const slots = node('div', '', 'fr-month-slots');
    const slotCount = 5, slotValue = m.pointsTarget / slotCount;
    slots.style.setProperty('--quest-slots', String(slotCount));
    slots.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < slotCount; i += 1) {
      const fill = Math.max(0, Math.min(1, (earnedPoints - i * slotValue) / slotValue));
      const slot = node('span', '', fill === 1 ? 'is-filled' : '');
      slot.style.setProperty('--quest-fill', fill * 100 + '%');
      if (fill === 1) slot.append(icon('M5 12l4 4L19 6', 14));
      slots.append(slot);
    }
    lead.append(node('b', m.badgeEarned ? label + ' badge unlocked' : 'Earn ' + m.pointsTarget + ' quest points this month'),
      slots, node('p', earnedPoints + ' / ' + m.pointsTarget + ' points', 'fr-muted'));
    monthCard.append(lead);
    const dayHead = node('div', '', 'fr-head fr-daily-head');
    const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(m.today));
    dayHead.append(node('h3', 'Today’s quests'), node('span', date, 'fr-status'));
    monthCard.append(dayHead, node('p', 'Three quests rotate at midnight in your journal time zone.', 'fr-muted'));
    const goalNames = {
      review: ['Review a closed trade', 'An older unreviewed trade counts, too.', 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4'],
      ruleChecks: ['Record a rule check', 'Mark a rule you kept or broke on a closed trade.', 'M5 7l2 2 4-4 M13 7h6 M5 15l2 2 4-4 M13 15h6'],
      note: ['Write a review note', 'Add a new observation or lesson to a closed trade.', 'M4 18l4-1L20 5l-2-2L6 15z M4 21h16'],
      mood: ['Record your trading mood', 'Save how you felt on a closed trade in the Trade Journal.', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 11h.01 M16 11h.01 M8 15c2 2 6 2 8 0'],
    };
    const list = node('ul', '', 'fr-goal-list');
    for (const goal of m.daily) {
      if (!Object.hasOwn(goalNames, goal.key)) continue;
      const [title, hint, path] = goalNames[goal.key];
      const row = node('li', '', 'fr-goal-row'), glyph = node('span', '', 'n-in fr-goal-icon'), body = node('div', '', 'fr-goal-body');
      glyph.append(icon(goal.complete ? 'M5 12l4 4L19 6' : path)); row.classList.toggle('is-complete', goal.complete);
      const headline = node('div', '', 'fr-head');
      headline.append(node('b', title), node('span', goal.complete ? '+1 point earned' : '+1 point', 'fr-status'));
      body.append(headline, node('p', hint, 'fr-muted'), meter(title, goal.current, goal.target));
      row.append(glyph, body); list.append(row);
    }
    monthCard.append(list);
    if (m.daily.some((goal) => !goal.complete)) {
      const journal = node('a', 'Open trade journal', 'btn btn-secondary fr-daily-journal'); journal.href = '/journal'; monthCard.append(journal);
    } else {
      monthCard.append(node('p', 'Today’s quests are complete. Come back tomorrow for a new lineup.', 'fr-muted'));
    }
    if (m.earnedMonths?.length) {
      const details = node('details', '', 'fr-earned-months');
      details.append(node('summary', 'Earned monthly badges'), node('p', m.earnedMonths.map(month => monthName(month, true)).join(' · '), 'fr-muted'));
      const badges = node('a', 'Open badge shelf', 'btn btn-secondary'); badges.href = '/badges'; details.append(badges); monthCard.append(details);
    }
  }

  let requestId = 0, questResetTimer;
  function scheduleQuestReset(resetAt) {
    clearTimeout(questResetTimer);
    const time = Date.parse(resetAt);
    if (!Number.isFinite(time) || signal?.aborted) return;
    questResetTimer = setTimeout(() => {
      if (root.isConnected && !root.hidden && !document.hidden) void load();
    }, Math.max(1000, time - Date.now() + 200));
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !root.hidden && root.isConnected && Date.parse(data.month?.resetAt) <= Date.now()) void load();
  }, {signal});
  signal?.addEventListener('abort', () => clearTimeout(questResetTimer), {once:true});

  async function load() {
    const id = ++requestId;
    let f, b;
    try { [f, b] = await Promise.all([request('/api/streak/friends', 'GET'), request('/api/streak/battles', 'GET')]); } catch { say('Could not load your friends. Reload to try again.'); return; }
    if (signal?.aborted || id !== requestId) return;
    data = f; battles = b.battles;
    scheduleQuestReset(f.month?.resetAt);
    const count = f.friends.filter((x) => x.status === 'pending' && !x.outgoing).length + battles.filter((x) => x.status === 'pending' && !x.outgoing).length;
    pin.textContent = count ? String(count) : ''; pin.hidden = !count;
    paintShared(f, battles);
    if (!panel || !inviteCard.querySelector('.fr-panel')?.contains(document.activeElement)) paintInvite();
    paintBattles(); paintQuests();
    const day = data.month?.today ?? state.today;
    if (root.hidden || momentOpen) return;   // full-screen moments wait until the Friends tab is open
    let shownMoment = false;   // one full-screen moment at a time; the next one appears on the next refresh
    for (const x of f.friends) if (x.status === 'active' && x.mineToday && x.theirsToday && x.shared > 0 && !seen.has('day:' + x.id + ':' + day)) { seen.add('day:' + x.id + ':' + day); overlay({ title: 'Day complete', count: x.shared, friend: x, note: 'You and ' + name(x) + ' both kept your rules today.', strip: weekStrip(x), more: ['Share this streak', () => { const t = 'We are on a ' + x.shared + '-day shared streak on Ledgerline.'; if (navigator.share) navigator.share({ text: t, url: link }).catch(() => {}); else navigator.clipboard?.writeText(t + ' ' + link).then(() => say('Copied.')).catch(() => {}); }] }); shownMoment = true; break; }
    if (!shownMoment) {
      const result = nextBattleMoment(uid, battles);
      if (result) battleResult(result);
    }
  }
  if (params.has('invite')) panel = 'streak';
  return { load, openInvite: () => openPanel('streak', true) };
}
