/* Browser push through Firebase Cloud Messaging. Turning a push switch on asks the browser for permission,
   gets a token for this device and saves it; if anything fails the switch goes back off and a toast says why. */
const KEY = 'ledgerline-device';
function deviceId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
    return id;
  } catch { return 'device-' + Math.random().toString(36).slice(2, 12); }
}

export class PushError extends Error { name = 'PushError'; }

const pendingPrompts = new WeakMap();
export async function requireBrowserNotifications(notification) {
  let permission = notification.permission;
  if (permission === 'default') {
    let pending = pendingPrompts.get(notification);
    if (!pending) {
      // The caller's click must still carry browser user activation.
      try { pending = Promise.resolve(notification.requestPermission()).finally(()=>pendingPrompts.delete(notification)); }
      catch { pending = Promise.reject(new PushError('Could not ask for browser notifications. In-app and email settings are unchanged.')); }
      if (pending) pendingPrompts.set(notification,pending);
    }
    try { permission = await pending; }
    catch {
      pendingPrompts.delete(notification);
      throw new PushError('Could not ask for browser notifications. In-app and email settings are unchanged.');
    }
  }
  if (permission === 'denied') throw new PushError('Browser notifications are blocked on this device. In-app and email settings are unchanged.');
  if (permission !== 'granted') throw new PushError('Push stays off until you allow browser notifications. In-app and email settings are unchanged.');
}
export function pushAvailability(env = window, vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY) {
  if (!vapidKey) return 'Push is not set up on this site yet.';
  if (!env.Notification || !env.navigator?.serviceWorker) return 'This browser cannot show push notifications.';
  if (env.Notification.permission === 'denied') return 'Browser notifications are blocked on this device. Change site permissions to use push.';
  return '';
}
export async function enablePush(request) {
  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
  const unavailable = pushAvailability(window, vapidKey);
  if (unavailable) throw new PushError(unavailable);
  await requireBrowserNotifications(Notification);
  const [{ getMessaging, getToken, isSupported }, { app }] = await Promise.all([import('firebase/messaging'), import('../../firebase-session.js')]);
  if (!(await isSupported())) throw new PushError('This browser cannot show push notifications.');
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new PushError('Could not turn on push. Try again.');
  await request('/api/notification-settings/push', 'POST', { deviceId: deviceId(), token });
}

export async function disablePushOnThisDevice(request) {
  try { return await request('/api/notification-settings/push', 'DELETE', { deviceId: deviceId() }); } catch { /* the server drops dead tokens itself */ }
}
