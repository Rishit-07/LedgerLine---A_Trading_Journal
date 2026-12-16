import { h, iconButton, say } from './ui.js';
import { aLink } from './parts.js';

export function eventUpdates({ slug, viewer, canContactHost, request, signal, navigate = (url) => location.assign(url) }) {
  const heading = h('h2', { id: 'event-updates-heading', text: 'Event updates' });
  const panel = h('section', { id: 'event-updates-panel', class: 'ev-updates', 'aria-labelledby': heading.id, hidden: true }, heading);
  const content = h('div', { class: 'ev-updates-content' });
  panel.append(content);
  const bell = iconButton('bell', 'Event notifications', () => setOpen(panel.hidden), {
    'aria-expanded': 'false', 'aria-controls': panel.id, 'data-no-icon': '',
  });
  const status = h('p', { class: 'ev-note', role: 'status' });
  const list = h('ul', { class: 'ev-updates-list', hidden: true });
  const more = h('button', { class: 'btn btn-secondary', type: 'button', hidden: true }, 'Load earlier updates');
  const refresh = h('button', { class: 'btn btn-secondary', type: 'button', hidden: true }, 'Refresh');
  content.append(status, list, h('div', { class: 'ev-updates-actions' }, more, refresh));
  let cursor, busy = false, loaded = false;

  async function read(older) {
    if (busy || signal?.aborted) return;
    busy = true; more.disabled = refresh.disabled = true;
    list.setAttribute('aria-busy', 'true');
    status.textContent = 'Loading updates…';
    try {
      const params = new URLSearchParams({ event: slug });
      if (older && cursor) params.set('before', cursor);
      const result = await request('/api/notifications?' + params, 'GET');
      if (signal?.aborted || !panel.isConnected) return;
      const items = result.items.map((item) => {
        const at = new Date(item.created_at);
        return h('li', {}, h('strong', { text: item.title }),
          item.body ? h('p', { class: 'ev-updates-copy', text: item.body }) : null,
          Number.isFinite(+at) ? h('time', { datetime: at.toISOString(), text: at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) }) : null);
      });
      if (older) list.append(...items);
      else list.replaceChildren(...items);
      list.hidden = list.childElementCount === 0;
      status.textContent = list.hidden ? 'No notifications for this event yet.' : '';
      cursor = result.next;
      more.hidden = !cursor;
      loaded = true;
    } catch {
      if (!signal?.aborted) status.textContent = 'Couldn’t load event updates. Try refreshing.';
    } finally {
      busy = false; more.disabled = refresh.disabled = false; refresh.hidden = false;
      list.removeAttribute('aria-busy');
    }
  }

  function outside(event) {
    if (!bell.contains(event.target) && !panel.contains(event.target)) setOpen(false);
  }
  function escape(event) {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    setOpen(false);
    bell.focus();
  }
  function setOpen(open) {
    panel.hidden = !open;
    bell.setAttribute('aria-expanded', String(open));
    if (open) {
      document.addEventListener('pointerdown', outside, { signal });
      document.addEventListener('keydown', escape, { signal });
      if (!loaded) void read(false);
    } else {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    }
  }
  more.addEventListener('click', () => { if (cursor) void read(true); });
  refresh.addEventListener('click', () => void read(false));

  const contact = canContactHost ? iconButton('message', 'Message host', async () => {
    contact.disabled = true;
    setOpen(false);
    try {
      const { id } = await request('/api/chat', 'POST', { action: 'start_event_host', slug });
      if (signal?.aborted || !contact.isConnected) return;
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error();
      navigate('/messages?' + new URLSearchParams({ chat: id }));
    } catch (error) {
      if (!signal?.aborted) say(error?.status === 403 || error?.status === 429
        ? error.message : 'Couldn’t open Messages. Try again or use Get support in Event notifications.');
    } finally { contact.disabled = false; }
  }, { 'data-no-icon': '' }) : null;

  const help = aLink('/support#contact', 'Get support', 'btn btn-secondary ev-updates-help', 'help');
  const helpCopy = viewer.role || canContactHost ? 'Need help with LedgerLine?'
    : 'RSVP or request a spot to message the host.';
  panel.append(h('footer', { class: 'ev-updates-footer' }, h('p', { class: 'ev-note', text: helpCopy }), help));
  return [bell, ...(contact ? [contact] : []), panel];
}
