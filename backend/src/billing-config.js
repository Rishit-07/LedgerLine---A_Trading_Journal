/* Every price and billing rule lives here. Prices are in US dollars, in cents. Raised a little from the sample prices ($4.99 / $14.99). Confirm before launch. */
export const PRICES = {
  pro: { monthly: 1500, yearly: 14900, intro: 1050 },      // intro = the price of one month on the second payment: 30% off, rounded to the cent
  mentor: { monthly: 1799, yearly: 17900, intro: 1259 },
};
export const PERIODS = [1, 3, 12];          // months a customer can prepay
export const SPONSORED_SEATS = 20;         // students a Mentor plan covers: they join the space free, and the seat lasts only while the space and the mentor plan are active
export const GRACE_DAYS = 3;                // crypto grace after a period ends
export const INTRO_PERCENT_OFF = 30;
export const QUOTE_MINUTES = 15;            // the hosted checkout locks the price for this long
export const INVOICE_PREPARE_MS = 30_000;  // Allow a retried request to recover the same in-flight reservation.
export const REMIND_DAYS = [7, 1];

/** What buying `months` of `plan` costs, given how many payments the account has already made for that plan.
 *  First payment: full price. Second payment: 30% off (any period). Third and later: full price again.
 *  `intro` is 1 when the discount applies. */
export function priceFor(plan, months, paidBefore = 0) {
  const p = PRICES[plan];
  if (!p || !PERIODS.includes(months)) return null;
  const full = months === 12 ? p.yearly : p.monthly * months;
  if (paidBefore === 1) return { cents: months === 1 ? p.intro : Math.round(full * (100 - INTRO_PERCENT_OFF) / 100), intro: 1 };
  return { cents: full, intro: 0 };
}

/* Plan limits. Free accounts can bring in this many MetaTrader trades per calendar month (UTC); Pro and Mentor have no cap.
   Live sync (the installed bridge) is a Pro feature. Change the number here and nowhere else. */
export const FREE_MT_IMPORTS_PER_MONTH = 25;

/* Monthly use of the analysis tools (calendar month, UTC). Free accounts get a taste; Pro and Mentor get a generous cap that exists to stop abuse.
   replay = replays opened, mistake = new mistake tags, coach = Ask your journal questions. Change the numbers here and nowhere else. */
export const FEATURE_LIMITS = {
  replay:          { free: 5, pro: 150, mentor: 1000 },
  mistake:         { free: 5, pro: 300, mentor: 2000 },
  coach:           { free: 5, pro: 300, mentor: 2000 },
  replay_review:   { free: 2, pro: 60,  mentor: 400 },   // AI review of one closed trade
  mistake_insight: { free: 2, pro: 60,  mentor: 400 },   // AI read of your logged habits
};
export const FEATURE_NAMES = { replay: 'Trade replay', mistake: 'Mistake lab', coach: 'Ask your journal', replay_review: 'AI replay review', mistake_insight: 'AI habit insight' };

/* The AI token wallet shared by Ask your journal, the AI trade review and the AI habit insight.
   Free: a small wallet that refills at midnight IST. Pro: enough for the month, spent at no more than `hour` tokens in any rolling hour (the cooldown).
   Mentor: a very large month and hour. Change the numbers here and nowhere else. */
export const AI_TOKENS = {
  free:   { day: 20_000 },
  pro:    { month: 600_000, hour: 40_000 },
  mentor: { month: 3_000_000, hour: 150_000 },
};

/* Rewards. A journaling-streak badge on this list earns one voucher (once per account per badge). The voucher gives Pro for
   VOUCHER_PRO_MONTHS month and must be claimed within VOUCHER_CLAIM_DAYS days of being issued. Change the numbers here only. */
export const VOUCHER_REWARDS = { 'streak-30': 'pro_discount', 'streak-100': 'pro_month' };   // which reward each streak badge gives
export const VOUCHER_BADGES = Object.keys(VOUCHER_REWARDS);
export const DISCOUNT_BADGES = VOUCHER_BADGES.filter((k) => VOUCHER_REWARDS[k] === 'pro_discount');
export const REWARD_DISCOUNT_PERCENT = 30;   // off one Pro payment, never added on top of the second-payment 30% off
export const REWARD_DISCOUNT_USE_DAYS = 90;  // how long a claimed discount stays usable
export const VOUCHER_CLAIM_DAYS = 15;
export const VOUCHER_PRO_MONTHS = 1;
