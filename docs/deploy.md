# Deploying Ledgerline

Three parts: the static frontend, the Node API, and Postgres. Secrets live only in each host's environment settings, never in the repo or the image.

## 1. Database: Neon
Create a production database (separate from development). Run migrations 031, 032, 040, 050, 051, 052, 053 to 062, or `npm run db:migrate` with `DATABASE_URL` pointing at it.

## 2. API: a container or a Node host
The root `Dockerfile` builds only the API (`docker build -t ledgerline-api .`). It runs as a non-root user, listens on `0.0.0.0:8787`, and has a health check on `/api/health`. It has not been built in this repo's CI yet, so run one build and one start before relying on it. Hosts that build Node directly (Render, Railway) can skip Docker: build command `npm ci --omit=dev -w @ledgerline/backend`, start command `node backend/src/server.js`.

Run **one instance only**. The AI run lock, rate-limit fallback and notification streams are held in memory. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to share rate limits if you ever add a second one.

Required environment: `DATABASE_URL`, `FIREBASE_PROJECT_ID` (plus the Firebase admin credentials you already use locally), `APP_URL`, `PUBLIC_APP_URL`, `FIELD_ENCRYPTION_KEY`, `NEWSLETTER_SECRET`, `MENTOR_IP_HASH_KEY`, `REVIEWER_EMAIL`, an email sender (`RESEND_API_KEY` and `EMAIL_FROM` on your own domain), an AI key (`GROQ_API_KEY` or `OPENAI_API_KEY`), and the `COINPAYMENTS_*` values. Set `TRUST_PROXY=true` only when the API sits behind a proxy you control, and check that rate limits see real visitor addresses.

## 3a. Frontend on Cloudflare Workers (what is deployed)
`frontend/wrangler.jsonc` serves `dist/client` as static assets with `not_found_handling: "single-page-application"`, and `frontend/worker.js` forwards `/api/*` to the API (`API_ORIGIN`, `PROXY_KEY` as Worker variables). Do not add a `_redirects` file with `/page /index.html 200` rules: on Workers they turn into a 307 to `/` and every page link lands on the landing page. Unknown addresses show the app's own 404 page (with `noindex`), not a server 404. Set `REVIEWER_EMAIL=rishitsunku@gmail.com` on the API.

## 3. Frontend: Cloudflare Pages
Build `npm run build` with `SITE_URL=https://your-domain` (and `VITE_TURNSTILE_SITE_KEY` if you use Turnstile). Publish `frontend/dist`. It contains `_headers`, `_redirects` and `404.html`.

**/api forwarding is built.** The browser, the MetaTrader script and the CoinPayments webhook all use the site's own address, so `functions/api/[[path]].js` (a Pages Function) passes `/api/*` to the API. In Pages set:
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
