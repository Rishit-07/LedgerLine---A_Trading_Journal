# Passkeys

Passkeys let a person sign in with the fingerprint, face or screen lock of a device they already own, instead of typing a password. Only the **public** half of each key is stored, so a leaked database cannot be used to sign in and there is nothing to phish.

## Turn it on
1. Run migration `105_passkeys.sql` in Neon (creates `passkeys` and `passkey_challenges`).
2. Make sure `APP_URL` on the API is the site's real address, starting with `https://`. Passkeys are tied to that address.
   - Override with `PASSKEY_ORIGINS` (comma-separated, up to 5 origins) and `PASSKEY_RP_ID` if the site is reached through more than one hostname, for example `www.example.com` and `example.com` (RP ID `example.com`). Every origin must be HTTPS and must sit under the RP ID.
3. Redeploy. If either step is missing, passkeys switch themselves off: the button on the sign-in page and the section in Settings simply do not appear, and nothing else changes.

A passkey made on one address does not work on another, so staging and live keep separate passkeys.

## What the person sees
- **Sign in:** a "Sign in with a passkey" button under Google. It appears only when the browser supports passkeys and the server has them on. Sign-up does not show it.
- **Settings, Sign-in and security:** a Passkeys list with Add a passkey and Remove. Up to 10 per account. Adding or removing sends a "security" notification.

## How it stays strong
- The device must verify the person (fingerprint, face or PIN). Required when the passkey is created and on every sign-in, and checked again on the server.
- Every challenge is random, used once and expires after 5 minutes. A copied sign-in cannot be replayed.
- A signature is only accepted for this site's own origin and RP ID. A look-alike site gets nothing usable.
- The counter must not go backwards, and a passkey that names a different person than it is saved for is refused.
- Adding or removing a passkey needs a sign-in from the last 10 minutes, and the account's two-step code if it has one.
- A passkey is already two factors: the device, plus the person's fingerprint, face or PIN. So signing in with a passkey does **not** ask for the authenticator-app code again. Password and Google sign-ins still do. The new-device check and suspensions apply either way, and the reviewer account always keeps its authenticator-app step. A disabled account or an unverified email gets no sign-in token.
- The skip works through a `passkey` flag that only our own server can put in the sign-in token. It lasts for that sign-in only, and signing in another way does not carry it over.
- Sign-in endpoints are rate limited, and failures all give the same short message.
- Removing a passkey takes effect at once. Passwords and Google sign-in stay as the backup, so nobody is locked out.

## How it is built
- `backend/src/passkeys.js` (checks with `@simplewebauthn/server`), routes under `/api/passkeys`.
- After a successful check the server asks Firebase for a custom sign-in token, and the browser signs in with it. Firebase stays the identity provider.
- `frontend/src/passkeys.js`, `frontend/src/pages/account-passkeys.js`, the button in `frontend/src/pages/sign-in.html`.
- Tests: `backend/test/passkeys.test.js` uses a software authenticator to try replays, a wrong site, a missing biometric, a forged signature, a rolled-back counter, expired challenges, another person's challenge and disabled accounts. It needs `STREAK_TEST_DATABASE_URL` with migration 105 applied.

## Not covered
Recovering an account when every device and the password are gone goes through the existing sign-in recovery, not passkeys. The first real check on live is one passkey sign-in on a real phone and a real laptop.
