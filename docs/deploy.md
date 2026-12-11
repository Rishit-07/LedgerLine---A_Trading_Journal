# Deploying Ledgerline

Three parts: the static frontend, the Node API, and Postgres. Secrets live only in each host's environment settings, never in the repo or the image.

## 1. Database: Neon
Use a dedicated production database. Use a pooled `DATABASE_URL` for the API and a direct `DATABASE_URL_UNPOOLED` for `npm run db:migrate`. Give the API role only the table and sequence permissions it uses. Keep schema ownership and migration credentials with the release job.

Before rolling out private-field encryption, confirm that the API and the backfill use the same `FIELD_ENCRYPTION_KEY` from the deployment secret store. Preserve the existing key if any records are already encrypted. Keep a protected recovery copy separately from the database backup. Changing the key in place makes existing ciphertext unreadable.

Take a restorable backup and test the migration and backfill on an isolated database branch first. Confirm the API role has explicit privileges on the tables listed in migration 064, then apply the migration before starting the updated API. Once all API instances are updated, run `npm run encrypt-existing --workspace @ledgerline/backend` with the direct connection and the same key. It processes billing addresses and tax IDs, invoice copies of those fields, mentor proof images, private mentor notes and private admin notes in restartable transactions. Verify that each table completes and repeat the command to validate the encrypted values. Earlier backups retain the data as it existed when they were taken.

Chat quotes and club post likes use migrations 067 and 068. Test on an isolated database first, then apply with the normal direct-connection migration command. If the API uses a separate role, grant it SELECT, INSERT, and DELETE on `club_post_likes`. Existing chat and club functions remain available without these migrations; the new Reply and Like controls stay hidden until their database changes are available.

Club cover uploads, post formats, and governance use migrations 069 and 070. The existing text feed and owner approvals continue working without them. With a separate API role, grant SELECT/INSERT/UPDATE/DELETE on `club_banners`, `club_roles` and `club_member_roles`; SELECT/INSERT on `club_post_details`; SELECT/INSERT/UPDATE on `club_governance_rules`; and SELECT/INSERT/DELETE on `club_bans`. Images are resized to JPEG and videos are limited to 3 MB, with 30 MB total media per uploader. Private club covers and all attachments require current membership.

Migration 071 adds the general community feed to Clubs Home. Only explicitly published general posts are shown there; existing club posts are not copied. If the API uses a separate database role, grant SELECT, INSERT, and DELETE on `community_feed_posts`, `community_feed_replies`, `community_feed_likes`, `community_feed_saves`, and `community_feed_follows`, plus SELECT and INSERT on `community_feed_media`. Existing private club rooms remain available while 071 is pending.

## 2. API: a container or a Node host
The root `Dockerfile` builds only the API (`docker build -t ledgerline-api .`). It runs as a non-root user, listens on `0.0.0.0:8787`, and has a process-only health check on `/api/health`. Production startup checks Postgres once before accepting traffic. Use `GET /api/ready` for an occasional database diagnostic (200 ready, 503 unavailable; the result is sampled at most once a minute per instance). Do not use it as a recurring keepalive. It has not been built in this repo's CI yet, so run one build and one start before relying on it. Hosts that build Node directly (Render, Railway) can skip Docker: build command `npm ci --omit=dev -w @ledgerline/backend`, start command `node backend/src/server.js`.

Run **one instance only**. The AI run lock, rate-limit fallback and notification streams are held in memory. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to share rate limits if you ever add a second one.

Required environment: `DATABASE_URL`, `FIREBASE_PROJECT_ID` (plus the Firebase admin credentials you already use locally), `APP_URL`, `PUBLIC_APP_URL`, `FIELD_ENCRYPTION_KEY`, `NEWSLETTER_SECRET`, `MENTOR_IP_HASH_KEY`, `REVIEWER_EMAIL`, an email sender (`RESEND_API_KEY` and `EMAIL_FROM` on your own domain), an AI key (`GROQ_API_KEY` or `OPENAI_API_KEY`), and the `NOWPAYMENTS_API_KEY` and `NOWPAYMENTS_IPN_SECRET`. Set `TRUST_PROXY=true` only when the API sits behind a proxy you control, and check that rate limits see real visitor addresses.

The market calendar supplements Trading Economics (optional `TRADING_ECONOMICS_KEY`) with the New York Fed monthly U.S. release calendar and the BEA schedule. The Fed calendar needs no key, provides scheduled releases rather than results or breaking news, and is grouped by IST after converting published Eastern times. Keep outbound access to `www.newyorkfed.org` and `apps.bea.gov` enabled on the API host.

## 3a. Frontend on Cloudflare Workers (what is deployed)
`frontend/wrangler.jsonc` serves `dist/client` as static assets with `not_found_handling: "single-page-application"`, and `frontend/worker.js` forwards `/api/*` to the API (`API_ORIGIN`, `PROXY_KEY` as Worker variables). Do not add a `_redirects` file with `/page /index.html 200` rules: on Workers they turn into a 307 to `/` and every page link lands on the landing page. Unknown addresses show the app's own 404 page (with `noindex`), not a server 404. Set `REVIEWER_EMAIL=rishitsunku@gmail.com` on the API.

## 3. Frontend: Cloudflare Pages
Build `npm run build` with `SITE_URL=https://your-domain` (and `VITE_TURNSTILE_SITE_KEY` if you use Turnstile). Publish `frontend/dist`. It contains `_headers`, `_redirects` and `404.html`.

**/api forwarding is built.** The browser, the MetaTrader script and the NOWPayments update address all use the site's own address, so `functions/api/[[path]].js` (a Pages Function) passes `/api/*` to the API. In Pages set:
- Build command `npm ci && npm run build`, build output directory `frontend/dist`, root directory the repository root (so `functions/` is found).
- Variables: `API_ORIGIN` (the Render service address, no trailing slash), `PROXY_KEY` (a secret, `openssl rand -hex 32`), `SITE_URL`, and `VITE_TURNSTILE_SITE_KEY` if used.
- Put the same `PROXY_KEY` on the API. With it, the API trusts the visitor address the forwarder sends, so rate limits see real visitors.
- Pages Functions on the free plan have a daily request limit (check Cloudflare's current number), which is plenty at the start.
- Not yet run against a real Pages project: check sign-in, an upload and the notification stream after the first deploy.

## Render (API), free plan
`render.yaml` at the repo root is a Blueprint. In Render choose New > Blueprint, pick this repo and branch, then fill in each secret under Environment (`sync: false` ones are left blank on purpose). After deploy, copy the service address into Pages as `API_ORIGIN`. Set `APP_URL` and `PUBLIC_APP_URL` to your site address, not the Render one.

## Free-tier note
A free host that sleeps (for example Render free) pauses the 5-minute maintenance (billing sweep, reminders, emails) while asleep. Payments still settle when it wakes. Move to an always-on host once money is coming in.

## Cloudflare bot checks
- **Turnstile** (code is in): create a widget in Cloudflare, put the site key in the frontend build as `VITE_TURNSTILE_SITE_KEY` and the secret on the API as `TURNSTILE_SECRET_KEY`. It protects the support and newsletter forms. Sign-up is handled by Firebase directly, so protect it with App Check (`APP_CHECK_ENFORCE`). If Cloudflare is unreachable the forms let people through.
- **Bot Fight Mode, WAF and rate-limit rules** are dashboard settings, available once the domain is proxied by Cloudflare. Do them after the first deploy.

## Messages (chat)

Messages are stored in the same Neon database (migration 058). Files and voice notes are kept as small database rows (3 MB per file, 1.5 MB per voice note, 30 MB per person) and are deleted after 30 days, so no separate file storage is needed for now. No environment variables are needed. The page asks for new messages every few seconds; it is not instant, and messages are not end-to-end encrypted. Reports appear through `GET /api/chat-admin` (the admin console view is still to be added).

Migration 089 enables monthly quest awards. If the API uses a restricted database role, grant it SELECT and INSERT on `streak_monthly_badges`. Progress can display before migration 089; new badges are recorded after it is applied. The rollback hides the catalog badge without deleting earned monthly records.
