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
