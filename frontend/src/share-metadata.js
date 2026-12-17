// Copy is intentionally generic for bearer/invite and sign-in routes: a
// crawler must never receive the recipient, invite code or member-only data.
const card = (title, description, artwork) => Object.freeze({
  title: title + ' | Ledgerline', description, artwork,
});

const events = card('Events', 'Discover trading meetups, live reviews and online workshops.', 'events');
const community = card('Trading clubs', 'Find traders to learn with and build better trading habits together.', 'community');
const challenge = card('Trading challenge', 'Open Ledgerline to view this trading challenge and see how to join.', 'challenge');
const mentor = card('Mentor space invitation', 'Open Ledgerline to review your invitation and join a mentor space.', 'community');
const streak = card('Shared trading streak', 'See a trading journal streak shared on Ledgerline.', 'challenge');
const portfolio = card('Shared trading portfolio', 'Open the portfolio shared with you on Ledgerline.', 'journal');
const newsletter = card('Newsletter', 'Read the latest ideas on trade journaling, risk, and review.', 'journal');
export const shared = card('Shared link', 'Open this link on Ledgerline, the trading journal.', 'journal');

export function shareCard(path, search = new URLSearchParams()) {
  if (path === '/events' || /^\/e\/[a-z0-9][a-z0-9-]{2,79}$/.test(path)) return events;
  if (path === '/streak/share') return streak;
  if (path === '/streak/invite') return card('Streak invitation', 'Join a friend to build a more consistent trading routine.', 'challenge');
  if (path === '/mentor/join' || path === '/spaces' || /^\/spaces\/[^/]+$/.test(path)) return mentor;
  if (/^\/(?:clubs|community)(?:\/[^/]+)?$/.test(path)) return search.get('view') === 'challenges' ? challenge : community;
  if (/^\/p\/[^/]+$/.test(path)) return portfolio;
  if (/^\/newsletter\/[^/]+$/.test(path)) return newsletter;
  return null;
}

export const shareImage = card => '/share-previews/' + card.artwork + '.png';
