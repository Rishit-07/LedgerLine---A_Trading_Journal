// The address is already limited to authorized viewers by the Events API.
import { h, iconButton } from './ui.js';
import { shareVenueButton } from './share-event.js';
import { eventIconLink } from './parts.js';

export function venueMapUrls(e) {
  if (e?.format !== 'in_person') return null;
  const address = e.venue?.trim() || '';
  const { lat, lon } = e.venuePin ?? {};
  const exact = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85.051128 && Math.abs(lon) <= 180;
  if (!address && !exact) return null;
  const area = [e.city, e.country].filter(Boolean).join(', ');
  const place = exact ? lat + ',' + lon : [address, area].filter(Boolean).join(', ');
  return {
    address: address || 'Pinned venue' + (e.city ? ' in ' + e.city : ''),
    directions: 'https://www.google.com/maps/dir/?' + new URLSearchParams({ api: '1', destination: place }),
    embed: 'https://www.google.com/maps?' + new URLSearchParams({ q: place, output: 'embed' }),
  };
}

export function venueMap(e) {
  const urls = venueMapUrls(e);
  if (!urls) return null;
  const map = h('div', { class: 'ev-map', hidden: true });
  const toggle = urls.embed ? iconButton('globe', 'View venue map', () => {
    map.hidden = !map.hidden;
    toggle.setAttribute('aria-expanded', String(!map.hidden));
    // No third-party request or map download until someone opens the map.
    if (!map.hidden && !map.firstChild) {
      map.append(h('iframe', { title: 'Map for ' + e.title, src: urls.embed, loading: 'lazy',
        referrerpolicy: 'no-referrer' }));
    }
  }, { 'aria-expanded': 'false', 'data-no-icon': '' }) : null;
  return h('div', { class: 'ev-venue' }, h('div', { class: 'ev-venue-line' }, h('p', { class: 'ev-address', text: urls.address }),
    h('div', { class: 'ev-actions ev-venue-actions' }, toggle,
      eventIconLink(urls.directions, 'forward', 'Get directions', { target: '_blank', rel: 'noopener noreferrer' }),
      shareVenueButton(e, urls))), urls.embed ? map : null);
}
