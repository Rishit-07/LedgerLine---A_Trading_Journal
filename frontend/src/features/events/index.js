/* The Events pages, in the shape the workspace expects. Each one loads its own data and builds its own screen. */
import './events.css';
import './event-ready.css';
import { eventRoute } from './routes.js';
import { buildDiscover } from './discover.js';
import { buildEventPage } from './event-page.js';
import { buildCreate, loadCreate } from './create.js';
import { buildManage } from './manage.js';
import { buildMine } from './mine.js';
import { buildTicketPage, loadTicket } from './ticket-page.js';

const slugOf = (path) => encodeURIComponent(eventRoute(path).slug);
const shell = 'events';
const content = '<div class="ev" data-ev></div>';

/** Wraps a builder: marks the page, gives it its root, and cleans up when the route goes away. */
const screen = (title, description, load, build) => ({
  title, description, content, shell, load,
  bind(page, ctx) {
    page.classList.add('ev-page');
    const root = page.querySelector('[data-ev]');
    const stop = build(root, ctx);
    if (typeof stop === 'function') ctx.signal?.addEventListener('abort', stop, { once: true });
  },
});

export const eventPages = {
  events: screen('Events', 'Meetups and sessions from traders and clubs.', (request) => request('/api/events?scope=discover', 'GET'), buildDiscover),
  'events/mine': screen('My events', 'Events you are going to and events you run.', (request) => request('/api/events?scope=mine', 'GET'), buildMine),
  'events/new': screen('Create event', 'Host a meetup or an online session.', (request) => loadCreate(request), buildCreate),
  'events/view': {
    ...screen('Event', 'Event details.', async (request, path) => {
      const [data, config] = await Promise.all([request(`/api/events?slug=${slugOf(path)}`, 'GET'), request('/api/events?config=1', 'GET').catch(() => null)]);
      return { ...data, config };
    }, (root, ctx) => buildEventPage(root, { ...ctx, data: ctx.data, config: ctx.data.config })),
  },
  'events/manage': screen('Manage event', 'Guests, check-in and messages.', async (request, path) => {
    const data = await request(`/api/events?slug=${slugOf(path)}&manage=1`, 'GET');
    const config = data.googleMeet?.available ? await request('/api/events?config=1', 'GET').catch(() => null) : null;
    return { ...data, config };
  }, buildManage),
  'events/ticket': screen('Ticket', 'Check a guest ticket.', (request, path) => loadTicket(request, path), buildTicketPage),
};
