/* The dashboard's widget layout, one row per person and device. The server only checks the shape: known widgets, an allowed
   size for each, no repeats and the locked rules widget always present. What each widget shows is decided by the page. */
import { readJson, send } from './http.js';

// id -> allowed sizes. `rules` is locked: it cannot be hidden, so every day starts with the person's own rules.
export const WIDGETS = {
  rules: ['M', 'L'], streak: ['S', 'M'], risk: ['M', 'L'], plan: ['S', 'M', 'L'], curve: ['M', 'L'], adherence: ['S', 'M', 'L'],
  cal: ['M', 'L'], trades: ['M', 'L'], positions: ['M', 'L'], performance: ['M', 'L'], mistakes: ['S', 'M', 'L'], badges: ['S', 'M'], events: ['M', 'L'], coach: ['M', 'L'], clock: ['S', 'M', 'L'],
};
export const LOCKED = ['rules'];
const PRESETS = ['default', 'calm', 'active', 'review', 'custom'];

export function validLayout(widgets) {
  if (!Array.isArray(widgets) || widgets.length > Object.keys(WIDGETS).length) return false;
  const seen = new Set();
  for (const item of widgets) {
    if (!item || typeof item.id !== 'string' || !(item.id in WIDGETS) || seen.has(item.id) || !WIDGETS[item.id].includes(item.size)) return false;
    seen.add(item.id);
  }
  return LOCKED.every((id) => seen.has(id));
}

export function createLayoutApi(pool, authenticate) {
  return async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    const url = new URL(request.url, 'http://localhost');
    const device = url.searchParams.get('device');
    if (device !== 'laptop' && device !== 'phone') return send(response, 400, { error: 'Choose laptop or phone.' });
    try {
      if (request.method === 'GET') {
        const { rows: [row] } = await pool.query('SELECT widgets, preset FROM dashboard_layouts WHERE user_id=$1 AND device=$2', [claims.uid, device]);
        return send(response, 200, row ? { widgets: row.widgets, preset: row.preset } : { widgets: null, preset: 'default' });
      }
      const { error, data } = await readJson(request, 4096);
      if (error || !data || !validLayout(data.widgets) || !PRESETS.includes(data.preset ?? 'custom')) return send(response, error ?? 400, { error: 'That layout is not valid.' });
      await pool.query(
        `INSERT INTO dashboard_layouts(user_id,device,widgets,preset) VALUES($1,$2,$3::jsonb,$4)
         ON CONFLICT (user_id,device) DO UPDATE SET widgets=EXCLUDED.widgets, preset=EXCLUDED.preset, updated_at=now()`,
        [claims.uid, device, JSON.stringify(data.widgets.map(({ id, size }) => ({ id, size }))), data.preset ?? 'custom']);
      send(response, 200, { saved: true });
    } catch {
      send(response, 503, { error: 'Your layout could not be saved. Try again.' });
    }
  };
}
