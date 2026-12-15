// Count outbound attempts before making them, including retries and failures.
// Independent buckets let one exhausted integration fail without stopping the app.
const minute = 60_000;
const day = 86_400_000;
export const PROVIDER_BUDGETS = Object.freeze({
  OPENAI: [30, 500],
  OPENROUTER: [40, 800],
  GROQ: [40, 800],
  GEOAPIFY: [35, 800],
  TOMTOM: [35, 2_000],
  MODERATION: [40, 1_000],
  UPSTOX_HISTORY: [40, 1_000],
  UPSTOX_CALENDAR: [50, 600],
  FMP_CALENDAR: [25, 180],
  TRADING_ECONOMICS: [20, 180],
});

const reserve = `
local minute = tonumber(redis.call('GET', KEYS[1]) or '0')
local day = tonumber(redis.call('GET', KEYS[2]) or '0')
if minute >= tonumber(ARGV[1]) or day >= tonumber(ARGV[2]) then return 0 end
if redis.call('INCR', KEYS[1]) == 1 then redis.call('EXPIRE', KEYS[1], 120) end
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], 172800) end
return 1
`;
const budgetError = (unavailable = false) => Object.assign(
  new Error(unavailable ? 'Usage controls are temporarily unavailable. Try again later.' : 'This service has reached its usage limit. Try again later.'),
  { status: unavailable ? 503 : 429, code: unavailable ? 'provider_budget_unavailable' : 'provider_budget_exhausted' },
);

function setting(raw, fallback) {
  if (raw == null || raw === '') return fallback;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) return 0;
  return Number(raw);
}

export function createProviderBudget({env = process.env, fetcher = fetch, now = Date.now} = {}) {
  const local = new Map();
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const shared = Boolean(url && token);
  const requiresShared = env.PROVIDER_BUDGET_REQUIRE_SHARED === 'true' || Boolean(url || token);
  const namespace = env.PROVIDER_BUDGET_NAMESPACE?.trim() || 'ledgerline';
  return async function claim(feature) {
    if (!Object.hasOwn(PROVIDER_BUDGETS, feature)) throw new TypeError('Unrecognized provider budget');
    const [defaultMinute, defaultDay] = PROVIDER_BUDGETS[feature];
    const perMinute = setting(env['PROVIDER_BUDGET_' + feature + '_MINUTE'], defaultMinute);
    const perDay = setting(env['PROVIDER_BUDGET_' + feature + '_DAY'], defaultDay);
    if (!perMinute || !perDay) throw budgetError();
    const current = now();
    const minuteSlot = Math.floor(current / minute);
    const daySlot = Math.floor(current / day);
    if (shared) {
      const key = 'provider-budget:{' + namespace + ':' + feature + '}';
      let decision;
      try {
        const response = await fetcher(url.replace(/\/$/, ''), {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(900),
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(['EVAL', reserve, 2, key + ':m:' + minuteSlot, key + ':d:' + daySlot, perMinute, perDay]),
        });
        if (!response.ok) throw new Error();
        const {result} = await response.json();
        if (result !== 0 && result !== 1) throw new Error();
        decision = result;
      } catch { throw budgetError(true); }
      if (!decision) throw budgetError();
      return;
    }
    if (requiresShared) throw budgetError(true);
    const previous = local.get(feature);
    const m = previous?.minuteSlot === minuteSlot ? previous.m : 0;
    const d = previous?.daySlot === daySlot ? previous.d : 0;
    if (m >= perMinute || d >= perDay) throw budgetError();
    local.set(feature, {minuteSlot, daySlot, m: m + 1, d: d + 1});
  };
}

export const claimProviderRequest = createProviderBudget();
