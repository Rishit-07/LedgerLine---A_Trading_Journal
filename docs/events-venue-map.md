# Event location and online RSVPs

- Hosts can drop or move a pin or enter coordinates in the map picker. The text address is optional when there is a pin. The Discover globe remains city-level.
- Exact addresses and pins stay private to the event team and confirmed guests unless a public, in-person event’s host enables **Show venue in Discover**.
- The map picker uses normal interactive Leaflet views on [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/), loaded only when the host opens the picker. It includes map attribution, uses browser caching and referrers, and does not prefetch tiles in the background.
- Optional venue text search and reverse-address lookup use [Geoapify](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/). Configure `EVENT_GEOAPIFY_KEY` on the backend (never a frontend variable). No key is needed to drop a pin. Lookup is only triggered by the host, not on keystrokes or pin movement. Use it for public venues, not confidential addresses.
- Apply `096_event_venue_pins.sql` before deploying the new backend. Existing events do not gain a pin or change visibility.
- Anyone who can open an event can share its RSVP link. The separate **Share venue address** icon exists only for an opted-in public venue. Copying a public address shares it outside LedgerLine, so earlier copies are not revoked if a host later hides it.
- Online events retain the RSVP flow. **Share event page** exposes only the LedgerLine RSVP page, including for unlisted events. Club-only membership restrictions still apply. Approved or auto-confirmed guests see the meeting link, can download a calendar file, and can sync Google Calendar when it is configured. Confirmation emails link to the meeting when present; online emails omit door QR codes. Meeting delivery still depends on the deployed email settings.

## Discover map and in-app directions
- Discover has a Timeline, Map and Globe switch. On phones the Timeline shows a tile-free map preview; tapping it opens the full Leaflet map with a linked card strip. On laptops the map or globe sits beside the list. Quick chips (Today, This weekend, Next 7 days, Online) sit on top of the existing filters.
- Pins follow the same privacy rule as before: exact venue points only where the venue is visible to the viewer; otherwise one dashed city-level area, never invented precision.
- Directions: with `EVENT_GEOAPIFY_KEY` set, `POST /api/events {action:'route'}` asks Geoapify Routing (drive, motorcycle, walk) from the browser location to the visible venue. The location is requested only when the person taps Directions, is sent once, and is not stored or logged. Routes have no live traffic, are capped at 250 km, rate limited (10/min) and counted in the provider budget. Without the key, or on any failure, a Google Maps link is shown instead. The Geoapify plan must include Routing.
- OSM tiles load only when the map is opened. At scale, switch to a tile provider that allows the traffic.
