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

### Navigation screen
Tapping Directions opens a full-screen map that starts zoomed out and drops onto the venue, then fits the planned route (drive, motorcycle or walk). Start follows the position from the browser while the screen is open: the next turn and distance, what is left, a Recenter button, and a Reroute button if you are more than 120 m off the route for three fixes in a row. Rerouting is manual so provider requests stay under the budget. The screen keeps the display awake while following, where the browser allows it. Location is read only while this screen is open, is never stored, and is sent to the server only to plan or re-plan a route. Spoken prompts use the device voice (speech synthesis) with a mute button; there is no live traffic. Reduced-motion users get the map without the dive.

### Live traffic and ETA
- Set `EVENT_TOMTOM_KEY` (server only) and routing uses TomTom with current traffic: the route time includes live delays, slow stretches are drawn amber, orange or red on the route, and the screen shows the arrival time and how much traffic added. TomTom is used when both keys are set; with only `EVENT_GEOAPIFY_KEY` the route uses Geoapify's typical-congestion setting for driving, which is not live.
- While following a live-traffic route, the app asks again every 3 minutes to refresh the delay and takes a clearly faster route (3 minutes or more saved). Walking has no traffic.
- The time left blends the route's estimate with your real speed over the last minute. Fixes with accuracy worse than 100 m are ignored. Voice prompts come earlier when you are faster. A route that strays more than 120 m for three fixes is replaced automatically (at most 5 times a trip, 30 s apart). On returning to the page the app asks for the wake lock and a fresh position again.

### Incidents on the route
With `EVENT_TOMTOM_KEY`, the server also asks TomTom's Incident Details API for the route's bounding box and keeps only incidents within 150 m of the route (accidents, closures, road works, jams, hazards; at most 8). They show as markers and in a list before you start, and are spoken once when they are within about 500 m ahead. The lookup is optional: if it fails or the budget is used, the route still works without incidents. Routes whose bounding box is larger than 9,000 km² skip it.

### Route choices, heading-up map and incident labels
- With `EVENT_TOMTOM_KEY` the server asks for up to 2 alternatives and returns the fastest first. The preview lists each with time, extra minutes, distance and the road it mostly uses; tapping a grey route on the map or a card picks it. During navigation only the chosen route is shown.
- Jams and closures keep their stretch of road and are drawn on the route. The next incident ahead has a label with distance and delay, and the top bar shows it while navigating (within 10 km).
- Heading-up: after Start the map turns so the next stretch of the route points up, with you in the lower third. The direction comes from the route itself while you are on it, and from GPS heading when you are off it (no compass sensor is used). The compass button switches to north-up, where you can drag the map. Leaflet cannot rotate, so the map is drawn larger than the screen and turned with CSS; markers are turned back so they stay upright. Dragging is off while heading-up.
- Tiles: the navigation map now uses plain tiles in light mode (the dark tint was wrongly applied in light mode too), has hairline-seam fixes, and the attribution sits outside the rotating map.

### Leave-by, parking, travel times
- **Leave by:** for an event starting within 14 days, the route response carries a `leave` block. The server subtracts the drive time and a 10-minute buffer from the start time. For events more than 20 minutes away it asks TomTom for the trip at the departure time (`basis: predicted`); otherwise it uses current traffic (`now`) or the typical time (`typical`). The line shows in the navigation preview only, not on the event page.
- **Parking nearby:** with `EVENT_TOMTOM_KEY`, `action: 'parking'` returns car parks close to the venue (TomTom Search). The preview shows them as P markers and a list with the distance from the venue. It shows where parking is, not whether there is space.
- **Travel times:** the Travel times chip on Discover asks for the location once (on tap) and calls `action: 'times'` with up to 20 event slugs. The server uses TomTom Matrix Routing and returns only seconds, meters and delay per slug, never coordinates, and only for venues the viewer may see. Cards show "N min away" and any traffic delay. Limit 200 km.
- **Within 30 min / 1 h:** filters the list using those times. Online events and city-only events have no exact point, so they are hidden by this filter, and the page says so.
- **Online events:** no map, route or travel features apply. The minimap says "N online" beside the pin count.
- **Privacy:** the policy has a section on location for directions and travel times, and lists TomTom and Geoapify as providers.

### 2D and 3D view
While following a route, a **3D** button leans the map back (50 degrees, with perspective) and **2D** flattens it again. 3D turns heading-up on, and switching heading-up off returns to 2D. The tiles are flat pictures, so this is a tilted view, not raised buildings (that needs vector tiles and a different map library). The map is drawn about twice as large while tilted so the far edge stays covered, which costs more tile loading and is heavier on weak phones. Markers are stretched back upright. Dragging is off in this mode.

### Event page: countdown and leave-by
- Every live event shows "Starts in 3 h 10 min" or "Live now" under the date, in the viewer's own timezone, refreshed every 30 seconds. It disappears when the event is over. Online events already showed the start time in the viewer's timezone and the Join button for confirmed guests.
- "Get ready" has a **Leave by** row for in-person events with a venue the viewer may see, when routing is configured and the event has not started. Tapping **When to leave** asks for the location once and calls the same `route` action as Directions. The answer is a sentence: when to leave, the drive time and any traffic. Beyond 14 days, or without a live provider, the server gives only the drive time. Nothing is stored.

### Calendar subscription feed
- `GET /api/event-feed` (optionally `?city=Bengaluru`) returns a public `.ics` calendar of live, public events that are not hidden from Discover. No sign-in needed, 30 requests a minute per address, cached for 15 minutes, asks calendar apps to refresh every 6 hours.
- It shows the same as a link preview: title, time, city (or "Online"), a short description and the event page link. Never an exact venue, meeting link, guest or private event.
- Discover has a calendar button that opens a dialog with Google Calendar, Outlook and Apple (`webcal://`) links and a copy button. When a city is selected the feed is for that city.
- Calendar apps fetch the feed from their own servers, so it only works on the deployed site, not on localhost.
- Also fixed: semicolons in event titles are now escaped in calendar files.
