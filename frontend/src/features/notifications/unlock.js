/* When an admin adds a Pro or Mentor plan, the person gets the same "You are on Pro" screen they would see after paying.
   It plays once per notification: live if they are signed in, or the next time they open the app. Nothing here grants access;
   the plan already exists on the server and this only tells the person. */
import { onNotifications } from './store.js';

const unlockedPlan = url => /^\/(?:billing|subscriptions)\?unlock=(pro|mentor)$/.exec(url ?? '')?.[1];
// Only what the plans really include (the Billing page table).
const PRO = ['Trade replay chart', 'Mistake lab tags', 'AI reports and monthly reviews', 'MetaTrader live sync'];
const FEATURES = { pro: PRO, mentor: [...PRO, 'Private mentor spaces', 'Announcements and cohort view'] };

export function watchPlanUnlocks(user) {
  const key = 'ledgerline:unlock-seen:' + user.uid;
  const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch { return new Set(); } };
  const remember = (id) => { try { localStorage.setItem(key, JSON.stringify([...seen(), id].slice(-40))); } catch { /* storage blocked */ } };
  let showing = false;
  async function play(row) {
    const plan = unlockedPlan(row.target_url);
    if (!['pro', 'mentor'].includes(plan) || seen().has(row.id) || showing) return;
    showing = true; remember(row.id);
    try {
      const { planReadyScreen } = await import('../billing/plan-ready.js');
      planReadyScreen(plan, FEATURES[plan], () => { showing = false; });
    } catch { showing = false; }
  }
  onNotifications((event) => { if (event.type === 'new') void play(event.row); });
  void (async () => {
    try {
      const response = await fetch('/api/notifications?filter=unread', { headers: { Authorization: 'Bearer ' + await user.getIdToken() } });
      if (!response.ok) return;
      const { items } = await response.json();
      const row = items.find((item) => unlockedPlan(item.target_url) && !seen().has(item.id));
      if (row) await play(row);
    } catch { /* the bell still shows the notification */ }
  })();
}
