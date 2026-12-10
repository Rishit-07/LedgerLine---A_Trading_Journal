// The address is already limited to authorized viewers by the Events API.
import { h, icon } from './ui.js';
import { eventIconLink } from './parts.js';

export function venueMapUrls(e) {
  const address = e?.format === 'in_person' ? e.venue?.trim() : '';
  if (!address) return null;
  const area = [e.city, e.country].filter(Boolean).join(', ');
  const place = [address, area].filter(Boolean).join(', ');
  return {
    address,
    directions: 'https://www.google.com/maps/dir/?' + new URLSearchParams({ api: '1', destination: place }),
    embed: 'https://www.google.com/maps?' + new URLSearchParams({ q: place, output: 'embed' }),
  };
}

export function venueMap(e) {
  const urls = venueMapUrls(e);
  if (!urls) return null;
  const map = h('details', { class: 'ev-map' }, h('summary', { title: 'View venue map', 'aria-label': 'View venue map' }, icon('globe', 18)));
  // No third-party request (and no large map download) until someone opens the map.
  map.addEventListener('toggle', () => {
    if (map.open && !map.querySelector('iframe')) {
      map.append(h('iframe', { title: 'Map for ' + e.title, src: urls.embed, loading: 'lazy', referrerpolicy: 'no-referrer' }));
    }
  });
  return h('div', { class: 'ev-venue' }, h('div', { class: 'ev-venue-line' }, h('p', { class: 'ev-address', text: urls.address }),
    eventIconLink(urls.directions, 'pin', 'Get directions', { target: '_blank', rel: 'noopener noreferrer' })), map);
}
