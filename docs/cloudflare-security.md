# Cloudflare security setup (free plan)

Everything here is a dashboard setting except the first item. None of it needs code changes or secrets in the repo.

## Already in the code
- **Security headers** (`frontend/scripts/write-headers.mjs`): HSTS, nosniff, referrer policy, frame blocking, a Content-Security-Policy and a Permissions-Policy. The microphone is allowed for this site only (voice messages). CSP is report-only until you build with `CSP_MODE=enforce`; check the browser console on the landing page, sign-in and Messages first.
- **Turnstile** on the newsletter and support forms. Create a widget in Cloudflare (Turnstile), then set `VITE_TURNSTILE_SITE_KEY` when building the frontend and `TURNSTILE_SECRET_KEY` on Render. Set both or neither.

## Dashboard settings (Security)
1. **SSL/TLS**: mode Full (strict). Turn on Always Use HTTPS, Automatic HTTPS Rewrites and Minimum TLS 1.2.
2. **Bot Fight Mode**: on (Security, Bots).
3. **Rate limiting rule** (free plan allows one): match URI path starts with `/api/auth` or `/api/chat`, 100 requests per 10 seconds per IP, action Block for 10 seconds. The API has its own limits too; this stops floods before they reach Render.
4. **WAF custom rules** (free plan allows five):
   - Block when the request path contains `/.env`, `/.git` or `wp-admin`.
   - Managed Challenge when the country is outside the countries you serve and the path starts with `/api/auth`.
   - Block when the HTTP method is not GET, POST, PUT, PATCH, DELETE or OPTIONS.
5. **Security Level**: Medium. Challenge Passage 30 minutes.
6. **Browser Integrity Check**: on.
7. **Email Address Obfuscation** and **Hotlink Protection**: on.
8. **Scrape Shield / Always Online**: leave defaults.

## Cloudflare Access (free for up to 50 users)
Put `/admin*` behind Access so the console needs a second login before it loads. Add an application for `ledgerline.<your domain>/admin*` with a policy that allows only your own email. The in-app reviewer check stays as the second lock.

## After changes
Open the site in a private window, sign in, send a chat message and record a voice note, and confirm nothing is blocked.

## LedgerLine provider budgets and Firebase sign-in
- The backend counts outbound attempts before calling AI, venue search, image moderation, or market-data APIs, with separate minute and UTC-day limits and a disable switch per integration. Normal journal functionality does not require these budgets or the store to be available. Venue pin placement remains available; moderation still holds uploads if screening is unavailable.
- See `backend/.env.example` for overrides. When existing Upstash credentials are present, the limits are atomic and shared, and affected provider calls fail closed if the store is unavailable. Without credentials, limits apply per process and reset on restart. Confirm the shared store before requiring it in production. These are request caps, not a currency-denominated cap. Use API-restricted keys and set service-specific provider quotas or enforced spend caps where available; budget alerts alone do not stop usage.
- Firebase handles email/password sign-in directly. A Cloudflare or Render rule on `/api` cannot rate-limit those password requests. In Firebase Authentication → Settings → User actions, verify email enumeration protection. Keep failed sign-in responses generic; avoid account-only lockouts that could deny access to legitimate users. Review Firebase App Check metrics and test password, OAuth and password reset on mobile and desktop before enforcing App Check for Authentication. Do not upgrade billing to enable a feature without approval.
