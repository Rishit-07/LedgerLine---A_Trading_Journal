// This is a UI affordance, not a rate limit. Firebase still controls actual delivery limits.
export const RESENDS_PER_WINDOW = 2;
export const RESEND_COOLDOWN_MS = 60_000;
export const PROVIDER_COOLDOWN_MS = 180_000;
export const verificationResendKey = uid => 'ledgerline:verification-resend:' + uid;

export function verificationResendState(value, now = Date.now()) {
  const sent = value?.sent === true;
  const capped = Number.isFinite(value?.availableAt) && value.availableAt > now &&
    value.availableAt <= now + PROVIDER_COOLDOWN_MS;
  const hadDeadline = Number.isFinite(value?.availableAt) && value.availableAt > 0;
  const count = Number.isSafeInteger(value?.count) && value.count >= 0 && value.count < RESENDS_PER_WINDOW
    ? value.count : 0;
  return { sent, count: hadDeadline ? 0 : count, availableAt: capped ? value.availableAt : 0 };
}

export function afterVerificationSend(value, now = Date.now()) {
  const previous = verificationResendState(value, now);
  const count = previous.sent ? previous.count + 1 : 0;
  return { sent: true, count: count >= RESENDS_PER_WINDOW ? 0 : count,
    availableAt: count >= RESENDS_PER_WINDOW ? now + RESEND_COOLDOWN_MS : 0 };
}

export function resendTimer(availableAt, now = Date.now()) {
  const seconds = Math.max(0, Math.ceil((availableAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
