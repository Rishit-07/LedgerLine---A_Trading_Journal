/* The dashboard clock settings. The server checks the shape only: a known face, 12 or 24 hours, and up to four places
   that are real time zones. "local" means whatever time zone the device is in. */
import { readJson, send } from './http.js';

export const CLOCK_DEFAULTS = { face: 'digital', hours: 12, seconds: true, places: [{ tz: 'local' }] };
const FACES = ['digital', 'analog'];
const zoneOk = (tz) => {
  if (tz === 'local') return true;
  if (typeof tz !== 'string' || tz.length > 60 || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$|^UTC$/.test(tz)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
};

export function cleanClock(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const { face, hours, seconds, places } = data;
  if (!FACES.includes(face) || ![12, 24].includes(hours) || typeof seconds !== 'boolean') return null;
  if (!Array.isArray(places) || places.length < 1 || places.length > 4 || places.some((p) => !p || !zoneOk(p.tz))) return null;
  if (new Set(places.map((p) => p.tz)).size !== places.length) return null;
  return { face, hours, seconds, places: places.map(({ tz }) => ({ tz })) };
}

export function createClockApi(pool, authenticate) {
  return async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    try {
      if (request.method === 'GET') {
        const { rows: [row] } = await pool.query('SELECT clock_prefs FROM user_profile WHERE user_id=$1', [claims.uid]);
        return send(response, 200, cleanClock(row?.clock_prefs) ?? CLOCK_DEFAULTS);
      }
      const { error, data } = await readJson(request, 2048);
      const clean = error ? null : cleanClock(data);
      if (!clean) return send(response, error ?? 400, { error: 'Choose a clock face, 12 or 24 hours, and one to four different places.' });
      const { rowCount } = await pool.query('UPDATE user_profile SET clock_prefs=$2::jsonb WHERE user_id=$1', [claims.uid, JSON.stringify(clean)]);
      if (!rowCount) return send(response, 409, { error: 'Finish onboarding first.' });
      send(response, 200, clean);
    } catch { send(response, 503, { error: 'Your clock settings could not be saved. Try again.' }); }
  };
}
