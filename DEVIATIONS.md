# Deviations from the design pack

Things built differently from the design boards, or not built. Each needs your decision.

## Mentorship (`Spaces.dc.html`)
- The Mentorship screens use the board's wording but are not a pixel-for-pixel port. Tabs for Battles and a public profile are not built.
- Prompt 12 overrides prompt 05: students join by claim-bound links, not a roster or requests.
- The "18 or older" check is a tick box only.

## Mentor tools
- Not built: AI digest and draft, certificates, cohort challenge leaderboard, public profile and reviews, co-mentors and moderators.
- Live sessions use Google Meet links pasted by the mentor ("Create a Meet" opens meet.new). Creating Meet links automatically needs each mentor to sign in with Google.
- `space_announcements` and `space_assignments` already existed (migration 015), so the new tables are `mentor_announcements` and `mentor_assignments`.

## Billing
- Crypto only, through NOWPayments (changed from CoinPayments on your instruction). Razorpay (UPI, card, net banking) and the old crypto provider were removed on your instruction.
- Prices are USD and were raised a little from the sample: Pro $15 / $149 (two months free against paying monthly), Mentor $17.99 / $179, intro $10.50 / $12.59. The intro price is for one-month purchases only.
- The invoice request, the update signature check and the payment lookup follow NOWPayments' public guides and are tested with a pretend NOWPayments, but have not run against a real or sandbox account. Run a sandbox payment for each plan first (docs/billing-nowpayments.md).
- NOWPayments holds paid funds in its own balance until it pays out to the wallet you set. Ledgerline never holds or sees wallet keys. Check NOWPayments' current fees and payout rules in its dashboard.
- The billing intro card is matt black with champagne accents instead of the pink and blue gradient.

## Ledger bot
- The bot replaces Tally in the streak panel, badge dialog, streak toast, invite page and coach header. These in-card bots look at the cursor, idle and react to clicks, but do not pop in and out (only the bottom-right bot does).
- The bottom-right bot appears on Dashboard, Journal, Badges and the sign-in page, on screens 760px wide and up. On phones only the in-card bots show.
- The setting sits in Settings > Trading rules, as the design places it under Trading.
- The first peek keeps the existing process note or sign-in welcome. Later peeks rotate text-only humor, general trading facts and process prompts without consecutive repeats.

## MetaTrader and Pro locks
- Settings > Brokers (Zerodha, Upstox, Angel One, Dhan, Fyers, CSV radios) is replaced by a MetaTrader panel (report import and optional live sync). The design pack has no MetaTrader screen, so the panel reuses the neomorphic cards and standard buttons.
- The MT5 wizard generates a short-lived code only after install and allow-listing. The updated bridges are source downloads; the changes need MetaEditor compilation and a live desktop demo check. Calendar cells distinguish closed positions from openings and show broker-reported profit in private day details.
- Free import limit of 25 trades a month is my choice, set in `billing-config.js`.
- Replay, Mistake lab and Ask your journal stay open to everyone but are limited per month on the server (Free 5 each, Pro and Mentor 150 / 300 / 300). The numbers are my choice, set in `billing-config.js`.
- Buttons gain a shared hover sheen (primary) and press-in; the plan-ready screen no longer has a Replay button.
- The landing page, About page and FAQ no longer claim Zerodha, Upstox, Angel One, Dhan or Fyers sync, because that was never built; they describe MetaTrader import and Pro live sync only.
- Still open: the onboarding broker step and the `broker_links` table still store the old broker names (no code reads them to sync anything).
- AI trade review (on a trade's chart) and AI habit insight (Mistake lab) are new at your request. Limits and token tiers are my choice, set in `billing-config.js`.

- The explicit trade-import moment uses the approved dark paper statement, prismatic disintegration and perforated receipt. Color is scoped to the artwork; standard controls stay on theme. Pairing waits for a terminal check-in, and reduced-motion users get the same text and results without the animation.
## Voice feedback
- The approved prismatic texture is scoped to active voice controls in Coach and Messages. Reduced-motion users get a static indicator; the rest of both screens stays on theme. Messages measures audio in the browser and the recorder timer stops when the user taps Stop. Coach uses the browser’s speech service and its matching regional language where possible, shows a separate listening preview, and appends only finalized text to the draft. It doesn’t open a second microphone to draw the effect. Coach replies are read aloud only with a local voice.
- Active Coach speech and Messages recording hide composer hints, not drafts. The brighter prismatic colors still stay inside the existing voice control.

## Loading screen, 404 page and hosting
- The Loading board's "Broker trades" row is shown as "MetaTrader trades" and only appears once the account has imported trades. "Mentor notes" only appears when the account has any. Rows use real counts from `/api/opening`; none are invented.
- GSAP is loaded from the npm package (dynamic import) instead of cdnjs, so the CSP needs no extra host. It still loads only on these two screens and not at all with reduced motion.
- `_redirects` has no catch-all, so unknown paths get a real HTTP 404 from `404.html`. This needs a host that honours `_redirects` and `404.html` (Cloudflare Pages and Netlify do).
- `robots.txt`, `sitemap.xml` and the canonical link are written only when `SITE_URL` is set at build time.

## Cookie consent and legal pages
- The banner offers two choices, "Essential only" and "Remember my preferences", because Ledgerline has no analytics or advertising storage. The only optional storage is the theme and the Ledger bot setting. Nothing optional is written before the visitor chooses. A "Cookie settings" link in the landing and legal footers and in Settings reopens it.
- Privacy and Terms were rewritten to match what is built (crypto-only billing, MetaTrader, AI allowances). Bracketed items remain for the operator and a lawyer. `TERMS_VERSION` in `auth.js` was not changed, so existing acceptances stay valid; bump it if you want people to accept again.
- New `/cookies` page (Cookie Policy tab). The spaces approval flag and the notification device ID are listed as essential storage.
- The welcome email uses a new shared layout. Spam placement is mostly a sending-domain issue; see `docs/email-deliverability.md`.

## MetaTrader guided setup
- The bridge scripts now send a heartbeat (an empty trade list) so the panel can show "Connected". Not yet compiled or run in MetaTrader.
- The landing copy no longer says the import works with "any broker"; it says MetaTrader 4 and 5 reports, and notes that live sync needs MetaTrader open or on a VPS.

## Docker and Turnstile
- The `Dockerfile` is for the API only and has not been built here (no Docker engine in the sandbox); the file layout was checked by hand and the server starts and stops at the environment check, as expected.
- Turnstile covers the support and newsletter forms only. Sign-up goes straight to Firebase, so the server cannot block it; App Check is the control there. It is off unless both keys are set.
- `/api` forwarding for production is documented in `docs/deploy.md` but not built.

## Cloudflare Pages forwarder and Render blueprint
- `functions/api/[[path]].js` forwards `/api/*` to the API and sends the visitor address with a shared `PROXY_KEY`; `guard.js` trusts it only when the key matches. Not yet run on a real Pages project.
- `render.yaml` describes the free Docker web service; secrets are entered in Render, never in the file. Not yet run on Render.
- Newsletter, mentorship and mentor-verification IP hashes now use the same address helper.

## Refunds, billing admin and email layout
- Refunds are recorded in the app and paid manually from your own wallet; the app cannot send crypto. There is no customer-facing refund button and no credit-note PDF yet.
- Billing admin now lives in the admin console at `/admin/billing` (the old `/billing-admin` address is gone).
- Billing, mentor, notification, streak and newsletter-confirmation emails now use the shared branded layout. The notification email link fell back to `https://ledgerline.app` when `APP_ORIGIN` was unset; it now uses `APP_URL` first.

## Admin home
- `/admin` is a hub over the existing admin tools, with a "needs you now" list. It is reachable by URL for the reviewer account; there is no menu link. The recommendations are fixed rules over counts (for example, refunds owed come before open tickets), not AI suggestions.

## Separate admin console, user directory and mentor proof
- Admin pages moved from the user app to their own console under `/admin/...` with their own sidebar (design-pack styling, not a design-pack screen). Old addresses `/ticket-admin`, `/billing-admin`, `/mentor-review`, `/newsletter-admin` no longer exist. The admin account is redirected to `/admin` on sign-in and the user app shows no admin links. The "separate account" is the existing `REVIEWER_EMAIL` account; use a dedicated email for it. The console shows the 404 page to anyone else.
- Users page: grant, end plan, suspend and notes. Suspension is Firebase-side; already-open pages can read for up to an hour. Ending a plan does not refund.
- Mentor verification now needs a camera-only live photo and 1 to 3 document images. This is a human comparison, not liveness or face recognition, and the copy says so. Browsers can in principle let a camera be virtual; the check is only as strong as the reviewer's judgement. Privacy Policy updated; `TERMS_VERSION` still not bumped. Existing mentor drafts must add these to submit.
- My tickets now has an in-page New ticket form (the old link only opened the Help center).

## Cloudflare Workers hosting
- The site is deployed as a Worker with static assets, not Pages. `_redirects` rewrites caused a redirect to `/` on every page, so they are no longer written and `wrangler.jsonc` uses single-page-application handling. Result: unknown addresses return the app with HTTP 200 and the in-app 404 page (noindex) instead of a real 404 status.
- Admin account is `rishitsunku@gmail.com` (set `REVIEWER_EMAIL` on the API; the code falls back to the same address).

## Rewards and receipts
- "Chance to win" free Pro is a deterministic voucher earned at the 100-day journaling streak, not a random draw. It gives one month of Pro (with the standard 3-day grace) and must be claimed within 15 days of issue. A Mentor plan holder cannot claim until Mentor ends; the voucher is kept.
- Certificates carry a certificate number but there is no public verification page.
- Certificate artwork is a custom Ledgerline seal per badge category, not the badge icon.

## Devices and sign-in approval
- Device sessions are our own list (migration 057), not Firebase's. Ending a device blocks that browser from the API at once, but it does not cancel its Firebase sign-in. To lock out a stolen sign-in completely, use the admin "Sign out everywhere" (Firebase) after ending the device.
- Approval is opt-in and needs two-step sign-in. With no other active device, the two-step code alone lets a new device in. Approval requests appear under Settings, Devices and as a notification. There is no push to the phone or email prompt.
- Only a coarse place (city, country) and the first part of the IP address are kept for each device.

## Streak page, friends and battles (replaces the streak pop-up)
- The streak is now its own page (/streak) with Personal and Friends tabs, inspired by the reference screens but with our own artwork and wording. Old links to the pop-up (`/dashboard#streak`) and invite links (`?streakInvite=`) redirect to it.
- A streak battle is now a request: the friend gets a notification and must accept or decline (database migration 059). Nothing is staked; whoever journals more days wins.
- Invites, accepted invites, battle challenges and accepted battles send in-app notifications. The sidebar Streak link and the Friends tab show a count of invites and challenges waiting for an answer, refreshed every 30 seconds while the page is open. This is polling, not instant.
- The month calendar shows days journaled, rest days and market-closed days that protected the streak. It does not show freezes the user can buy, because the app has none.

## Clubs community feed
- Clubs opens to a three-column joined-club feed with a compose card and separate text, photo, short video, and article controls. Each club has a cover, an avatar group ordered by role, a member count, and a members view. Owners control rules, roles, and delegated moderation. Existing Discover, Forum, Challenges, and Members views remain. Likes remain separate from challenge check-ins.

## Profile and Settings
- The account hub uses a profile preview and actionable settings rows inspired by the supplied references. LedgerLine tools and settings remain; profile-strength scoring cards are intentionally omitted.
- The account actions and theme switch use one upper-right dropdown in signed-in layouts. Its short opening and closing transitions are disabled under reduced motion. Public pages retain their standalone theme controls.

## Messages
- A Reddit-inspired chronological layout adds an Unread filter, mobile inbox and chat views, drafts while the Messages page remains open, history search and pagination, and quoted replies with a jump to the original.
- One-to-one chats and groups (up to 20), pinning (up to 5), muting, files, images and voice notes, block and report. No voice or video calls (decided with the owner).
- Only people who are connected (People) or share a club, space or mentor space can start a chat; the first chat is a request the other person accepts. Chats end when the connection ends.
- Messages must not contain links or money amounts (process, not profit). Files are stored in Neon, small, and deleted after 30 days. Updates are by polling every 4 seconds. No end-to-end encryption.
- Admin review of reports exists in the API only; the admin console screen is not built yet.

## Landing page: pendulum, Lenis, GSAP, Three.js

- The plain word marquee strip under the hero was replaced by the pendulum section (`#pendulum`). A glossy Ledgerline tile (Three.js, loaded only when the section is near the screen) swings from a cord. The cord is a wiper: left of it shows an answer, right of it shows the next question. Visitors can drag the tile and let go to throw it. A swing is kept alive with a small push, like a clock.
- The seven question and answer pairs describe only what the product does (process score, MetaTrader import, clubs, privacy, free plan). Each links to a section already on the page. No results, prices or broker names appear in them.
- Without WebGL the same physics moves a CSS tile. With reduced motion the section is static text, and the Next question button steps through the pairs. The full list of pairs is in the page for screen readers.
- Lenis smooth scrolling runs on the landing page only, driven by the GSAP ticker so ScrollTrigger stays in sync. It is off for reduced motion, and dialogs keep native scrolling.
- The `Permissions-Policy` header now allows the microphone for this site (`microphone=(self)`), which Messages voice notes need. Camera, location and payment stay blocked.

## Admin message reports, portfolio cover name, Cloudflare guide

- New admin screen `/admin/chat` (Message reports) lists reported chats with the copied messages and lets the reviewer dismiss, mark actioned, or action and block. It only shows the copies saved with each report.
- The portfolio cover name now shrinks to fit long names instead of being clipped.
- `docs/cloudflare-security.md` lists the free Cloudflare settings (TLS, bot mode, rate limit, WAF rules, Access for `/admin`). These are dashboard settings, so they are not applied until someone sets them.

- Pendulum colours: each side of the cord has its own soft tint (answers and questions use different ones), swept by the same wiper as the text. The tint behind a text only changes while that side is hidden at the end of a swing.

- The row under the pendulum (hint, section link, Next question button) was removed at the owner's request. With reduced motion the section shows the first question and answer as static text.

- The streak badge no longer appears in the header of public pages (landing, about, support, legal). Signed-in visitors still see the Dashboard button there. The streak, bell and profile controls belong to the app pages only.

- The Streak page now shows the existing "Badge unlocked" popup for any streak badge not yet seen (on load and after logging a rest day), and marks it seen when dismissed.

- Sharing a badge on the portfolio is a small "Show on portfolio" / "Hide from portfolio" button inside each badge on the Badges page (no checkboxes on the Streak page). The profile page's Badges panel says how many are shown and links to "Choose what to share".

- Pendulum readability: the swing is wider and slower so each question and answer is fully visible at the end of a swing, and each side carries a small "Question" or "Answer" label.

## Streak rewards flow, 30% off Pro, unlock ceremony

- Milestones (7, 14, 30, 60, 100 days) are now a step track on the Streak and Rewards pages instead of a progress bar. Earned steps open an unlock ceremony: the app zooms out, the streak tile flies up and bursts open with confetti, the badge and reward appear, and Keep going zooms back in. With reduced motion it is a plain card.
- New reward: the 30-day badge gives 30% off one Pro payment. It is claimed like the free month (within 15 days), then applied automatically at the next Pro checkout for 90 days. It is never added on top of the second-payment 30% off (the lower price wins, the voucher stays), it only applies to Pro, and an unpaid or expired quote releases it. The 100-day badge still gives one free month of Pro. Migration 060 adds the reward type and the order link.
- `DESIGN.md` records the design system in the awesome-design-md format, from our own tokens. `AGENTS.md` points to it.

- Streak badges, certificates and rewards now need real journaling: a milestone of N days is earned only when at least 40% of N days were a logged or reviewed trade (`ACTIVE_SHARE` in `streak-logic.js`). Rest-day notes still keep the streak alive, but a streak made of rest days alone earns nothing. Badges already earned are kept. The Streak page says what is still needed.
- A streak discount also works when an active Pro plan is extended: paid time is added after the current period ends. A claimed discount stays usable for 90 days. If the next payment already gets the second-payment 30% off, the discount waits and applies to the first payment after that.

## Stronger legal text (General Legal templates)
- Terms and Privacy were extended with clauses adapted from the CC0 General Legal templates (licence and restrictions, ownership, third parties, no-advice, disclaimers, liability cap, indemnity, governing law, general terms; legal basis, rights, transfers). The page credits them. Only statements that match what Ledgerline does were kept.
- Left out on purpose: the US arbitration, class-action waiver and US state notices (they do not fit an India-based operator and would be false promises without a lawyer). Amounts, governing law, city and contact emails stay as bracketed placeholders.
- `TERMS_VERSION` (frontend `auth.js` and backend `account-data.js`) was not bumped: both must change in the same deploy or sign-ups fail. Bump both together if you want everyone to accept again.

## AI tokens and recovery codes
- The usage bar never moved because the page read `tokens.limit` while the server sends `allowance`; fixed. Answers now ask the model for low reasoning effort (hidden reasoning was billed and slow), keep shorter chat history, and the safety check is no longer charged to the person. The Free daily wallet went from 8,000 to 20,000 tokens (`AI_TOKENS` in `billing-config.js`; Plans page and landing copy updated).
- The recovery-codes dialog now downloads a text file instead of copying to the clipboard.

## Notifications redesign
- The inbox now groups by Today, This week and Earlier, with a round filter button (the filters sit behind it), an unread dot, an icon per category and a delete button on every row. New actions on `/api/notifications`: `delete` (one) and `clear_read` (all already read; asks to confirm). Deleted rows cannot be restored.
- The reference design shows a picture on the right of each row. Ledgerline notifications are about you, not other people, so there is no thumbnail or profile photo (nothing invented).
- Notifications about a person (a message, friend invite or battle) show that person's profile photo, or their initials if they have none; billing ones show a card icon. This needed migration `061_notification_actor.sql` (run `npm run db:migrate`). Chat notifications now read "Name sent you a message" and never include the message text.
- Messages in the sidebar shows the unread chat count and now updates straight away when you read a chat, every 15 seconds otherwise, and shows on the Menu button on phones while the menu is closed.

## Dashboard widgets (streak widgets pack)
- The dashboard cards are now widgets: **Customize** shows size (S/M/L), earlier/later arrows, drag, hide, an Add widgets panel, four presets and Reset. Laptop (4 columns) and phone (2 columns) keep separate layouts, saved to the account (`dashboard_layouts`, migration 062, `/api/dashboard-layout`). The server checks known widgets, allowed sizes, no repeats, and that the Pre-trade checklist stays.
- The existing cards were kept and moved, not rebuilt: calendar, performance, risk and limits, recent trades, open positions, checklist. Four compact widgets were added from the same data: journal streak, today's plan, equity in R, rule adherence. The hero and metric row stay above the grid.
- Four more widgets were added, each reading the person's own data: **Mistake lab** (the slips logged in the last 30 days, from the mistakes table), **Next badge** (the closest unearned badge with real progress), **Coming up** (the next 14 days of events from the same calendar feed the Calendar page uses) and **Ledger says**. Ledger says is a plain rule over the dashboard numbers (loss limit used, plan locked, rules followed, streak), not an AI call, so it costs no tokens and says nothing the numbers do not. When there is nothing yet, each widget says so in words (for example "nothing scheduled") instead of showing a blank.
- The grid follows the width it actually has (4 columns wide, 2 narrow). Rows stretch to equal height and a row that would end with empty columns gives them to its last card, so there are no holes however widgets are sized, added or hidden.
- Dragging uses the browser's drag and drop, which does not work by touch; on a phone use the arrow buttons.

## Streak: Friends tab (streak widgets pack)
- The Friends tab follows the boards: Shared streaks, Invite friends (link, WhatsApp / Messages / Email / More, QR with Save image and Scan), Battles and the shared weekly quest. The monthly quest lives under Personal. "You" is your own profile photo (initials if you have none), never the mascot.
- Done as a page with panels, not as the pack's separate full-screen templates: picking a partner, the challenge setup and the invite tabs are the Add new match and Battle panels on the page. Only the finished-day and finished-battle moments are full screen, and each shows once.
- The invite link stays your one personal link (`/streak/invite?...`). The boards show one-use `/j/<token>` links with Active links and Revoke; that needs a token table and is not built, so the page does not claim "one person per link" or an expiry. Anyone with your link can send an invite, which you accept or decline.
- The weekly quest chest is an illustration, not a redeemable prize. That quest still uses 8 combined clean days with one friend. The separate monthly badge uses three rotating journal quests that switch at local midnight, even when unfinished. Each awards one point once per day; reach 30 points in the month to unlock its badge. No new trade is required, and previous badges are kept. The quest layout uses separate progress rows and a single monthly meter with LedgerLine artwork.
- The boards' "Add my clean day" and "High five" buttons are previews with nothing behind them, so they are "Log your day" (a real link), "Send a nudge" and "Continue". A cheer exists only inside a live battle. Nudges say only "keep your rules today" and are limited to one per friend per day.
- Rest days pause a shared streak and a battle for both people. A forfeit ends a battle and marks the other person the winner. Friends and opponents see only whether rules were kept on a day, never trades, results or notes.
- "End" stays on each shared streak row so a friendship can be ended; the boards have no control for it.
- Needs migrations 061 and 062 (notification actor, streak nudges).

## MetaTrader fixes, Sequence plan and the MT5 video
- The Sizing lab is now Kelly and Sequence. Risk of ruin is removed (its tab, its saved risk/events/needed fields, and the mentions on the public pages). The saved preset is win chance, payoff and Kelly fraction only; presets saved earlier still load.
- Sequence is a cash plan like the reference screenshot: initial cash, total trades, expected wins (k) and reward:risk, with Win and Loss buttons, events played, current cash, next risk, take-profit distance and an estimated result. The reference app's exact formula is not known, so the risk per trade is the Kelly fraction for k wins in n trades at your reward:risk (Full, Half or Quarter, Quarter by default), taken from current cash each trade, so it compounds. If there is no edge at those numbers the plan risks nothing and says so. The amounts are in your own units with no currency, are kept on this device only (localStorage, never sent), and are a planning aid, not a prediction.
- MT5 live sync adds up every deal of a position (partial closes, scale-ins) into one trade and sends it when fully closed, converts broker time to UTC using the server's offset, and sends within seconds of a closing deal. Report import asks for the broker's time zone. See docs/metatrader.md for the limits (daylight-saving edge, reversals skipped, duplicate key without broker server).
- The scripts could not be compiled or run here, because there is no MetaTrader in this environment. They must be compiled and tried on a demo account before being relied on.
- The video in Settings > MetaTrader is an explainer drawn with generic windows, not a recording of MetaTrader. It has on-screen captions and no sound.

## Mentorship steps class clash
The mentorship checklist reused `.mt-step`, which the streak track also styles (a connector bar). Mentorship now uses `.mnt-step`/`.mnt-steps`, so the stray bars and centred text are gone.

## Share cards, admin notices, compact buttons
- Share cards are drawn with a three.js medallion (loaded only when the share sheet opens) and fall back to a flat seal with the same icon when WebGL is missing. Badge cards carry only the badge name, date and "Ledgerline".
- WhatsApp, Messages and X open with text only. The picture goes through Save image, Instagram or More (the device share sheet), because those apps cannot take an image from a web link.
- Every admin action on an account (plan added or ended, suspend, restore, sign out everywhere, vouchers, mentor verification decisions) now sends the person a notification. The reason an admin typed is kept in the audit log and is not shown to the person. A plan added by an admin plays the same "You are on Pro" screen once.
- Theme ink mask is measured in the page's zoomed units (0.92 and 0.86 on large screens).
- Buttons are 34px on a mouse-driven screen of 1000px or more and 40px elsewhere; icons come from `button-icons.js`.

## Button visibility and dashboard controls
- The Dashboard layout action uses an indigo outline and a sliders icon; while the editor is open it becomes a filled Done button. It retains a full-size touch target.
- Shared secondary buttons have a visible edge in dark mode. Chat actions and selected pricing controls use the shared accent/foreground pair instead of fixed black or white.
- Icons remain decorative and compact. General navigation and filter choices stay text-first; a specific action can request a glyph with `data-button-icon` or opt out with `data-no-icon`.

## Club invitation sharing
- The reference's illustrated square and share sheet are adapted to LedgerLine's indigo palette and a candlestick illustration. The QR retains a plain white quiet zone and opens only the existing confirmation flow; system sharing targets depend on the device.

## Dashboard overview
- The original dotted overview and floating cards are retained. The monthly result uses signed semantic colors.
- The trading ticker below the overview uses private per-account metrics, with compact spacing, hover and keyboard pause, and static scrolling for reduced-motion settings.

## Club member avatars
- The reference’s overlapping portraits appear directly in Club Members and on Discover cards. Outside the club, previews include only members with a public portfolio and respect the portfolio photo setting.

## Club access and presence
- Public clubs are listed and readable before joining. Private clubs remain unlisted and require approval before posts or replies are visible, including when joining by code. Club presence is opt-in and is shown only to eligible members.

## My posts
- Clubs adds an author-only, newest-first view spanning the General feed and accessible club posts. Every card names its source and links back to the original post.

## File pickers
- Exposed file inputs use a vanilla adaptation of [chatcn Drop Zone on 21st.dev](https://21st.dev/@aadixc0de/components/drop-zone) (MIT), styled with Ledgerline tokens. Native keyboard selection, existing upload checks and already-custom attachment buttons are preserved.

## Dashboard tour
- Adopted a non-blocking, three-step first-run guide with a shortcut to the real trade form, based on the [Appcues tour-pattern guide](https://www.appcues.com/blog/product-tours-ui-patterns). It is claimed once per new account after onboarding, not replayed to existing accounts, and does not send new analytics.

## First-visit page guides
- Every signed-in workspace and reviewer page has a short, non-blocking, task-oriented guide below the page heading. The dedicated onboarding form and the existing three-step Dashboard tour are unchanged. A new account can see each guide once across devices; no new tracking events are sent.
- The trading ticker below the overview uses private per-account metrics, with pause controls and a static scrollable strip for reduced-motion settings.
- Main navigation is now a serif side drawer on laptops (opened from a Menu button in the page toolbar, Instrument Serif links, other links dim on hover) and a bottom pill that opens into a card on phones, copied in spirit from the "Serif side drawer" and "Bottom morphing navigation" patterns in the reference video. Routes, links, Log trade, the daily loss limit card and every page body are unchanged. The sidebar no longer takes a permanent column, so pages are full width. On phones the "Search all pages" button is hidden because the toolbar search is on screen, and Learn and Community links show as small chips.

- The homepage adds a flat, two-tone LedgerLine wordmark and a scroll cue for the second-L reveal. The original hero, section order and shared theme colors are unchanged.
- Club discussions now have the same up/down votes and four reactions as the community feed (migration 078). Existing club likes were copied in as upvotes, and the separate Like button is hidden once votes are available. Replies in both the community feed and club discussions are drawn as one flat thread with a line down the left instead of a card per reply. On wide screens the left and right columns on Clubs home and the right column in a club room stay in place while the middle scrolls. A "Community shortcuts" card (home) and a "Club shortcuts" card (club room) jump to existing views and feed filters. Removing a post or reply is still limited to its author or the club host; role-based moderation is not covered by this change.

## Mentorship redesign (Dec 2026)
- Student home uses a lime accent and scribble thumbnails to follow the reference image; the rest of the app keeps its own palette.
- Level 3 consent now means the full journal (trades, notes, mood, tags). Migration 080 revokes earlier Level 3 grants so students re-confirm.
- Mentors can open a student's own screen ("View as student"); every view is written to the audit log.
- Session links accept Google Meet, Google Chat Space, Microsoft Teams, Zoom and Google Forms links, pasted by the mentor. Students get Google Calendar and .ics buttons.
- Google Meet links now exist behind `VITE_GOOGLE_CLIENT_ID` (see "Google Meet links for sessions" below). Calendar events for students are not created yet.

## Mentor workflow preview
- The student home keeps its existing layout and uses LedgerLine’s theme tokens instead of the standalone lime and pink palette.
- Mentor tools opens first for an existing space. The cohort view highlights pending submissions and the next session; all writes use existing endpoints. No new billing, calendar connection, or sharing permissions.

## Editorial landing experiment
- Public homepage only. It uses a drawn trading notebook, editorial display typography, paper and cobalt surfaces, and restrained input-linked motion in place of the previous introductory effects. Auth, account pages, plan data, and checkout are unchanged.
- Reduced-motion visitors get a static notebook and immediate chapter changes. The covered wordmark and original layout remain available with `/?classic=1` for direct comparison.

### Editorial landing follow-up
- The first pass retained checkout, FAQ and sign-in but condensed the rest. The follow-up restores a question/answer opener, app directory, MetaTrader import, clubs and mentoring, Trader Score explanation, trading styles, privacy and clearly labelled sample stats. The old workflow, questions and statistics fragments still have destinations on this branch.
- The questions use a one-shot paper wipe, the workflow example uses a chapter-change curtain and movement, and the import sheet lifts with native scroll; all content remains available without the effects in reduced-motion mode. Demo values do not connect to a journal or imply returns.
- The Design Shop reference informed a scroll-synced chapter index and a paper-to-cobalt edge; the existing hero notebook rolls along a small arc as the page scrolls. There is no custom scroll engine, playback dependency, or portfolio/game feature.

### Notebook opening and discipline instrument
- The editorial preview now hinges the cover and turns a real CSS leaf along the natural scroll before the paper edge leads into the existing workflow. The separate discipline section contains a damped pendulum, with decisions and risk framing rather than outcomes.
- Labeled sample figures count from zero when visible, clear when they leave view, and replay on return. The existing wordmark reveal covers the dynamic viewport and hands off to the book without leaving the intro wrapper in place. Reduced-motion visitors get a static cover, pendulum, and final figures. The classic homepage, prices, and all sign-in and workspace flows are retained.

### Editorial chapter handoffs
- After the original notebook-to-workflow handoff, paper edges and chapter content respond to native scroll. Links and text remain available, and reduced-motion mode shows the static layout.
- The Questions chapter reuses the classic draggable question-and-answer pendulum, with a pause control and a static list in reduced-motion mode. The separate discipline pendulum is removed. The footer uses the existing LedgerLine characters in a staggered drop when the wordmark comes into view.
- The classic comparison's animation libraries are loaded only when the classic layout is selected. The preview loads the original pendulum's 3D renderer only when its stage enters view.

### Motion within later chapters
- Removed the repeated between-section handoff from the later chapters. The opening notebook-to-workflow movement stays intact. Later visuals animate independently: the tool rules draw, the MetaTrader report opens, standings bars and the score dial fill, workflow tabs stamp into place, and the privacy seal draws.
- The example account retains its labeled sample count-up. The Pro outline and sign-in underline are decorative; FAQ expansion, prices and sign-in keep their existing behavior. All effects honor reduced motion. No additional animation library is loaded.

### Existing brand and editorial hero reveal
- The editorial home link, notebook stamp, and intro use the existing LedgerLine icon asset instead of a redrawn mark. Inspired by the Telha Clarke example in Kopp’s hero reel, the icon and line of display type rise into place; native scroll then lifts the sheet as one piece. The second L fades as an accent rather than acting as a see-through aperture in this preview. The classic comparison, skip, theme toggle, reduced-motion behavior, and later notebook opening stay intact.
- The editorial logo, wordmark, and subtitle now arrive using opacity only. The second L fades in with the first part of native scroll, reaches full opacity before the sheet begins to lift, and no lettering slides or scales during the fade.
- Later illustrations now move with scroll position: the import sheets unfold, club rows align, the score instrument turns toward the reader, the privacy seal presses into place, and sample-account panels unfold in sequence. They reverse on upward scroll. Existing examples, text, native scrolling and reduced-motion fallbacks remain.
- The editorial intro again uses the second-L aperture from main: the stroke centers, then grows to reveal the notebook through the letter instead of lifting the whole sheet. The existing app icon remains above the title. The notebook stays closed until this handoff, and the later scroll scenes are unchanged.
- `?reveal=ink` is an optional editorial experiment based on the ink reel. The letters lead and coded ink pools grow from the second L during the handoff. It uses an SVG mask, not WebGL or video, and does not change the default preview or classic route.

### Asymmetrical hero and workflow arc
- The editorial preview gives the existing notebook the larger side of the hero and groups the headline, description, and primary action on the other side. It retains the original icon, second-L reveal, and optional ink path.
- The Plan, Log, and Review papers turn in a shallow arc as they enter the viewport. Native scroll remains in control, and tapping a paper, using the arrows, keyboard, or swiping the example still selects a step. Scroll does not replace keyboard-focused content or override an explicit selection while visiting the section. Reduced motion uses still cards.
- The editorial workflow cards now travel around a perspective arc rather than tilting in fixed columns. The front card approaches the viewer, the side cards recede, and lighting tracks the same pose. Direct controls ease into a selection; reduced motion keeps a static row.

### Editorial homepage release and rollback
- The redesign is the homepage default. The original view remains available via `/?classic=1`; `/?classic=0` selects the editorial view regardless of which is default. Changing `DEFAULT_LANDING` in `landing-variant.js` can restore the old default without reverting shared app, footer, or consent fixes.
- Editorial chapters have a one-viewport minimum below the sticky header, not a fixed height or a snap point. Longer chapters stay in normal flow. On tall portrait displays, including wider phone viewports requesting the desktop layout, the hero grows its headline and book instead of leaving desktop-sized artwork in a tall field of paper.
- Editorial chapters retain a one-screen minimum with larger laptop visuals and expanded product guidance, including a notebook overview and practical workflow notes. Later chapter dividers ease into place as they enter view; wheel, touch, keyboard and reduced-motion scrolling remain native.
- The chapter minimum uses the stable large browser viewport and the measured sticky header height so mobile browser controls do not resize earlier chapters while the reader is scrolling.
- The editorial landing reuses the classic reading progress bar, the original animated tool wheel, and the classic pointer spotlight on the illustrated tool cards. Native page scrolling and the editorial layout remain in place.

## Public landing
- The default homepage uses the notebook hero over the original landing sections. It uses crisp paper and deep navy instead of the original warm cream and gray; this does not change the signed-in workspace or either landing preview.

## Public Pendulum hero preview
- The original wordmark intro reveals a full-screen powder-blue Q&A pendulum, followed by the Trade Book. The pendulum weight stays upright on its swing; the original questions and the pause-and-read controls remain. The signed-in dashboard is unchanged. The prior homepage remains available with `?hero=notebook`.

- After the Pendulum and Trade Book, the homepage uses the original landing design, scroll animations and responsive behavior. Current authentication, pricing and legal links remain connected. The upright pendulum swings beneath its headlines. The Tool Wheel uses the original delayed fan-out and changes its caption as each card reaches the center.

- The live landing uses chapter-sized, readable type and exhibits without changing the classic motions. The Trade Book shares the chapter backdrop, has a longer two-sided page turn, and the pendulum shows a single scroll cue with a keyboard-accessible pause.

## MetaTrader trades across the app (Dec 2026)
- Dashboard and Calendar now group a person's trades by the timezone in their profile (they were fixed to India time). The market news calendar stays on India time.
- A MetaTrader import adds the markets it used (forex, crypto) to the person's markets, so "My markets" filters do not hide imported trades.
- Trades that arrive without rule checks (imports) get a row of small kept / broken chips in the journal review and trade detail. Pressing a chip cycles not set, kept, broken; only chosen rules are saved. The streak pages otherwise avoid checkboxes, so these are buttons.

## MetaTrader import and live-sync feedback
- The stationary Cloud orb is a status visual only. No microphone, provider adapter, or demo records are used in the app. Report imports show only saved trades; live sync shows newly observed recent imports across the signed-in user's terminals. Results are shown in journal R rather than an assumed cash currency. Reduced motion uses a static orb and updates the list without rolling.
## Dashboard clock (Dec 2026)
- A Clock widget (size S, M or L) is available in Dashboard > Customise. It is not in the default layout; people add it.
- Settings > Clock sets the face (digital rectangle or analog circle), 12 or 24 hours, seconds on or off, and one to four places. Saved in Neon (migration 081, `user_profile.clock_prefs`) so it follows the person across devices.
- Run migration 081 in Neon before using it.

## Read-only MT5 pairing wizard
- Connect MT5 uses one compact three-step Settings card with a timed code and separate terminal and first-import checks. The previous manual setup is retained under a collapsed control. Report import is separate.
- The new bridge is distributed as inspectable MQ5 source until a real MetaEditor build is verified. The video is a captioned illustration, not a desktop recording. MT5 mobile is not supported; plan gates are unchanged.

- MetaTrader accepts up to five reports per selection with one broker time zone, shows results per file, and keeps failed or plan-limited files available for retry. The monthly trade limit and duplicate detection are unchanged. Setup steps no longer inherit the Streak timeline's connector decoration.
- MetaTrader report uploads no longer ask for a broker time zone. Closed imports with a missing or unusable stop are visible as closed with R unavailable, without counting their unknown results in R-based metrics (migration 083).
- Private Dashboard, Journal and Trade History show broker-reported monetary values separately from R. Dashboard sums reported profit only within a known currency, without guessing missing amounts or showing them on shared portfolios. Migration 084 retains broker values; it does not alter journal calculations or access controls.

## Google Meet links for sessions
- Mentors can create a Meet link from the session form with their own Google sign-in (Google Identity Services, `calendar.events` scope). The access token lives in memory for that one call; Ledgerline stores no Google token and uses no client secret.
- The button appears only when `VITE_GOOGLE_CLIENT_ID` is set at build time; otherwise the form keeps the paste-a-link flow and the `meet.new` shortcut. The client ID is public by design, but it is read from the environment, not committed.
- Needs, in Google Cloud: Calendar API enabled; the live site and `http://localhost:5173` under Authorized JavaScript origins; the OAuth consent screen set up. `calendar.events` is a sensitive scope, so until Google verifies the app only listed test users can sign in.
- The CSP in `frontend/scripts/write-headers.mjs` now allows `https://accounts.google.com/gsi/client` for scripts.

## Dashboard monthly headline
- The private dashboard shows broker-reported monthly cash P&L before separate charges in place of the headline R. USD is preferred when present; other currencies stay separate. Missing cash is not shown as zero. This is not an account balance. R-based analytics and public views are unchanged.

## MetaTrader report-only view
- MetaTrader’s report-only view shows the selected file without applying a source filter to the main Dashboard or Calendar. It displays an explicitly reported balance separately from cash P&L, without changing saved trades.

- The Dashboard automatically shows the latest complete import’s explicit statement net P&L. This is the file’s full reporting period, not a monthly estimate. Journal totals remain separate. With no verified statement, the headline uses journal cash before charges, R if no cash is available, or a blank amount when neither is known.


## Shared visual system
- The design pass uses a 4px spacing scale, matching inset corners, and three levels of surface depth. Neutral surfaces now do most of the work; blue is reserved for emphasis. Public landing sections and animations, page structure, workflows and trade calculations are unchanged.

## Monthly personal quests
- Monthly quest cards use LedgerLine's own colors and controls: earn 30 points across daily journal quests to unlock the calendar month's badge. Three quests rotate across reviews, rule checks, notes and moods. Each assigned quest awards one point once per local day; the lineup is fixed until journal midnight. Migration 090 keeps dated action credits without backdating later edits. Prior monthly badges remain earned when a month resets. The Badges shelf shows current progress and the earned months in the Monthly Quest detail.

## Trade review and AI report availability
- Reviews share a bounded provider budget. When the provider is unavailable, Trade History shows a labeled journal checklist and Reports shows a labeled evidence summary, without debiting review credits or saving a substitute AI report.
- Report coverage includes canonical closed trades from manual entry, CSV and MT5, by close date in the journal time zone. Unrecorded rule checks are not scored as kept or broken.

## Touch interaction polish
- The workspace menu and mobile checkout sheet can be swiped closed from their handles; their contents still scroll and Close remains available. Closing checkout does not cancel payment. Re-selecting the exact current workspace page from the phone menu scrolls back to the top without reloading. Common mobile form controls use a readable minimum font size without disabling user zoom.

## Events
- Events is a new section with its own Discover, event page, create, manage, check-in and My events screens. Clubs Discover is unchanged. Nothing in Events shows signals, results or P&L; host messages that look like trade calls are refused.
- A cover is one of six colour themes, not an uploaded image, in this version. Hosting as a club is limited to clubs the person owns. The city comes from a fixed list, so the globe shows city-level pins only; exact venues and meeting links are returned only to going guests and the team.
- Times are entered in the host's own time zone and shown to each guest in theirs. Guests also get a short typed code (LL-XXXXXX) besides the QR ticket.
- A waitlist offer lasts 12 hours and lapses when the event is next opened or changed, not on a timer. There is no separate notifications page for events: they reuse the notification settings and bell, with four new kinds (updates, reminders, messages, hosting).
- The three event emails (confirmed, request received, approved) are separate from notifications. Their calendar links point to the event page and the calendar file there.
- Google Calendar is optional and appears only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set on the server; the .ics file always works. Camera check-in needs https; the code can always be typed.
- Migration 094 adds the Events tables. It is run by hand like the others, and the Events API reports "unavailable" until it has been applied.

## Events editor: intentionally visible error feedback
Invalid fields use the existing error color with a short, localized outline glow and shake when submitted. Reduced motion keeps the outline and inline message without the shake.
- The event page, timeline lists and create screen follow the layout conventions of Luma-style event apps (cover and people on the left, registration card on the right, a dated timeline, option rows when creating). Colours, type and the blue accent stay Ledgerline's. The cover shows the event's day on a colour theme rather than a photo.
- Insights for hosts and co-hosts: signed-in viewers counted once per day (team excluded), sign-ups over 30 days, where everyone stands, conversion, check-in rate, places filled, and totals for choice questions. It needs migration 099 (`event_views`); without it the view count shows n/a and everything else still works. Guest CSV export is for people who may read answers.
- Guest CSV export is built on the server from every confirmed registration (not just the page on screen) and only for people who may read answers. The globe gained a count on cities with several events and a Pause spin / Reset view control, so the idle motion can always be stopped.

- Events, My events: added a List/Calendar month toggle and "Live now" / "Starts in N min|h" tags on event rows. Both are computed in the browser at render time from the event's start and end, so they update on the next render, not live.

- Events: laptop density pass (smaller headings, rows and controls at 1024px and up, two-column lists where there is no side panel). CSS only.

- Events extras. Migration `100_event_extras.sql` adds event_saves, event_feedback and event_follows; the app tolerates it being unapplied (saving, following and feedback answer "not available yet", Discover and My events simply show none).
  - Duplicate opens Create with the original's details and a date one week later; the cover image is not copied.
  - Repeat creates separate events (weekly or monthly, 2 to 12), same local clock time across clock changes, no series link, so each can be edited or cancelled alone.
  - Feedback: checked-in guests only, after the event ends, rating 1 to 5 plus an optional 300 character comment screened for signals and results. Hosts see it without names in Insights.
  - Follow works per host and per club from the event page; Discover gets "From people I follow" and "Saved" filters; My events gets a Saved chip.
  - Share card: public `/api/event-card` returns title, start, time zone and city for live public events only. The Worker now runs first on `/e/<slug>` (not Manage or tickets) and rewrites the page title and description; if the lookup is slow (1.2 s) or fails the normal page is served.
- Events details. Migration `101_event_details.sql` adds event_details (agenda, up to 6 https links, host recap) and event_series. Agenda and links are visible only to going guests and the team; the recap only to going or checked-in guests and the team, and only after the event ends. Posting the first recap notifies those guests once (event update setting). Series are a link between separately created events, created together by Repeat. Waitlist position counts waitlisted registrations by sign-up time. My events shows a host strip (events, guests going, show rate, returning guests) computed from your own events only.
- People: a "From events" tab lists members who were checked in at the same event as you, limited to people with a public portfolio (the same people already in Discover). It needs no migration and is skipped if the Events tables are missing.
- Clubs: the club page shows up to 6 upcoming events for that club (public, plus club-only for members; unlisted never) with a Host an event link for the owner. Read from the Events API; no migration.

## Mobile form actions
- On phones, Events Create/Edit and Edit Profile details keep their existing submit controls within reach. Desktop placement and event confirmation stay unchanged.
- Passkeys (fingerprint, face or screen lock sign-in) were added with our own checks on the server using `@simplewebauthn/server`, because Firebase Auth has no built-in passkey sign-in. After a passkey is verified, the server asks Firebase for a custom sign-in token, so Firebase stays the identity provider. A passkey sign-in counts as both factors, so it skips the authenticator-app code (password and Google sign-ins still ask, device checks still apply, and the reviewer account always keeps its code step). They stay off until `APP_URL` is an HTTPS address and migration 105 is applied.

## Mentor-sponsored student seats
- Replaces the earlier rule that a student needs Pro to join a mentor space. A Mentor plan now covers up to 20 student seats (`SPONSORED_SEATS` in `backend/src/billing-config.js`, mirrored in `frontend/src/features/mentorship/seats.js`; a test keeps them equal). New spaces cannot set a member limit above 20; spaces that already had a higher limit keep it.
- A seat is never stored. It is worked out each time (`sponsoredSeatExistsSql` in `entitlements.js`): the student has an active place in an active space whose owner has a live, verified Mentor plan (3-day grace included). It ends when the student leaves, is removed or paused, or when the space, the verification or the mentor plan stops. No migration is needed.
- A seat covers the mentor space only (joining, taking part, sharing progress). It does not make the account Pro, so AI limits, Trade Replay, MetaTrader live sync and the rest stay as on Free. This is smaller than first proposed (a lower AI allowance for students), so there is no new AI cost.
- Not built: a bigger tier for more than 20 students. Mentors who need more cannot add seats yet.

## Discover map-first and in-app directions
- Discover gets a full map view (Leaflet, OSM tiles, themed with CSS filters) and a phone map preview that loads no tiles. OSM's public tile policy is not meant for heavy traffic, so a paid tile provider is the plan at scale.
- In-app directions are optional: they run only when `EVENT_GEOAPIFY_KEY` is set and the plan includes Routing. They show estimates without live traffic and can differ from Google Maps, so a Google Maps link always stays beside them. The browser location is sent to our server and Geoapify only when Directions is tapped, and is not stored.
- Real tiles, real Geoapify responses and real phone geolocation were only tested with mocks in the sandbox.
- Directions open a full-screen navigation screen (dive-in animation, optional position following) instead of a small panel. Following uses the browser's watchPosition only while the screen is open; spoken prompts use the device voice and can be muted, no live traffic, and rerouting is manual. Tested with mocked routes and positions only.
- Live traffic needs a paid-capable provider key (`EVENT_TOMTOM_KEY`, free tier available). It is built from TomTom's documented response and tested only with mocks, because the sandbox cannot reach TomTom. Check one real route after adding the key. Traffic colours (amber, orange, red) are data colours, not brand colours. A browser page cannot track location when the phone is locked or the page is in the background; that needs a native app.

## Leave-by, parking, travel times
- All of this needs `EVENT_TOMTOM_KEY` and was built from TomTom's documented responses and tested with mocks only (Calculate Route with `departAt`, Search for parking, Matrix Routing v2). Check one real event after the key is live.
- "Events within 30 min / 1 h" uses Matrix Routing results from the Travel times chip, not the Reachable Range API. It only covers events the viewer can see an exact venue for, and is capped at 20 events per request.
- Leave-by is shown in the navigation preview only. Predicted traffic is TomTom's estimate for the hour, not a promise; a 10-minute buffer is added.
- Parking shows nearby car parks, not availability or prices.
- Online events get no map or travel features. A countdown and a viewer-timezone start time for online events were discussed but not built.

## Admin ticket context, button icons and pairing, small security fixes
- Ticket view (`/api/ticket-admin?id=`) now returns a read-only `context` bundle (`backend/src/ticket-context.js`): plan, payments, imports, MetaTrader links, devices, other tickets. Each section fails on its own so unapplied migrations never break the ticket. Quick actions reuse `/api/admin-users` (sign out everywhere, restore, private note), so they stay audited and need confirmation.
- `button-icons.js` has a wider icon vocabulary and pairs buttons that sit together: one blue lead action, white for the rest, red for destructive ones. Groups with tabs, toggles, pagers or no clear lead verb are left alone (`data-no-pair` opts out).
- Event feed/card rate limits use the trusted client address instead of a spoofable header. Privacy copy now mentions OpenStreetMap map tiles.
- CSP is still report-only; enforcing it needs a real-browser check with Firebase sign-in first.
- Admin support fixes: `undo_import`, `revoke_mt_link`, `end_device` and `verify_email` are new `/api/admin-users` actions (reason required, audited, customer notified). The account page gets "Support fixes" and "Admin history"; the ticket panel offers the same fixes. Not added on purpose: resetting two-step sign-in or changing a customer's email or password, because those can hand an account to the wrong person.
- Report a problem from any page: account menu button opens a dialog that creates a Bug ticket with page details (title, heading, query keys, last 15 button labels and pages, failed `/api/` calls as method/path/status, visible alert text) and, only if chosen, a picture. The picture uses the browser's own share-this-tab prompt (no screenshot library added) or a file the person attaches, and is previewed before sending. Hidden on touch devices where tab capture is not offered; they can attach a screenshot instead.
- Audit log has sections (plans, restrictions, support fixes, notes, tickets, mentors, chat, events, billing, newsletter), a time range and "only my actions". Opening a ticket's customer context is itself logged (`ticket_view_context`) because it shows recent trades.
- Support queue: saved replies and a rule-based suggested reply (no AI; it reads the customer's payments, imports, connections and verification), waiting labels (urgent tickets flag after 4 h, others after 24 h), a 30-day problem dashboard (pages, failing requests, topics, first-reply time), and a "Did this fix it?" prompt on resolved tickets. A "no" reopens the ticket. Needs migration `107_ticket_feedback.sql` in Neon; until then the prompt answers fail politely and everything else works.
- Message reports now show how often the reported person was reported before (and acted on) and how many other reports the reporter filed (and dismissed). No message content is added.
- Not built on purpose: ticket assignment, internal comments and merge (one admin today; internal comments would share the customer's message table), two-admin approval (unusable with one admin), two-step reset and email change, and an opt-in "let support look" switch (it would remove the context panel you asked for). Data export and deletion already exist for customers under Settings.
- Full-site audit (Dec 18): public pages scanned with axe in light and dark at phone and desktop width. No horizontal overflow and no contrast failures on real text; the "About" scroll-reveal words read as low contrast only mid-animation. Fixes: admin pages use "n/a" instead of em-dash placeholders, text set at 9 or 10px is now 11px (the import animation and mascot are decorative and unchanged), notification links only navigate to paths on this site. Signed-in pages could not be rendered here (they need Firebase sign-in), so their layout still needs a look on the live site.
