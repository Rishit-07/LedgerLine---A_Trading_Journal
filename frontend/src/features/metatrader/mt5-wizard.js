import { copyText } from '../../components/button-feedback.js';
import { node, button } from '../../pages/workspace-ui.js';
import { createImportMotion } from './import-motion.js';

// Public allowlist origin baked into LedgerlineMT5.mq5. This is not a credential.
const bridgeOrigin = 'https://ledgerline.ledgerline-team.workers.dev';
const pairFields = {
  needs_plan: 'Live sync requires an active Pro or Mentor plan.',
  rate_limit: 'Too many codes requested. Wait a few minutes and try again.',
  connection_limit: 'All 3 connection slots are in use. Disconnect a terminal, or wait for an unused code to expire.',
  pairing_unavailable: 'MT5 pairing is not available yet. Try again later. Existing connections and report import still work.',
};

function numberedStep(number, title, ...body) {
  const item = node('li', '', 'mt-broker-step');
  const numberBadge = node('span', String(number), 'mt-n n-in');
  numberBadge.setAttribute('aria-hidden', 'true');
  const content = node('div');
  content.append(node('h4', title), ...body);
  item.append(numberBadge, content);
  return item;
}

export function createMt5Wizard({ requestCode, checkNow }) {
  let pairing, links = [], available = true, busy = false, expiryTimer, hintTimer, opened = false;
  let message = '', motionRun;
  const motion = createImportMotion();
  function stopMotion(message) {
    const run = motionRun;
    motionRun = undefined;
    run?.stop(message);
  }
  const heading = node('h3', 'Set up a new MT5 terminal');
  const section = node('section', '', 'n-out mt-broker-card mt-wizard');
  const steps = node('ol', '', 'mt-broker-steps');
  steps.id = 'mt5-pairing-steps';
  steps.hidden = true;
  const connect = button('Connect MT5', () => {
    opened = !opened;
    render();
  });
  connect.classList.replace('btn-secondary', 'btn-primary');
  connect.setAttribute('aria-controls', steps.id);
  const headline = node('div', '', 'mt-card-head');
  headline.append(heading, connect);

  const download = node('a', 'Download MT5 source', 'btn btn-secondary');
  download.href = '/metatrader/LedgerlineMT5.mq5?v=1.01';
  download.download = 'LedgerlineMT5.mq5';
  const install = numberedStep(1, 'Install the bridge',
    node('p', 'In MT5 desktop, go to File → Open Data Folder. Save the download in MQL5/Experts.'),
    node('p', 'In MetaEditor, open LedgerlineMT5.mq5 and press F7 to compile. Back in MT5, open Navigator → Expert Advisors. If LedgerlineMT5 isn’t listed, right-click Expert Advisors and choose Refresh.'),
    download);

  const address = node('code', bridgeOrigin, 'mt-code');
  const copyResult = node('span', '', 'mt-pair-feedback');
  copyResult.setAttribute('role', 'status');
  const copy = button('Copy address', async () => {
    copyResult.textContent = (await copyText(bridgeOrigin, copy)) ? 'Address copied.' : 'Select and copy the address above.';
  });
  const addressRow = node('div', '', 'mt-actions');
  addressRow.append(address, copy, copyResult);
  const allow = numberedStep(2, 'Allow LedgerLine once',
    node('p', 'In MT5, go to Tools → Options → Expert Advisors. Turn on “Allow WebRequest for listed URL,” add only this address for LedgerLine, then select OK.'),
    node('p', 'You can leave the global Algo Trading and other permission settings as they are for your other Expert Advisors.'),
    addressRow);

  const code = node('code', '', 'mt-pair-code');
  code.setAttribute('aria-label', 'One-time pairing code');
  code.hidden = true;
  const regenerate = button('Generate code', () => { void issue(); });
  const codeRow = node('div', '', 'mt-actions');
  codeRow.append(code, regenerate);
  const instruction = node('p', '');
  const checks = node('ul', '', 'mt-pair-checks');
  const connected = node('li'), imported = node('li');
  checks.append(connected, imported);
  checks.hidden = true;
  checks.setAttribute('aria-label', 'Sync progress');
  checks.setAttribute('aria-live', 'polite');
  const error = node('p', '', 'mt-pair-feedback');
  error.setAttribute('role', 'status');
  const check = button('Check now', async () => {
    check.disabled = true;
    try { await checkNow(); }
    catch { message = 'Could not check MT5 right now. Try again.'; }
    finally { check.disabled = false; render(); }
  });
  check.hidden = true;
  const troubleshoot = node('details', '', 'mt-faq mt-wizard-help');
  const checksList = node('ul');
  for (const hint of [
    'Keep MT5 desktop open and signed in. Confirm LedgerlineMT5 is attached to a chart and check the Experts tab at the bottom of MT5.',
    'Reopen Tools → Options → Expert Advisors. Check that Allow WebRequest for listed URL is ticked and the LedgerLine address is listed.',
    'In the bridge’s Inputs tab, check PairingCode. If it expired or was already used, generate a new one.',
    'Look at the Experts tab for a connection message. Keep the bridge’s individual trading permission off; you do not have to change the global Algo Trading button.',
    'The first sync reads your whole account history for fully closed positions, so older trades come in too. A missing stop does not block import.',
  ]) checksList.append(node('li', hint));
  troubleshoot.append(node('summary', 'Not connecting?'), checksList);
  const permissions = node('p', 'In the LedgerlineMT5 setup window, open Common. Leave “Allow Algo Trading,” “Allow modification of Signals settings,” and “Allow DLL imports” off for this bridge if shown. If a checkbox isn’t shown, skip it. This is a read-only bridge.');
  const verify = node('p', 'After selecting OK, leave the chart and MT5 open. Come back here and select Check now. “Terminal connected” confirms pairing; “First trade imported” appears separately when an eligible closed position syncs.');
  const pair = numberedStep(3, 'Pair this terminal', codeRow, motion.element, instruction, permissions, verify, error, checks, check, troubleshoot);
  steps.append(install, allow, pair);
  const unavailable = node('p', 'MT5 pairing is not available yet. Report import and existing connections still work.', 'mt-note');
  unavailable.hidden = true;
  section.append(headline, node('p', 'Live sync is for Pro and Mentor. Use MT5 desktop where MetaEditor is available, and keep MT5 signed in. Mobile and web MT5 cannot run this bridge; use report import instead. The bridge reads closed trades and never needs your broker password.'), unavailable, steps);

  function text(el, value) { if (el.textContent !== value) el.textContent = value; }
  const matched = () => pairing && links.find(link => link.id === pairing.pairingId);
  const waiting = () => Boolean(pairing && !matched() && Date.parse(pairing.expiresAt) > Date.now());
  function render() {
    const link = matched();
    if (link?.lastSeenAt) clearTimeout(hintTimer);
    const hasCode = waiting();
    const expired = Boolean(pairing && !link && !hasCode);
    if ((link || expired) && pairing?.code) pairing.code = '';
    if (expired && troubleshoot.dataset.expiryShown !== 'true') {
      troubleshoot.open = true;
      troubleshoot.dataset.expiryShown = 'true';
    }
    steps.hidden = !available || !opened;
    connect.hidden = !available;
    unavailable.hidden = available;
    connect.setAttribute('aria-expanded', String(available && opened));
    text(connect, opened ? 'Hide setup' : 'Connect MT5');
    code.hidden = !hasCode;
    text(code, hasCode ? pairing.code : '');
    regenerate.hidden = Boolean(link) || hasCode;
    regenerate.disabled = busy || hasCode;
    text(regenerate, busy ? 'Getting a code…' : expired ? 'Get a new code' : 'Generate code');
    const expires = hasCode ? new Date(pairing.expiresAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) : '';
    text(instruction, link ? 'This pairing code has been used.'
      : expired ? 'This code expired. Get a new one to continue.'
      : hasCode ? 'In Navigator → Expert Advisors, attach LedgerlineMT5 to a chart. In Inputs, paste this code into PairingCode and select OK. It expires at ' + expires + '.'
      : 'After compiling the bridge and allowing the address, generate a code. It works once and expires in 10 minutes.');
    text(error, message);
    checks.hidden = !pairing;
    const recentlySeen = link?.lastSeenAt && Date.now() - Date.parse(link.lastSeenAt) < 600_000;
    if (recentlySeen && motionRun) {
      // Redeeming a code creates the matched link; lastSeenAt is written only after ingested terminal check-in.
      const run = motionRun;
      motionRun = undefined;
      clearTimeout(expiryTimer);
      run.success({ title:'MT5 connected', detail:'Your terminal checked in with LedgerLine.', label:'CONNECTION RECEIPT' });
    } else if (expired) stopMotion('Pairing code expired.');
    text(connected, recentlySeen ? 'Terminal connected'
      : link?.lastSeenAt ? 'Terminal not seen recently'
      : link ? 'Paired. Waiting for terminal check-in'
      : expired ? 'Terminal not connected'
      : 'Waiting for terminal check-in');
    text(imported, link?.firstTradeImportedAt ? 'First trade imported' : 'First trade not imported yet');
    connected.dataset.complete = String(Boolean(recentlySeen));
    imported.dataset.complete = String(Boolean(link?.firstTradeImportedAt));
    check.hidden = !pairing;
  }

  async function issue() {
    if (busy || !available || waiting() || matched()) return;
    busy = true;
    message = '';
    motionRun = motion.begin({ label:'Awaiting terminal', title:'MetaTrader 5', trigger:regenerate, stream:false });
    render();
    try {
      const next = await requestCode();
      if (!available || !section.isConnected) { stopMotion(); return; }
      if (!next?.code || !next?.pairingId || !(Date.parse(next.expiresAt) > Date.now())) {
        throw new Error('Could not get a valid pairing code.');
      }
      pairing = next;
      delete troubleshoot.dataset.expiryShown;
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => {
        if (section.isConnected && !matched()?.lastSeenAt) troubleshoot.open = true;
      }, 24_000);
      clearTimeout(expiryTimer);
      expiryTimer = setTimeout(render, Date.parse(next.expiresAt) - Date.now() + 50);
    } catch (err) {
      message = Object.hasOwn(pairFields, err?.reason) ? pairFields[err.reason] : err?.message ?? 'Could not get a code. Try again.';
      stopMotion();
    } finally {
      busy = false;
      render();
    }
  }
  render();
  return {
    element: section,
    waiting,
    update(nextLinks, enabled) {
      if (!enabled) {
        stopMotion();
        pairing = undefined;
        opened = false;
        clearTimeout(expiryTimer);
        clearTimeout(hintTimer);
      }
      links = nextLinks;
      available = enabled;
      render();
    },
    disconnected(id) {
      if (pairing?.pairingId === id) {
        stopMotion('Terminal disconnected.');
        pairing = undefined;
        clearTimeout(expiryTimer);
        clearTimeout(hintTimer);
        render();
      }
    },
  };
}
