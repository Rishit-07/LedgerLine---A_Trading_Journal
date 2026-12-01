import { node } from '../../pages/workspace-ui.js';
import { communityAvatar } from '../../pages/profile-picture.js';
import { onNotifications, setUnread } from './store.js';
import { toast } from './toast.js';
import { buildSettings } from './settings.js';
import { buildNewsletter } from '../newsletter/tab.js';
import { dotState, swapPanels, enterRows, flashText, pressFeel, removeRow, ringBell, slideInRow } from './motion.js';
import './notifications.css';

const path = '/api/notifications';
const FILTERS = [['all', 'All'], ['unread', 'Unread'], ['0', 'Journal and streaks'], ['1', 'Spaces'], ['2', 'Community'], ['3', 'Rewards'], ['4', 'Account']];
const KINDS = [['ST', 'Streaks and reminders', 'Only when a streak could end.'], ['SP', 'Spaces and mentors', 'From people you chose to join.'], ['CM', 'Community', 'Follows, battles, replies.'], ['RW', 'Rewards', 'Unlocks and rewards to pick.'], ['AC', 'Account', 'Billing and sign-in safety.']];

function ago(value) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value)) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + ' h ago';
  const days = Math.round(hours / 24);
  if (days < 7) return days + ' d ago';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
const html = (tag, className, text) => node(tag, text ?? '', className);

export const notificationsPage = {
  title: 'Notifications',
  description: 'What needs you, and how you hear about it.',
  endpoint: path,
  content: '<div class="notif-tabs" role="tablist" aria-label="Notifications" data-tabs></div><div data-panel="inbox"><div class="notif-grid"><section class="n-out ws-card notif-inbox" data-inbox aria-labelledby="notif-title"></section><aside class="n-out ws-card notif-kinds" data-kinds></aside></div></div><section class="n-out ws-card notif-set" data-panel="settings" hidden></section><section class="notif-set" data-panel="newsletter" hidden></section>',
  bind(page, { data, request }) {
    const inbox = page.querySelector('[data-inbox]');
    const panels = { inbox: page.querySelector('[data-panel=inbox]'), settings: page.querySelector('[data-panel=settings]'), newsletter: page.querySelector('[data-panel=newsletter]') };
    const loaded = new Set();
    const builders = { settings: buildSettings, newsletter: buildNewsletter };
    const tabs = page.querySelector('[data-tabs]');
    const tabButtons = {};
    let current = 'inbox';
    panels.settings.hidden = true; panels.newsletter.hidden = true;
    const show = async (name) => {
      const other = current;
      if (current === name) return;
      if (builders[name] && !loaded.has(name)) {
        loaded.add(name);
        try { await builders[name](panels[name], { request }); } catch { loaded.delete(name); toast('Could not do that. Try again.'); return; }
      }
      current = name;
      for (const [key, button] of Object.entries(tabButtons)) { button.setAttribute('aria-selected', String(key === name)); button.tabIndex = key === name ? 0 : -1; }
      swapPanels(panels[other], panels[name]);
      history.replaceState(null, '', name === 'inbox' ? location.pathname : '#' + name);
    };
    for (const [key, label] of [['inbox', 'Inbox'], ['settings', 'Settings'], ['newsletter', 'Newsletter']]) {
      const button = html('button', 'btn btn-secondary', label); button.type = 'button'; button.setAttribute('role', 'tab');
      button.addEventListener('click', () => show(key));
      tabButtons[key] = button; tabs.append(button);
    }
    tabs.addEventListener('keydown', (event) => { if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { const keys = Object.keys(tabButtons); const at = keys.findIndex((k) => tabButtons[k] === document.activeElement); const next = keys[(at + (event.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]; tabButtons[next].focus(); void show(next); } });
    const side = page.querySelector('[data-kinds]');
    let filter = 'all';
    let next = null;
    let loading = false;
    let rows = [];
    const actors = new Map(Object.entries(data.actors ?? {}));

    side.append(html('h2', '', 'What shows up here'), html('p', 'notif-sub', 'Only things you can act on.'));
    for (const [code, title, text] of KINDS) {
      const item = html('div', 'notif-kind');
      const box = html('div', 'n-in notif-icon', code);
      const copy = html('div');
      copy.append(html('strong', '', title), html('p', '', text));
      item.append(box, copy);
      side.append(item);
    }
    side.append(html('p', 'notif-note', 'Notifications never mention profit or loss amounts, and never carry trade tips. Messages are kept 90 days.'));

    const head = html('div', 'notif-head');
    const titles = html('div');
    const title = html('h2', '', 'Inbox'); title.id = 'notif-title';
    const sub = html('p', 'notif-sub');
    titles.append(title, sub);
    const filterBtn = html('button', 'notif-filter-btn'); filterBtn.type = 'button';
    filterBtn.setAttribute('aria-label', 'Filter notifications'); filterBtn.setAttribute('aria-expanded', 'false'); filterBtn.setAttribute('aria-controls', 'notif-chips');
    filterBtn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9 M17 7h3 M4 17h3 M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg><span class="notif-filter-on" hidden></span>';
    head.append(titles, filterBtn);
    const bar = html('div', 'notif-bar');
    const allBtn = html('button', 'btn btn-secondary notif-all', 'Mark all read'); allBtn.type = 'button';
    const clearBtn = html('button', 'btn btn-ghost notif-clear', 'Delete read'); clearBtn.type = 'button';
    bar.append(allBtn, clearBtn);
    const offline = html('p', 'notif-offline', 'You are offline. Showing what was loaded.'); offline.setAttribute('role', 'status'); offline.hidden = navigator.onLine;
    const chips = html('div', 'notif-chips'); chips.id = 'notif-chips'; chips.hidden = true; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Filter notifications');
    const list = html('div', 'notif-list'); list.setAttribute('aria-live', 'polite');
    const empty = html('div', 'n-in notif-empty'); empty.hidden = true;
    empty.append('You are all caught up. Nothing new here.', html('small', '', 'Quiet days are normal. Log, review, rest.'));
    const sentinel = html('div', 'notif-sentinel'); sentinel.hidden = true;
    inbox.append(head, bar, offline, chips, list, empty, sentinel);

    addEventListener('online', () => { offline.hidden = true; });
    addEventListener('offline', () => { offline.hidden = false; });
    filterBtn.addEventListener('click', () => { const open = chips.hidden; chips.hidden = !open; filterBtn.setAttribute('aria-expanded', String(open)); });

    const paintHead = (unread) => {
      sub.replaceChildren(unread ? 'You have ' : 'Nothing unread.', ...(unread ? [html('b', '', String(unread)), ` unread notification${unread === 1 ? '' : 's'}.`] : []));
      const label = unread ? 'Mark all read' : 'All read';
      if (allBtn.textContent !== label) { allBtn.textContent = label; flashText(allBtn); }
      allBtn.classList.toggle('is-done', !unread);
    };
    const fail = () => toast('Could not do that. Try again.');
    const act = (body) => request(path, 'POST', body).then((result) => { setUnread(result.unread); paintHead(result.unread); return result; });

    const GLYPH = { 0: '<path d="M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4"/>', 1: '<path d="m2 9 10-5 10 5-10 5z M6 12v5q6 5 12 0v-5 M22 9v7"/>', 2: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2 M16 5a3 3 0 0 1 0 6 M17 14c3 0 4 2 4 5"/>', 3: '<rect x="3" y="8" width="18" height="4"/><path d="M12 8v13 M5 12v9h14v-9 M12 8c-3 0-4-4-1.5-4S12 8 12 8z M12 8c3 0 4-4 1.5-4S12 8 12 8z"/>', 4: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>' };
    const CARD = '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18 M7 15h4"/>';
    const dayStart = (value) => { const d = new Date(value); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const groupOf = (value) => { const days = Math.round((dayStart(Date.now()) - dayStart(value)) / 86400000); return days <= 0 ? 'Today' : days < 7 ? 'This week' : 'Earlier'; };

    function buildRow(item) {
      const row = html('div', 'notif-row');
      row.dataset.id = item.id; row.dataset.cat = String(item.category);
      const dot = html('span', 'notif-unread-dot'); dot.setAttribute('aria-hidden', 'true');
      const tile = html('span', 'notif-avatar'); tile.setAttribute('aria-hidden', 'true');
      const who = item.actor_id ? actors.get(item.actor_id) : null;
      const billing = item.kind === 'billing' || item.target_url.startsWith('/billing');
      if (who) {
        const photo = communityAvatar(who.name, who.avatar); photo.classList.add('notif-photo'); tile.classList.add('has-photo'); tile.append(photo);
      } else tile.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (billing ? CARD : GLYPH[item.category] ?? GLYPH[4]) + '</svg>';
      const open = html('button', 'notif-open'); open.type = 'button';
      const srState = html('span', 'notif-sr', '');
      const text = html('span', 'notif-text');
      text.append(html('strong', '', item.title));
      if (item.body) text.append(' ', html('span', 'notif-snip', item.body));
      open.append(srState, text, html('time', 'notif-when', ago(item.created_at)));
      const meta = html('div', 'notif-meta');
      const read = html('button', 'notif-link'); read.type = 'button';
      const mute = html('button', 'notif-link', 'Mute this kind'); mute.type = 'button';
      meta.append(read, mute);
      const main = html('div', 'notif-main'); main.append(open, meta);
      const del = html('button', 'notif-del'); del.type = 'button'; del.setAttribute('aria-label', 'Delete notification: ' + item.title);
      del.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3"/></svg>';
      row.append(dot, tile, main, del);

      const paintRow = () => {
        const isRead = Boolean(item.read_at);
        dotState(dot, !isRead);
        srState.textContent = isRead ? '' : 'Unread. ';
        read.textContent = isRead ? 'Mark unread' : 'Mark read';
        row.classList.toggle('is-unread', !isRead);
      };
      paintRow();
      const setRead = async (value) => {
        const before = item.read_at;
        item.read_at = value ? new Date().toISOString() : null;
        paintRow();
        try { await act({ action: value ? 'read' : 'unread', id: item.id }); if (filter === 'unread' && value) { rows = rows.filter((r) => r !== item); removeRow(row, () => render(false)); } }
        catch { item.read_at = before; paintRow(); fail(); }
      };
      read.addEventListener('click', () => setRead(!item.read_at));
      open.addEventListener('click', async () => {
        open.disabled = true;
        if (!item.read_at) { try { await act({ action: 'read', id: item.id }); } catch { /* still navigate */ } }
        location.assign(item.target_url);
      });
      del.addEventListener('click', async () => {
        del.disabled = true;
        try {
          await act({ action: 'delete', id: item.id });
          rows = rows.filter((r) => r !== item);
          removeRow(row, () => render(false));
          toast('Notification deleted.');
        } catch { del.disabled = false; fail(); }
      });
      mute.addEventListener('click', async () => {
        mute.disabled = true;
        try {
          await act({ action: 'mute', category: item.category });
          rows = rows.filter((r) => r.category !== item.category);
          render(false);
          toast('Muted. You can turn it back on in Settings.');
        } catch { mute.disabled = false; fail(); }
      });
      return row;
    }

    const checkEmpty = () => { empty.hidden = rows.length > 0; };
    /* Rebuilds the list from `rows`, grouped by day. Only rows that were not on screen before animate in. */
    function render(animate) {
      const had = new Set([...list.querySelectorAll('.notif-row')].map((el) => el.dataset.id));
      list.replaceChildren();
      const fresh = [];
      let group = null;
      for (const item of rows) {
        const name = groupOf(item.created_at);
        if (name !== group) { group = name; list.append(html('h3', 'notif-group-title', name)); }
        const row = buildRow(item);
        list.append(row);
        if (animate && !had.has(item.id)) fresh.push(row);
      }
      enterRows(fresh);
      checkEmpty();
    }

    async function load(reset) {
      if (loading) return;
      loading = true;
      try {
        const query = new URLSearchParams({ filter });
        if (!reset && next) query.set('before', next);
        const result = await request(path + '?' + query, 'GET');
        rows = reset ? result.items.slice() : rows.concat(result.items);
        for (const [id, who] of Object.entries(result.actors ?? {})) actors.set(id, who);
        next = result.next;
        sentinel.hidden = !next;
        setUnread(result.unread); paintHead(result.unread);
        render(true);
      } catch { fail(); }
      finally { loading = false; }
    }

    const dotOn = filterBtn.querySelector('.notif-filter-on');
    for (const [value, label] of FILTERS) {
      const chip = html('button', 'btn btn-secondary notif-chip', label); chip.type = 'button';
      chip.setAttribute('aria-pressed', String(value === filter)); chip.dataset.filter = value;
      chip.addEventListener('click', () => {
        filter = value; next = null;
        dotOn.hidden = value === 'all';
        for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.filter === value));
        void load(true);
      });
      chips.append(chip);
    }
    allBtn.addEventListener('click', async () => {
      if (allBtn.classList.contains('is-done')) return;
      allBtn.disabled = true;
      try {
        await act({ action: 'read_all' });
        void load(true);
        toast('All marked read.');
      } catch { fail(); }
      finally { allBtn.disabled = false; }
    });
    clearBtn.addEventListener('click', async () => {
      if (!rows.some((item) => item.read_at) && filter === 'all') { toast('No read notifications to delete.'); return; }
      if (!confirm('Delete all notifications you have already read? This cannot be undone.')) return;
      clearBtn.disabled = true;
      try { await act({ action: 'clear_read' }); void load(true); toast('Read notifications deleted.'); }
      catch { fail(); }
      finally { clearBtn.disabled = false; }
    });

    // Infinite scroll: 30 at a time.
    new IntersectionObserver((entries) => { if (entries[0].isIntersecting && next) void load(false); }, { rootMargin: '200px' }).observe(sentinel);

    // New notifications arrive while the page is open.
    const stop = onNotifications((event) => {
      if (!page.isConnected) { stop(); return; }
      paintHead(event.unread);
      if (event.type !== 'new') return;
      const row = event.row;
      if (row.actor_id && row.actor) actors.set(row.actor_id, row.actor);
      if (filter !== 'all' && filter !== 'unread' && filter !== String(row.category)) return;
      rows.unshift(row);
      render(false);
      const built = list.querySelector(`.notif-row[data-id="${row.id}"]`);
      if (built) slideInRow(built);
      ringBell(document.querySelector('[data-bell]'));
    });

    pressFeel(inbox);
    rows = data.items.slice();
    next = data.next; sentinel.hidden = !next;
    setUnread(data.unread); paintHead(data.unread); render(true);
    tabButtons.inbox.setAttribute('aria-selected', 'true'); for (const k of ['settings', 'newsletter']) { tabButtons[k].setAttribute('aria-selected', 'false'); tabButtons[k].tabIndex = -1; }
    if (location.hash === '#settings') void show('settings'); else if (location.hash === '#newsletter') void show('newsletter');
  },
};
