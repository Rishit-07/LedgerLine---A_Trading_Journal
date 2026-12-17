import { motionIcon } from './microinteractions.js';

/* Small icons on common buttons, chosen from the label. Existing icons are left alone.
   Shared utilities may use icon-only styling; the original button text remains its accessible name. */
const ICONS = {
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
  share: 'M12 15V4 M7 8l5-5 5 5 M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5',
  plus: 'M12 5v14 M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12 M18 6L6 18',
  trash: 'M5 7h14 M10 7V4h4v3 M7 7l1 13h8l1-13',
  edit: 'M4 20l1-4L16 5l3 3L8 19z',
  back: 'M19 12H5 M11 6l-6 6 6 6',
  next: 'M5 12h14 M13 6l6 6-6 6',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7',
  copy: 'M9 9h10v11H9z M5 15V4h10',
  out: 'M10 4H5v16h5 M15 8l4 4-4 4 M19 12H9',
  sliders: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 4v6m4 4v6',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 4v4 M16 4v4',
  undo: 'M9 5l-5 5 5 5 M4 10h10a5 5 0 0 1 0 10h-3',
  invite: 'M10 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M3 20c0-4 3-6 7-6 1.4 0 2.8.3 4 1 M18 11v8 M14 15h8',
  users: 'M10 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M3 20c0-4 3-6 7-6s7 2 7 6 M17 5a3 3 0 0 1 0 6 M19 14c2 1 3 3 3 6',
  reply: 'M20 11.5a7.9 7.9 0 0 1-8 7.7 8.7 8.7 0 0 1-3.5-.8L4 20l1.1-4.2A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 16 0z',
  send: 'M3 4l18 8-18 8 3-8-3-8z M6 12h15',
  camera: 'M4 7h4l2-3h4l2 3h4v13H4z M12 9a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-4 4 5 M15 8h.01',
  video: 'M4 5h16v14H4z M10 9l5 3-5 3z',
  file: 'M6 3h8l4 4v14H6z M14 3v5h4 M9 13h6 M9 16h6',
  heart: 'M12 20l-7-7a4.5 4.5 0 1 1 7-5 4.5 4.5 0 1 1 7 5z',
  collapse: 'M5 12h14',
  expand: 'M5 12h14M12 5v14',
  search: 'M10 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12z M14.5 14.5L20 20',
  trophy: 'M7 4h10v5a5 5 0 0 1-10 0z M7 6H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4 M12 14v6 M8 20h8',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  compass: 'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18z M16 8l-2.4 5.6L8 16l2.4-5.6z',
  link: 'M10 13.5l4-4 M8.5 11l-3 3a3.5 3.5 0 1 0 5 5l3-3 M10.5 8l3-3a3.5 3.5 0 1 1 5 5l-3 3',
  clock: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16z M12 8v4l3 2',
  ban: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16z M6.5 6.5l11 11',
  bookmark: 'M6 4h12v16l-6-4-6 4z',
  trend: 'M4 17l6-6 4 4 6-8m-5 0h5v5',
  user: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M5 20c0-4 3-6 7-6s7 2 7 6',
};
// A small vocabulary for common commands. Navigation, tiers, presets, and generic "open"/"view" links stay quiet.
const RULES = [
  [/^invite$/i, 'invite'],
  [/^(download|export)(?:\b|$)|^save image$/i, 'download'],
  [/^share(?:\b|$)/i, 'share'],
  [/^(add|new|create)(?:\b|$)|^log (?:a |your )?trade$/i, 'plus'],
  [/^(save|confirm|apply)(?:\b|$)|^done$/i, 'check'],
  [/^(cancel|close)$/i, 'close'],
  [/^(delete|remove)(?:\b|$)/i, 'trash'],
  [/^(edit|rename)(?:\b|$)/i, 'edit'],
  [/^next$/i, 'next'],
  [/^(?:retry|try again|refresh(?: connections| messages and attachments)?|reload)$/i, 'refresh'],
  [/^copy(?:\b|$)/i, 'copy'],
  [/^search$/i, 'search'],
  [/^undo(?:\b|$)/i, 'undo'],
  [/^(sign out|log out)$/i, 'out'],
  [/^(sign in|log in)$/i, 'user'],
];
// Supplement the shared vocabulary inside Clubs without decorating unrelated Workspace navigation.
const CLUB_RULES = [
  [/^(view members|view my clubs)$/i, 'users'],
  [/^(view profile)$/i, 'user'],
  [/^(join|join club|follow)$/i, 'invite'],
  [/^(request pending|latest)$/i, 'clock'],
  [/^(request to join|post(?: challenge| reply)?|publish (?:post|blog)|ask community)$/i, 'send'],
  [/^(joined|following|accept|approve|mark complete|unban(?: member)?)$/i, 'check'],
  [/^(decline|reject)$/i, 'close'],
  [/^(ban(?: member)?)$/i, 'ban'],
  [/^(leave club)$/i, 'out'],
  [/^(start a discussion|join discussion|reply|unanswered|[\d,]+ repl(?:y|ies))$/i, 'reply'],
  [/^(like|unlike)(?: · [\d,]+)?$/i, 'heart'],
  [/^collapse$/i, 'collapse'],
  [/^expand$/i, 'expand'],
  [/^start a post(?:, write a blog, or ask a question…)?$/i, 'edit'],
  [/^(add|show) (?:image|photo)$/i, 'image'],
  [/^(add|load) video$/i, 'video'],
  [/^(add pdf|open post|read more|read article)$/i, 'file'],
  [/^(continue|view club|open club|load more (?:posts|replies))$/i, 'next'],
  [/^all clubs$/i, 'back'],
  [/^(browse clubs|discover clubs)$/i, 'search'],
  [/^open leaderboard$/i, 'trophy'],
  [/^(all posts|view all posts|club posts|general feed)$/i, 'list'],
  [/^popular$/i, 'trend'],
  [/^saved$/i, 'bookmark'],
  [/^retry loading countries$/i, 'refresh'],
];
const BACK_LABEL = /^(?:back|go back|previous|(?:back|return) (?:to|from) .+)$/i;
const lastGlyph = new WeakMap();
const NS = 'http://www.w3.org/2000/svg';

const utilityActions = /^(?:copy link|refresh(?: connections| messages and attachments)?|search|share(?: badge| streak| card)?|download(?: csv| pdf)?|export(?: csv)?)$/i;
const unsafeCompactLabel = /^(?:cancel|delete|remove|clear|discard|confirm|save|send|sign (?:in|out)|pay|buy|upgrade|refund|publish|submit|approve|reject|reset|disconnect|continue)(?:\b|$)/i;

function compactUtility(button, label, icon, skip) {
  if (skip || !icon || !button.matches('.btn:is(.btn-secondary, .btn-ghost)') ||
      button.matches('.btn-primary, .btn-danger, [aria-pressed], [aria-expanded], [aria-haspopup], [role]')) return false;
  const headerClose = icon === 'close' && /^close$/i.test(label) &&
    button.closest('dialog') && button.closest('header, .dash-dialog-header, .club-dialog-head');
  // Do not remove the wording of a form submission, even when CSS makes it secondary.
  if (button.tagName === 'BUTTON' && button.form && button.type === 'submit' &&
      !(headerClose && button.form.method === 'dialog')) return false;
  if (headerClose) return true;
  const rowEdit = icon === 'edit' && /^edit$/i.test(label) && button.closest('tr, [role="row"]');
  const optedIn = button.hasAttribute('data-compact-icon') && !unsafeCompactLabel.test(label);
  if (!rowEdit && !utilityActions.test(label) && !optedIn) return false;
  // Adjacent distinct downloads or share actions need their words to differentiate them.
  const siblings = button.parentElement ? [...button.parentElement.children] : [];
  return !siblings.some(other => other !== button && other.matches('.btn:is(.btn-secondary, .btn-ghost)') &&
    RULES.find(([pattern]) => pattern.test(other.textContent.trim()))?.[1] === icon);
}

function syncCompactLabel(button, compact) {
  const wrapper = button.querySelector(':scope > [data-compact-label]');
  button.toggleAttribute('data-compact-utility', compact);
  if (!compact) {
    wrapper?.replaceWith(...wrapper.childNodes);
  } else if (!wrapper) {
    // Keep existing text nodes and their accessible name; do not change button.textContent.
    const label = document.createElement('span');
    label.dataset.compactLabel = '';
    label.append(...[...button.childNodes].filter(node => node.nodeType === 3));
    button.append(label);
  }
}

function decorate(button) {
  const oldIcon = button.querySelector(':scope > [data-auto-glyph]');
  const label = button.textContent.trim();
  const explicit = button.dataset.buttonIcon;
  const skip = button.matches('.btn-icon, [data-no-icon], [role="tab"]') ||
    button.querySelector('svg:not([data-auto-glyph]), img, i, canvas');
  let implicit;
  if (!skip && label && button.closest('.clubs-hub')) {
    implicit = button.closest('[data-club-home-mine], [data-club-home-discover]')
      ? 'next' : CLUB_RULES.find(([pattern]) => pattern.test(label))?.[1];
  }
  const icon = !skip && label && (Object.hasOwn(ICONS, explicit) ? explicit : (BACK_LABEL.test(label) && 'back') || implicit ||
    (label.length <= 28 && RULES.find(([pattern]) => pattern.test(label))?.[1]));

  const plainLabel = [...button.children].every(child => child.matches('[data-auto-glyph], [data-compact-label]'));
  syncCompactLabel(button, plainLabel && compactUtility(button, label, icon, skip));
  if (oldIcon && icon === oldIcon.dataset.autoGlyph) return;
  oldIcon?.remove();
  if (!icon) return;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'btn-glyph');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.dataset.autoGlyph = icon;
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[icon]);
  svg.append(path);
  button.prepend(svg);
  const previous = lastGlyph.get(button);
  lastGlyph.set(button, icon);
  if (previous && icon !== previous) motionIcon(svg, ICONS[previous]);
}

export function initButtonIcons() {
  const selector = 'button.btn, a.btn, button[data-button-icon], a[data-button-icon]';
  const pending = new Set();
  const queue = (host) => {
    pending.add(host);
    // When text or buttons in a local toolbar change, reassess adjacent utilities.
    if (host.parentElement) for (const sibling of host.parentElement.children) {
      if (sibling !== host && sibling.matches(selector) && (sibling.hasAttribute('data-compact-utility') ||
          sibling.hasAttribute('data-compact-icon') || utilityActions.test(sibling.textContent.trim()))) pending.add(sibling);
    }
  };
  const collect = (root) => {
    if (root.nodeType !== 1 || root.matches('[data-auto-glyph]')) return;
    const host = root.closest(selector);
    if (host) queue(host);
    for (const button of root.querySelectorAll(selector)) pending.add(button);
  };
  const flush = () => {
    for (const button of pending) if (button.isConnected) decorate(button);
    pending.clear();
  };
  let queued = false;
  new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const host = target?.closest(selector);
      if (host) queue(host);
      if (record.type === 'childList' && !host) {
        for (const child of target?.children ?? []) if (child.matches(selector)) queue(child);
      }
      for (const node of record.addedNodes) collect(node);
    }
    if (queued || !pending.size) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; flush(); });
  }).observe(document.body, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['data-button-icon', 'data-compact-icon', 'data-no-icon', 'role', 'type', 'aria-pressed', 'aria-expanded', 'aria-haspopup'],
  });
  const placeHint = (event) => {
    const button = event.target.closest?.('[data-compact-utility]');
    if (!button) return;
    const box = button.getBoundingClientRect();
    button.dataset.compactHintSide = box.left + box.width / 2 < innerWidth / 2 ? 'left' : 'right';
    button.toggleAttribute('data-compact-hint-above', innerHeight - box.bottom < 76 && box.top > 76);
    button.removeAttribute('data-compact-hint-dismissed');
  };
  document.addEventListener('focusin', placeHint);
  document.addEventListener('pointerover', placeHint);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    for (const button of document.querySelectorAll('[data-compact-utility]:is(:hover, :focus-visible)')) {
      button.toggleAttribute('data-compact-hint-dismissed', true);
    }
  });
  collect(document.body);
  flush();
}
