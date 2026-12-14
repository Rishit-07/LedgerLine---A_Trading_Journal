import {playHaptic} from '../../haptics.js';
import { playUiSound } from '../../ui-sounds.js';
import './import-motion.css';

const make = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const palette = ['#ffd29c','#ed93a4','#dca1e8','#afa6ff','#93d6ff','#9de2cc','#e9eba9'];
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => 1 - (1 - clamp(x)) ** 2;
const liftEnd = 365, tearStart = 420, streamEnd = 2010;
export const importScreenTempo = 1.95;

export function statementFrame(ms) {
  const lift = ease(ms/liftEnd);
  const tear = clamp((ms-tearStart)/780);
  const pull = tear ** 1.26;
  return { rise: 21-29*lift+30*pull, roll: -5+3*lift+9*pull,
    yaw: -10+12*pull, scale: .94+.06*lift-.11*pull, tear };
}

// Keep the preview small and private to this import. No IDs, account numbers, notes or tokens.
export function statementRows(rows = []) {
  return (Array.isArray(rows) ? rows : []).filter(row => row && typeof row.symbol === 'string' && row.symbol.trim()).slice(0, 5).map(row => {
    const at = Date.parse(row.closedAt ?? row.openedAt ?? row.occurredAt);
    return {
      symbol: row.symbol.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 24),
      side: row.side === 'long' || row.side === 'buy' ? 'Buy' : row.side === 'short' || row.side === 'sell' ? 'Sell' : '',
      at: Number.isFinite(at) ? date.format(at) : '',
    };
  });
}

export function importProgress(done, total) {
  return Number.isSafeInteger(done) && Number.isSafeInteger(total) && total > 0 && done >= 0 && done <= total
    ? { label: done + '/' + total, share: done / total } : null;
}

function tap(button) {
  if (!button?.animate) return;
  const timing = { duration: 300, easing: 'cubic-bezier(.2,.75,.25,1)' };
  button.animate([{ scale: 1 }, { scale: .96, offset: .27 }, { scale: 1 }], timing);
  const rect = button.getBoundingClientRect();
  const mark = make('span', 'ti-tap');
  mark.setAttribute('aria-hidden', 'true');
  // The indicator stays in the same dialog/stacking context as the pressed button.
  button.classList.add('ti-tap-anchor');
  button.append(mark);
  const clean = () => {mark.remove(); if(!button.querySelector('.ti-tap'))button.classList.remove('ti-tap-anchor');};
  mark.animate([{ scale: .18, opacity: 0 }, { scale: .55, opacity: .8, offset: .24 }, { scale: 1, opacity: 0 }],
    { ...timing, duration: Math.min(390, 270 + rect.width * .4) }).finished.then(clean, clean);
}

const noise = n => { const k = Math.sin(n * 113.71 + 2.41) * 43758.54; return k - Math.floor(k); };
function playStream(canvas, paper, element, tempo) {
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return;
  const stage = paper.parentElement;
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  ctx.scale(canvas.width / w, canvas.height / h);
  const center = w / 2, slotY = h - 51;
  let frame, stopped = false;
  const start = performance.now();
  const render = now => {
    if (stopped || !element.isConnected || element.hidden || document.hidden) return;
    const time = (now - start) / tempo;
    const frameState = statementFrame(time);
    paper.style.setProperty('--ti-left', (108 - frameState.tear * 117) + '%');
    paper.style.setProperty('--ti-rise', frameState.rise + 'px');
    paper.style.setProperty('--ti-roll', frameState.roll + 'deg');
    paper.style.setProperty('--ti-yaw', frameState.yaw + 'deg');
    paper.style.setProperty('--ti-scale', String(frameState.scale));
    const paperHeight=paper.offsetHeight, paperWidth=paper.offsetWidth, paperTop=paper.offsetTop;
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    for (let i = 0; i < 240; i++) {
      const seed = noise(i), row = noise(i + 772);
      const delay = tearStart + (1-row)*780 + 30*noise(i+90);
      const q = (time-delay)/(350 + 390*noise(i+321));
      if (q <= 0 || q >= 1) continue;
      const trail = .17 + .36*noise(i+423);
      // Each strand leaves the card at its pose when that part breaks off.
      const origin = statementFrame(delay);
      const sx = (seed-.5)*paperWidth*origin.scale - (row-.5)*paperHeight*Math.sin(origin.roll*Math.PI/180);
      const sy = paperTop + origin.rise + row*paperHeight*origin.scale;
      const position = u => [
        center + sx*(1-u)**1.22 + Math.sin(u*6.1+seed*17)*Math.sin(u*Math.PI)*12,
        sy + (slotY-sy)*u**1.2,
      ];
      const fade = Math.min(1,q*12) * clamp((1-q)*6) * (.23+noise(i+67)*.71);
      ctx.strokeStyle = palette[Math.floor(noise(i+259)*palette.length)];
      ctx.lineWidth = i % 7 ? .62 : 1.2;
      for (let k = 3; k >= 0; k--) {
        const a = position(clamp(q - k*trail/4)), b = position(clamp(q - (k+1)*trail/4));
        ctx.globalAlpha = fade * (1-k*.22);
        ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (time < streamEnd) frame = requestAnimationFrame(render);
    else ctx.clearRect(0, 0, w, h);
  };
  frame = requestAnimationFrame(render);
  return () => {
    stopped = true; cancelAnimationFrame(frame);
    ctx.clearRect(0, 0, w, h);
    for(const key of ['--ti-left','--ti-rise','--ti-roll','--ti-yaw','--ti-scale'])paper.style.removeProperty(key);
  };
}

export function createImportMotion({ announce = true, screen = false } = {}) {
  const tempo = screen ? importScreenTempo : 1;
  const element = make(screen ? 'dialog' : 'div', screen ? 'ti-motion ti-screen' : 'ti-motion');
  element.hidden = true;
  let heading, close, focusBack;
  if (screen) {
    element.setAttribute('aria-label', 'Trade import');
    const head = make('header', 'ti-screen-head');
    const headerText = make('div');
    headerText.append(make('small', 'ti-screen-kicker', 'LEDGERLINE'), heading = make('h2', '', 'Import trades'));
    close = make('button', 'btn btn-secondary', 'Back to import');
    close.type = 'button';
    close.setAttribute('data-no-icon','');
    close.addEventListener('click', () => element.close());
    head.append(headerText, close);
    element.append(head);
    element.addEventListener('close', () => {
      if (element.open || element.hidden) return;
      const target = focusBack;
      reset();
      if (target?.isConnected && !target.disabled) target.focus({preventScroll:true});
    });
  }
  const stage = make('div', 'ti-stage');
  const paper = make('div', 'ti-paper');
  const canvas = make('canvas', 'ti-strands');
  const glow = make('div','ti-glow');
  const slot = make('div','ti-slot');
  const pill = make('div', 'ti-pill');
  const ring = make('span','ti-ring');
  const labelNode = make('span');
  const statusCount = make('span','ti-counter');
  const ticket = make('div','ti-receipt');
  const status = make('p','ti-status');
  if (announce || screen) status.setAttribute('role','status');
  else status.hidden = true;
  pill.setAttribute('aria-hidden','true');
  for (const n of [canvas,glow,slot]) n.setAttribute('aria-hidden','true');
  pill.append(ring,labelNode,statusCount);
  stage.append(paper,canvas,glow,slot,pill,ticket);
  element.append(stage,status);
  let revision = 0, timer, dispose;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function reset() {
    revision++;
    clearTimeout(timer);
    dispose?.();
    dispose = undefined;
    element.hidden = true;
    if (screen && element.open) element.close();
    focusBack = undefined;
    delete element.dataset.phase;
    delete element.dataset.flow;
    delete element.dataset.mode;
    paper.replaceChildren();
    ticket.replaceChildren();
    status.textContent = '';
  }
  function begin({ label = 'Importing trades', title = 'Trade statement', rows, trigger, stream = true } = {}) {
    reset();
    const token = revision, active = () => token === revision && element.isConnected && (!screen || element.open);
    const current = () => token === revision;
    let settled = false;
    let reveal;
    let started = performance.now();
    function setRows(records) {
      if (!current() || settled) return;
      paper.replaceChildren(make('small','ti-wordmark','LEDGERLINE'),make('strong','ti-doc-title',title));
      const sample = statementRows(records);
      if (sample.length) {
        const list = make('ul','ti-doc-rows');
        list.setAttribute('aria-label','Sample from the current import');
        for (const {symbol,side,at} of sample) {
          const item=make('li');
          item.append(make('b','',symbol),make('span','',side),make('small','',at));
          list.append(item);
        }
        paper.append(list);
      } else if (!stream) paper.append(make('small','ti-doc-sub','Terminal handshake'));
    }
    setRows(rows);
    element.hidden = false;
    element.dataset.phase = 'busy';
    if(stream)element.dataset.flow = 'true';
    else element.dataset.mode = 'connection';
    labelNode.textContent = label;
    statusCount.textContent = '';
    ring.style.removeProperty('--ti-progress');
    status.textContent = label;
    if (trigger && stream && !screen) {
      reveal = setTimeout(() => {
        if (!active() || element.hidden || !element.getClientRects().length || document.hidden) return;
        element.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduced()?'instant':'smooth'});
      }, reduced() ? 0 : 145);
    }
    if (!reduced() && !document.hidden) {
      try { tap(trigger); } catch { /* visual fallback */ }
    }
    if (screen && element.isConnected) {
      focusBack = trigger;
      heading.textContent = 'Import trades';
      close.textContent = 'Back to import';
      // The dialog is separate even when launched from the CSV picker dialog.
      element.showModal();
    }
    started = performance.now();
    if (!reduced() && !document.hidden && stream && active()) {
      try { dispose = playStream(canvas,paper,element,tempo); } catch { /* visual fallback */ }
    }
    function update(done,total,nextLabel = label) {
      if (!active() || settled) return;
      labelNode.textContent = nextLabel;
      const result = importProgress(done,total);
      statusCount.textContent = result?.label ?? '';
      if (result) ring.style.setProperty('--ti-progress', result.share*360 + 'deg');
      else ring.style.removeProperty('--ti-progress');
      if (status.textContent !== nextLabel) status.textContent = nextLabel;
    }
    function success({ title = 'Trades imported', detail = 'Added to your journal', count, unit = count === 1 ? 'TRADE' : 'TRADES', label = 'IMPORT RECEIPT' } = {}) {
      if (!active() || settled) return;
      settled = true;
      const copy = make('div','ti-receipt-copy');
      copy.append(make('small','',label),make('strong','',title));
      if (detail) copy.append(make('span','',detail));
      const stub = make('div','ti-stub');
      stub.append(make('span','ti-check','✓'));
      stub.firstElementChild.setAttribute('aria-hidden','true');
      if (Number.isSafeInteger(count) && count >= 0) {
        stub.append(make('b','',new Intl.NumberFormat().format(count)), make('small','',unit));
      }
      ticket.replaceChildren(copy,stub);
      if (screen) labelNode.textContent = 'Import complete';
      if (announce || screen) status.textContent = [title, Number.isSafeInteger(count) ? count + ' ' + unit.toLowerCase() : '', detail].filter(Boolean).join('. ');
      function settle() {
        if (!active()) return;
        dispose?.();
        dispose = undefined;
        element.dataset.phase = 'done';
        if (screen || !element.closest('[hidden],details:not([open])')) {
          if (label === 'CONNECTION RECEIPT') void playUiSound('success');
          else { playHaptic('importDone'); void playUiSound('importDone'); }
        }
        if (screen) { heading.textContent = title; close.textContent = 'Done'; }
      }
      // Completion is known now. The flourish is visual only and never blocks the controls.
      let remaining = stream && dispose && !reduced() && !document.hidden ? streamEnd * tempo - (performance.now()-started) : 0;
      if(!stream && !reduced() && !document.hidden && !element.closest('[hidden]') && !element.closest('details:not([open])')){
        delete element.dataset.mode;
        element.dataset.flow = 'true';
        labelNode.textContent=title;
        try { dispose = playStream(canvas,paper,element,tempo); } catch { /* visual fallback */ }
        if(dispose)remaining=streamEnd;
      }
      if (remaining > 0) timer = setTimeout(settle,remaining);
      else settle();
    }
    function stop(message) {
      if (!current()) return;
      clearTimeout(reveal);
      if (screen && active()) {
        settled = true;
        clearTimeout(timer);
        dispose?.(); dispose = undefined;
        delete element.dataset.flow;
        element.dataset.phase = 'note';
        heading.textContent = 'Import result';
        status.textContent = message || 'No new trades were added.';
        close.textContent = 'Done';
        return;
      }
      reset();
      if (!message || !element.isConnected || screen) return;
      element.hidden = false;
      element.dataset.phase = 'note';
      status.textContent = message;
    }
    return { update, setRows, success, stop };
  }
  return { element, begin, reset };
}
