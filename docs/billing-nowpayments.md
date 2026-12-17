# Billing: NOWPayments (crypto only)

Prices are in US dollars and live in `backend/src/billing-config.js`. The landing page copy is in `frontend/src/landing-pricing.js`; a test keeps the two equal.

| Plan | 1 month | Yearly | 1 month on the second payment (30% off) |
|---|---|---|---|
| Pro | $15 | $149 | $10.50 |
| Mentor | $17.99 | $179 | $12.59 |

**Payment rule (per account, per plan):** the first payment is full price, the second payment is 30% off (any period: 1 month $10.50, 3 months, or a year), and the third and later payments are full price again. There are no free bonus months. Refunded payments do not count. An open quote that already holds the 30% off stops a second tab getting it too. Prepaid periods stack on what the account already has; nothing renews by itself.

**When a plan ends:** a notification 7 days and 1 day before the end date; "plan has ended" when the date passes (3 grace days to extend); then "You are back on the Free plan" once the grace is over, if nothing else keeps the account on a paid plan. The Billing page and the plan-ready screen show "Active until <date>".

## How a payment works
1. The user picks a plan and period. The server picks the price, reserves the order, then opens a hosted NOWPayments invoice in USD (`POST /v1/invoice`, fixed rate, our order id as `order_id`, and our update address as `ipn_callback_url`). The user is sent to the invoice page to choose the coin.
2. NOWPayments calls `POST /api/billing/nowpayments/webhook` (its IPN) as the payment moves along. The server checks `x-nowpayments-sig` (HMAC-SHA512 of the body with its keys sorted, keyed with your IPN secret). The body is only a nudge: it is never trusted for status or amount.
3. The server then fetches the payment from NOWPayments (`GET /v1/payment/{payment_id}`) and credits access only if it is for this order, in USD, at the order's price, status `finished`, and `actually_paid` is not below `pay_amount`. The payment id is saved on the order (migration 065).
4. `partially_paid` is flagged **needs review** (never credited). `confirming`, `confirmed` and `sending` show as confirming. `expired`, `failed` and `refunded` update the order; refunded goes to review. Anything unknown goes to review.
5. A missed update is caught by a sweep every few minutes that re-checks open orders that already have a payment id. An order with no payment id yet has had no coin chosen, so there is nothing to check.
6. Anything unexpected is held as **needs review**. Nothing is credited. A reviewer sees the list at `GET /api/billing/needs-review` and can credit or dismiss, and the action is logged in `admin_audit_log`.

NOWPayments answers an IPN within 3 seconds or retries, so the handler is fast and safe to repeat: a repeated update never credits twice. Optional extra hardening: only accept the IPN from NOWPayments' published server addresses at your host. It never replaces the signature check.

## Database guarantees
- **Atomic:** crediting (access, intro use, invoice, log row) is one transaction. A failure rolls everything back and the webhook returns 503 so NOWPayments retries. A delivery is marked handled only after it succeeded.
- **Consistent:** the database refuses unknown payment states and a paid order with no end date, allows one invoice per order, one webhook per provider and id, and one provider invoice per order.
- **Isolated:** each order is locked `FOR UPDATE`; each account takes an advisory lock when it picks a price or credits, so two tabs cannot both get an intro price, and two deliveries cannot both credit. No database lock is held while calling NOWPayments.
- **Durable:** state is in Postgres; `payment_events` records every change (checkout, webhook, sweep, reviewer).

## Plan lifecycle
- Reminders at 7 days and 1 day before the end, and a notice when the period ends (in-app, plus the existing email reminder).
- 3 days of grace after the end. After that the plan is Free. A mentor space turns read-only and its join links pause (the mentorship sweep handles it).
- Cancelling a mentor plan only stops reminders. Crypto payments are prepaid and cannot be reversed here, so there are no refunds.

## Owner steps
1. Create a NOWPayments merchant account (nowpayments.io), verify it, and create an **API key** (Store settings). In the same area create an **IPN secret key**. Set `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET` and `PUBLIC_APP_URL` (public https) in Render, not in code. There is no address to register: each invoice carries its own update address.
2. Choose which coins you accept and set the payout wallet for each (see `docs/payout-setup.md`).
3. Run migration **065** (`npm run db:migrate`).
4. **Run a test before launch.** NOWPayments has a sandbox with its own keys: set `NOWPAYMENTS_API_BASE=https://api-sandbox.nowpayments.io` and the sandbox keys, pay a test invoice for each plan, and confirm access, the invoice and the receipt. The request and signature code follow NOWPayments' public guides and are covered by tests with a pretend NOWPayments, but have not run against a real account. Then switch to your live keys and remove the base override.
5. Confirm the prices, and have an accountant confirm how GST and invoices apply to USD crypto sales. Set `BILLING_*` variables only after that.
6. Run migrations 031, 032, 040, 050, 051, 052, 053, 054, 055, 056 and 057 if you have not (in that order; rollbacks are in `database/rollback`).
7. Keep the API process running: expired and stuck checkouts are cleaned up by `sweep()` every 5 minutes inside the server. It is skipped when `STREAK_NEON_SCHEDULE=true`, so if you set that, run the maintenance from your own scheduler instead.
8. Set `REVIEWER_EMAIL` and enroll that account in two-step sign-in before opening the admin console.
9. After the first real payment, check the needs-review list and the webhook log before announcing the plans.

## Not built
Refunds, chargebacks and partial-payment top-ups (these go to needs review and are settled by hand), coupons (none by design), a mentor payout system (mentors are not paid through Ledgerline).

## Refunds and the billing admin panel
Crypto cannot be reversed from the app, so a refund is a record plus a manual payment from your own wallet.
- **Where:** open `/billing-admin` while signed in as the reviewer account (`REVIEWER_EMAIL`, with two-step sign-in). It shows paid orders, orders that need a look, and refunds you owe. Search by email, order id or account id.
- **Record a refund:** open an order, enter the amount (never more than was paid, in total), a reason, and the customer's public wallet address if you have it. Tick "End the access this payment gave" only for a full refund; it removes that period immediately, with no grace.
- **Send it yourself:** send the coins from your Trust Wallet to the customer's address, then paste the transaction hash and press "Mark as sent". The customer gets an in-app notice at each step.
- **Safety:** every action is one database transaction on the locked order, repeats of the same form are ignored, and each action is written to `payment_events` and `admin_audit_log`. A sent refund cannot be cancelled. The page never asks for or stores a recovery phrase or private key.
- **Same page:** orders flagged "needs review" (underpaid, overpaid, unknown) can be credited or dismissed there, which uses the existing review endpoint.
- **Not built:** credit-note PDFs for refunds, and a customer-facing "request a refund" button (customers contact support). Refund rows are stored in `billing_refunds` (migration 053).

## Admin console
The admin console is separate from the trading app, at `/admin` and below it: Home (what needs you now), Users, Mentor verification, Support tickets, Billing, Newsletter, Audit log. Only the account whose email is `REVIEWER_EMAIL` can open it. Anyone else, signed in or not, sees the ordinary 404 page. That account is sent to `/admin` when it signs in, and the trading app shows no admin links to anyone. Use a dedicated email for it, not your personal trading account. If `REQUIRE_REVIEWER_MFA=true` and you have not completed two-step sign-in, the console also shows the 404 page.

- **Users**: every registered account with name, email, plan, joined date, last sign-in. Filter Free, Pro, Mentor, search by name, email or account id. Open one to see usage, orders and notes, give a plan for 1 to 366 days, end a paid plan immediately (no grace, no refund; use Billing to refund), suspend or re-enable sign-in (done in Firebase, open sessions stop writing at once, an already-open page can still read for up to an hour), and keep private notes. Every change needs a written reason and is written to the audit log.
- **Mentor verification**: each applicant's live camera photo, profile photo, up to 3 documents, links, SEBI details and history, with approve, ask for more information, reject, renew and revoke. Opening a record writes `mentor_view_proof` to the audit log. Applicants must take the live photo with the camera (no gallery picker) and upload at least one document before they can submit. Images are stored encrypted when `FIELD_ENCRYPTION_KEY` is set. The review is by a person; there is no automatic face matching.
- **Audit log**: append-only list of admin actions, filter by users, mentors, tickets, billing, newsletter.

Run migration **054** (`admin_user_notes`, mentor live photo and documents) before using Users notes or mentor uploads.

## Support tickets (users)
My tickets has a New ticket form (topic, priority, subject, message) that creates the ticket for the signed-in account without the visitor bot check. The Help center form still works for visitors.

## Receipts and rewards
- Billing → Payments & receipts lists every crypto checkout. Paid ones open an animated receipt sheet (also shown right after payment, once the plan-ready screen closes) and download as a PDF.
- Rewards (`/rewards`): journaling-streak milestones (100 days) issue a voucher for 1 month of Pro, claimable for 15 days. Claiming never counts as a payment, so it does not affect the first-payment/second-payment discount rule. Migration **055** adds `reward_vouchers`.
- Certificates are PDFs for every earned badge (process wording only, no results or money).

## Cancelling and coins
- While a checkout is waiting, the payment dialog has **Open secure payment** and **Cancel payment** (`POST /api/billing/cancel`). A payment the network has already seen can't be cancelled. If funds arrive for a cancelled order they are still checked against NOWPayments and credited.
- The coins offered on the NOWPayments page are the ones enabled on your NOWPayments account. Enable the coins you want in the dashboard, and use the sandbox for test coins.

## Checks and safeguards

- A payment is credited only after the server fetches it from NOWPayments and finds it `finished`, for our order, in USD, at the exact price, and paid in full. The notification itself is never trusted.
- Each notification is signed (HMAC-SHA512) and checked in constant time; repeats are ignored, and a repeated or second payment on a paid order cannot extend access twice.
- Buying again adds to the end date you already have (for example 10 Dec plus 1 month plus 3 months). Mentor needs an approved verification first.
- Coming back to the Billing page asks NOWPayments about a started payment, so a late notification never leaves a paid order waiting. The 5-minute sweep does the same for 24 hours.
- A person can open at most 12 checkouts an hour. An open checkout for the same plan and period is reused.
- A reviewer's "Credit the plan" works only on an order that has not already been credited, and is written to the audit log.
- Admin: `/billing-admin` shows paid, waiting, needs-review and returns, each order's NOWPayments payment id, coin paid, receipt and full history.
- `backend/test/billing-flow.test.js` runs the whole flow on a real Postgres when `BILLING_TEST_DATABASE_URL` is set.

A complimentary admin Mentor grant activates immediately and adds the selected days after the latest existing Pro or active Mentor expiry (or today if neither is in the future). It does not create a checkout or invoice. An early end to the complimentary Mentor access does not end prepaid Pro.

## Student seats

A Mentor plan covers up to 20 student seats. A student joins a mentor space free with the mentor's invite. The seat is not stored: it exists only while the student is an active member of an active space whose owner has a live, verified Mentor plan (grace period included). It covers the space only and does not make the account Pro. When the mentor plan lapses past the grace period, the space turns read-only and the seats stop. Change the number in `backend/src/billing-config.js` (`SPONSORED_SEATS`) and `frontend/src/features/mentorship/seats.js`, then update `frontend/index.html`, the Terms and this page; `frontend/test/sponsored-seats-copy.test.js` checks the code and the landing page agree.

### Recover a missed payment update

In **Admin → Billing**, open the order and choose **Recover a missing payment**. Paste the Payment ID from the NOWPayments dashboard. LedgerLine checks the payment with the provider and credits it only if the exact order and invoice match and the full payment finished. A second attempt cannot credit the order twice. This is a manual fallback when no provider update was received.
