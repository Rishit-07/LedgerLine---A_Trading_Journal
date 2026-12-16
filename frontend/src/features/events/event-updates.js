import { h, icon } from './ui.js';

export function eventUpdates({ slug, viewer, canContactHost, request, signal, navigate = (url) => location.assign(url) }) {
  const heading = h('h2', { id: 'event-updates-heading', text: 'Event updates' });
  const panel = h('details', { class: 'ev-updates' },
    h('summary', {}, 'Notifications for this event'),
    h('div', { class: 'ev-updates-content' }));
  const content = panel.lastChild;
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

  panel.addEventListener('toggle', () => { if (panel.open && !loaded && panel.isConnected) void read(false); });
  more.addEventListener('click', () => { if (cursor) void read(true); });
  refresh.addEventListener('click', () => void read(false));

  const contactStatus = h('span', { class: 'ev-note', role: 'status' });
  const contact = h('button', { class: 'btn btn-secondary', type: 'button' }, icon('mail', 16), 'Message host');
  contact.addEventListener('click', async () => {
    contact.disabled = true;
    contactStatus.textContent = '';
    try {
      const { id } = await request('/api/chat', 'POST', { action: 'start_event_host', slug });
      if (signal?.aborted || !contact.isConnected) return;
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error();
      navigate('/messages?' + new URLSearchParams({ chat: id }));
    } catch (error) {
      if (!signal?.aborted) contactStatus.textContent = error?.status === 403 || error?.status === 429
        ? error.message : 'Couldn’t open Messages. Try again or contact LedgerLine support.';
    } finally { contact.disabled = false; }
  });
  const help = h('a', { class: 'ev-updates-help', href: '/support#contact' }, 'LedgerLine support');
  const hostHelp = canContactHost
    ? h('div', { class: 'ev-updates-contact' }, contact, help, contactStatus)
    : h('p', { class: 'ev-note' }, viewer.role === 'host' ? 'Need help with this event? ' : 'Message the host after you RSVP or request a spot. For app or safety issues, contact ', help, '.');
  return h('section', { class: 'ev-detail-block ev-event-updates', 'aria-labelledby': heading.id }, heading, panel, hostHelp);
}
