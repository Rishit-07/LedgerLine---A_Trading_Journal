/* Lazy-loaded so map tiles and Leaflet never compete with sign-in or Discover. */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { h, icon, iconButton } from './ui.js';

const MAX_LAT = 85.051128;
export function mapPin(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > MAX_LAT || Math.abs(lon) > 180) return null;
  return { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) };
}
const pinText = (pin) => pin ? pin.lat.toFixed(6) + ', ' + pin.lon.toFixed(6) : '';

export function openVenuePicker({ city, currentPin, currentAddress, request, searchEnabled, signal, onSelect, onClose }) {
  const close = iconButton('x', 'Close map', () => dialog.close(), { 'data-no-icon': '' });
  const searchField = h('input', { type: 'search', 'aria-label': 'Search for a public venue', maxlength: 160, placeholder: 'Search for a public venue' });
  const searchButton = h('button', { type: 'submit', class: 'btn btn-secondary ev-ib', title: 'Search venues', 'aria-label': 'Search venues', 'data-no-icon': '' }, icon('search', 18));
  const searchBox = h('form', { class: 'ev-picker-search' }, searchField, searchButton);
  const results = h('ul', { class: 'ev-picker-results', 'aria-label': 'Venue search results', hidden: true });
  const status = h('p', { class: 'ev-note', role: 'status' });
  const tilesStatus = h('p', { class: 'ev-note', role: 'status', hidden: true });
  const mapNode = h('div', { class: 'ev-picker-map', 'aria-label': 'Venue map. Use the arrow keys to move the map, then pin the center.' });
  const mapArea = h('div', { class: 'ev-picker-map-area' }, mapNode, h('span', { class: 'ev-picker-crosshair', 'aria-hidden': 'true' }, '+'));
  const lat = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Latitude', placeholder: 'Latitude' });
  const lon = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Longitude', placeholder: 'Longitude' });
  const coords = h('details', { class: 'ev-picker-coords' }, h('summary', { text: 'Enter coordinates instead' }), h('div', { class: 'ev-two' }, lat, lon));
  const center = iconButton('target', 'Pin map center', () => { pinAt(map.getCenter()); clearResults(); }, { 'data-no-icon': '' });
  const reverse = iconButton('search', 'Look up public venue address', () => search({ action: 'lookupVenue', pin }), { hidden: !searchEnabled, 'data-no-icon': '' });
  const accept = h('button', { type: 'button', class: 'btn btn-primary', text: 'Use this pin', disabled: true, onclick: () => {
    if (!pin) return;
    onSelect({ pin, address: draftAddress });
    dialog.close();
  } });
  const address = h('p', { class: 'ev-note ev-picker-address', 'aria-live': 'polite' });
  const dialog = h('dialog', { class: 'dash-dialog n-out ev ev-venue-picker', 'aria-label': 'Pick event location' },
    h('div', { class: 'ev-picker-header' }, h('h2', { text: 'Pick event location' }), close),
    h('p', { class: 'ev-note', text: 'Tap the map to drop a pin. Drag it to the entrance, or use Pin map center.' }),
    searchEnabled ? h('div', { class: 'ev-picker-lookup' }, searchBox, results, h('small', { class: 'ev-note' }, 'Search only public venues. Lookup by ', h('a', { href: 'https://www.geoapify.com/', target: '_blank', rel: 'noopener noreferrer', text: 'Geoapify' }), '.')) : null,
    mapArea, tilesStatus, address, coords, status,
    !searchEnabled ? h('a', { class: 'ev-note ev-picker-external', target: '_blank', rel: 'noopener noreferrer',
      href: 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query: [city?.name, city?.country].filter(Boolean).join(', ') || 'venues' }),
      text: 'Find a venue in Google Maps' }) : null, h('div', { class: 'ev-actions ev-picker-actions' }, center, reverse, accept));
  document.body.append(dialog);
  dialog.showModal();

  let pin = null, marker = null, draftAddress = currentAddress, busy = false, disposed = false, pinRevision = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = L.map(mapNode, { zoomControl: true, scrollWheelZoom: false, attributionControl: true, zoomAnimation: !reduced, fadeAnimation: !reduced, maxZoom: 19, minZoom: 2 })
    .setView(currentPin ? [currentPin.lat, currentPin.lon] : city ? [city.lat, city.lon] : [20, 0], currentPin ? 17 : city ? 13 : 2);
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
    maxZoom: 19, keepBuffer: 1,
  }).on('tileerror', () => { tilesStatus.textContent = 'Map tiles aren’t loading. You can try again or enter coordinates.'; tilesStatus.hidden = false; })
    .on('tileload', () => { tilesStatus.hidden = true; }).addTo(map);
  const markerIcon = L.divIcon({ className: 'ev-dropped-pin', html: '<span></span>', iconSize: [24, 30], iconAnchor: [12, 28] });
  const clearResults = () => { results.replaceChildren(); results.hidden = true; };
  function pinAt(point, { move = false, nextAddress, preserveFields = false } = {}) {
    const wrapped = L.latLng(point.lat, point.lng ?? point.lon).wrap();
    const next = mapPin(Math.max(-MAX_LAT, Math.min(MAX_LAT, wrapped.lat)), wrapped.lng);
    if (!next) return;
    pin = next; pinRevision++;
    if (nextAddress !== undefined) draftAddress = nextAddress;
    if (!preserveFields) { lat.value = pin.lat; lon.value = pin.lon; }
    if (!marker) {
      marker = L.marker([pin.lat, pin.lon], { icon: markerIcon, draggable: true, title: 'Selected venue pin', alt: 'Selected venue pin' }).addTo(map);
      marker.on('dragend', () => { pinAt(marker.getLatLng()); clearResults(); });
      marker.getElement()?.setAttribute('aria-label', 'Selected venue pin');
    } else marker.setLatLng([pin.lat, pin.lon]);
    if (move) map.setView([pin.lat, pin.lon], Math.max(16, map.getZoom()), { animate: false });
    accept.disabled = false; reverse.disabled = busy;
    address.textContent = draftAddress || 'Pin selected: ' + pinText(pin);
    status.textContent = '';
  }
  map.on('click', (e) => { pinAt(e.latlng); clearResults(); });
  if (currentPin) pinAt(currentPin);
  else reverse.disabled = true;

  const refreshCoords = () => {
    const p = lat.value.trim() && lon.value.trim() ? mapPin(Number(lat.value), Number(lon.value)) : null;
    if (!p) {
      accept.disabled = true; reverse.disabled = true;
      status.textContent = 'Enter latitude and longitude within the map’s range.';
      return;
    }
    pinAt(p, { move: true, preserveFields: true });
  };
  lat.addEventListener('input', refreshCoords);
  lon.addEventListener('input', refreshCoords);

  searchBox.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = searchField.value.trim();
    if (query.length < 3) { status.textContent = 'Enter at least three characters to search.'; searchField.focus(); return; }
    search({ action: 'findVenue', query, cityKey: city?.key });
  });
  async function search(body) {
    if (!searchEnabled || busy || (body.action === 'lookupVenue' && !pin)) return;
    busy = true; searchButton.disabled = reverse.disabled = true;
    const startingRevision = pinRevision;
    clearResults(); status.textContent = 'Looking up the venue…';
    try {
      const { matches = [] } = await request('/api/events', 'POST', body);
      if (disposed) return;
      if (pinRevision !== startingRevision) return;
      if (!matches.length) { status.textContent = 'No match. Try a different search or drop a pin.'; return; }
      if (body.action === 'lookupVenue') {
        // Reverse lookup suggests the address without moving the exact entrance pin.
        draftAddress = matches[0].address;
        address.textContent = draftAddress; status.textContent = 'Address found. You can edit it in the event form.';
        return;
      }
      for (const hit of matches) {
        const p = mapPin(hit.pin?.lat, hit.pin?.lon);
        if (!p || typeof hit.address !== 'string') continue;
        results.append(h('li', {}, h('button', { type: 'button', class: 'ev-picker-result', onclick: () => {
          pinAt(p, { move: true, nextAddress: hit.address }); clearResults(); accept.focus();
        } }, icon('pin', 18), h('span', { text: hit.address }))));
      }
      results.hidden = !results.children.length;
      status.textContent = results.hidden ? 'No match. You can still drop a pin.' : 'Choose a result, then move the pin if needed.';
    } catch (error) {
      if (!disposed && pinRevision === startingRevision) status.textContent = error.message || 'Venue lookup failed. Try again or drop a pin.';
    } finally {
      busy = false; searchButton.disabled = false; reverse.disabled = !pin;
    }
  }

  const abort = () => dialog.close();
  signal?.addEventListener('abort', abort, { once: true });
  dialog.addEventListener('close', () => {
    disposed = true; signal?.removeEventListener('abort', abort); map.remove(); dialog.remove(); if (!signal?.aborted) onClose?.();
  }, { once: true });
  requestAnimationFrame(() => { if (!disposed) map.invalidateSize({ pan: false }); });
}
