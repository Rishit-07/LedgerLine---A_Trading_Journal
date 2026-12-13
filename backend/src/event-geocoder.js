import { claimProviderRequest } from './provider-budget.js';
// Optional, server-side key. Manual pin placement does not depend on this service.
import { cityByKey } from './event-cities.js';
import { venueCoordinates } from './events-core.js';

const failure = (status, message) => Object.assign(new Error(message), { status });

export function eventGeocoder({ env = process.env, fetcher = globalThis.fetch } = {}) {
  const enabled = Boolean(env.EVENT_GEOAPIFY_KEY?.trim());
  async function find(input) {
    if (!enabled) throw failure(503, 'Venue search is unavailable. You can still drop a pin.');
    const reverse = input.action === 'lookupVenue';
    const params = new URLSearchParams({ format: 'json', limit: reverse ? '1' : '6', apiKey: env.EVENT_GEOAPIFY_KEY.trim() });
    if (reverse) {
      const pin = venueCoordinates(input.pin);
      if (!pin) throw failure(400, 'Choose a pin on the map first.');
      params.set('lat', pin.lat); params.set('lon', pin.lon);
    } else {
      const query = typeof input.query === 'string' ? input.query.trim().replace(/\s+/g, ' ') : '';
      if (query.length < 3 || query.length > 160) throw failure(400, 'Enter a venue or address to search.');
      params.set('text', query);
      const city = cityByKey(input.cityKey);
      if (city) params.set('bias', 'proximity:' + city.lon + ',' + city.lat);
    }
    const route = reverse ? 'reverse' : 'search';
    try { await claimProviderRequest('GEOAPIFY'); }
    catch (error) { throw failure(error.status, 'Venue search is temporarily limited. You can still drop a pin.'); }
    let data;
    try {
      const r = await fetcher(`https://api.geoapify.com/v1/geocode/${route}?${params}`, {
        signal: AbortSignal.timeout(5000), redirect: 'error', headers: { Accept: 'application/json' },
      });
      if (!r.ok) throw Error();
      data = await r.json();
      if (!Array.isArray(data.results)) throw Error();
    } catch { throw failure(503, 'Couldn’t look up that venue right now. Try again or drop a pin.'); }
    const matches = [];
    for (const hit of data.results.slice(0, reverse ? 1 : 6)) {
      const pin = venueCoordinates({ lat: hit?.lat, lon: hit?.lon });
      if (!pin || typeof hit.formatted !== 'string' || !hit.formatted.trim()) continue;
      matches.push({ pin, address: hit.formatted.trim().slice(0, 300), name: typeof hit.name === 'string' ? hit.name.trim().slice(0, 120) : '' });
    }
    return { matches };
  }
  return { enabled, find };
}
