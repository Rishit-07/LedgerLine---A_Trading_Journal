import { node } from '../../pages/workspace-ui.js';
import './monthly-quest.css';

const NS = 'http://www.w3.org/2000/svg';
const icon = (d, size = 18, cls = '') => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); return s; };

export function bindMonthlyQuest({ root, request, signal, isActive }) {
  const monthCard = node('section', '', 'n-out sq-card');
  root.append(monthCard);
  monthCard.append(node('h2', 'Daily quests'), node('p', 'Loading quests…', 'sq-muted'));
  let month, snapshot, resetTimer, inFlight;

  function paint(m) {
    const historyOpen = monthCard.querySelector('details')?.open ?? false;
    if (!m?.daily || !m.label || !m.today || !Number.isFinite(m.points) || !Number.isFinite(m.pointsTarget) || m.pointsTarget <= 0) {
      monthCard.replaceChildren(node('h2', 'Daily quests'), node('p', 'Daily quests are unavailable right now. Try again in a moment.', 'sq-muted'));
      return;
    }
    const monthName = (month, year) => new Intl.DateTimeFormat('en-GB', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(month + '-01'));
    const label = monthName(m.label);
    const badgeIcon = 'M12 2l2.6 2.1 3.3.1 1.1 3.1 2.7 2-.9 3.2.9 3.2-2.7 2-1.1 3.1-3.3.1L12 23l-2.6-2.1-3.3-.1L5 17.7l-2.7-2 .9-3.2-.9-3.2 2.7-2 1.1-3.1 3.3-.1L12 2z M8.5 12.5l2.3 2.3 4.7-4.7';
    const badge = node('span', '', 'n-in sq-month-badge'); badge.append(icon(badgeIcon, 36));
    badge.classList.toggle('is-earned', m.badgeEarned === true);
    const mq = node('div', '', 'sq-mq'), header = node('div');
    header.append(node('h2', label + ' quest'));
    if (m.badgeAvailable) header.append(node('p', label + ' badge · ' + (m.badgeEarned ? 'Earned' : 'Not earned yet'), 'sq-muted'));
    else header.append(node('p', 'Your quests still count. The badge is temporarily unavailable.', 'sq-muted'));
    mq.append(header, badge); monthCard.replaceChildren(mq);
    const meter = (label, current, target) => {
      const bar = node('progress', '', 'sq-goal-meter'); bar.max = target; bar.value = Math.min(current, target);
      bar.setAttribute('aria-label', label); return bar;
    };
    const earnedPoints = Math.min(m.points, m.pointsTarget);
    const lead = node('div', '', 'n-in sq-month-lead');
    const slots = node('div', '', 'sq-month-slots');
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
      slots, node('p', earnedPoints + ' / ' + m.pointsTarget + ' points', 'sq-muted'));
    monthCard.append(lead);
    const dayHead = node('div', '', 'sq-head sq-daily-head');
    const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(m.today));
    dayHead.append(node('h3', 'Today’s quests'), node('span', date, 'sq-status'));
    monthCard.append(dayHead, node('p', 'Three quests rotate at midnight in your journal time zone.', 'sq-muted'));
    const goalNames = {
      review: ['Review a closed trade', 'An older unreviewed trade counts, too.', 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4'],
      ruleChecks: ['Record a rule check', 'Mark a rule you kept or broke on a closed trade.', 'M5 7l2 2 4-4 M13 7h6 M5 15l2 2 4-4 M13 15h6'],
      note: ['Write a review note', 'Add a new observation or lesson to a closed trade.', 'M4 18l4-1L20 5l-2-2L6 15z M4 21h16'],
      mood: ['Record your trading mood', 'Save how you felt on a closed trade in the Trade Journal.', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 11h.01 M16 11h.01 M8 15c2 2 6 2 8 0'],
    };
    const list = node('ul', '', 'sq-goal-list');
    for (const goal of m.daily) {
      if (!Object.hasOwn(goalNames, goal.key)) continue;
      const [title, hint, path] = goalNames[goal.key];
      const row = node('li', '', 'sq-goal-row'), glyph = node('span', '', 'n-in sq-goal-icon'), body = node('div', '', 'sq-goal-body');
      glyph.append(icon(goal.complete ? 'M5 12l4 4L19 6' : path)); row.classList.toggle('is-complete', goal.complete);
      const headline = node('div', '', 'sq-head');
      headline.append(node('b', title), node('span', goal.complete ? '+1 point earned' : '+1 point', 'sq-status'));
      body.append(headline, node('p', hint, 'sq-muted'), meter(title, goal.current, goal.target));
      row.append(glyph, body); list.append(row);
    }
    monthCard.append(list);
    if (m.daily.some((goal) => !goal.complete)) {
      const journal = node('a', 'Open trade journal', 'btn btn-secondary sq-daily-journal'); journal.href = '/journal'; monthCard.append(journal);
    } else {
      monthCard.append(node('p', 'Today’s quests are complete. Come back tomorrow for a new lineup.', 'sq-muted'));
    }
    if (m.earnedMonths?.length) {
      const details = node('details', '', 'sq-earned-months');
      details.open = historyOpen;
      details.append(node('summary', 'Earned monthly badges'), node('p', m.earnedMonths.map(month => monthName(month, true)).join(' · '), 'sq-muted'));
      const badges = node('a', 'Open badge shelf', 'btn btn-secondary'); badges.href = '/badges'; details.append(badges); monthCard.append(details);
    }
  }

  function scheduleReset() {
    clearTimeout(resetTimer);
    const resetAt = Date.parse(month?.resetAt);
    if (!Number.isFinite(resetAt)) return;
    resetTimer = setTimeout(() => {
      if (root.isConnected && isActive() && !document.hidden) void load();
    }, Math.max(1000, resetAt - Date.now() + 200));
  }

  function load() {
    if (inFlight) return inFlight;
    inFlight = Promise.resolve().then(async () => {
      try {
        const result = await request('/api/streak/friends?view=quest', 'GET');
        if (signal?.aborted || !root.isConnected) return;
        month = result.month;
        const next = JSON.stringify(month);
        if (next !== snapshot) { paint(month); snapshot = next; }
        scheduleReset();
      } catch {
        if (!signal?.aborted && (!month || Date.parse(month.resetAt) <= Date.now())) {
          paint(null);
          snapshot = null;
        }
      } finally { inFlight = null; }
    });
    return inFlight;
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isActive() && root.isConnected) void load();
  }, {signal});
  signal?.addEventListener('abort', () => clearTimeout(resetTimer), {once:true});
  return {load};
}
