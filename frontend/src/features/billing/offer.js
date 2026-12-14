export const periods = [[1, 'Monthly'], [3, '3 months'], [12, 'Yearly']];
export const planNames = { free: 'Free', pro: 'Pro', mentor: 'Mentor' };
export const periodLabel = months => months === 12 ? '12 months' : months === 1 ? '1 month' : '3 months';
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = cents => dollars.format(cents / 100);

export function settledPaymentSummary(state) {
  const term = periods.find(([months]) => months === Number(state.months))?.[1];
  const plan = Object.hasOwn(planNames,state.plan) ? planNames[state.plan] : 'Subscription';
  const price = Number.isSafeInteger(state.price_usd_cents) && state.price_usd_cents > 0 ? money(state.price_usd_cents) + ' USD' : null;
  return [price, `LedgerLine ${plan}${term ? ' ' + term : ''}`].filter(Boolean).join(' · ');
}

/** The server owns pricing. This preview uses its catalog in whole cents and
 * mirrors offer precedence until /checkout or /status returns the order total. */
export function subscriptionOffer(data, plan, months) {
  const p = data.plans[plan];
  const full = months === 12 ? Math.round(p.yearly * 100) : Math.round(p.monthly * 100) * months;
  const second = plan !== 'free' && Number(data.paidCount?.[plan]) === 1;
  const reward = !second && plan === 'pro' && data.discount?.percent;
  const percent = second ? 30 : reward || 0;
  const total = !percent ? full : second && months === 1 ? Math.round(p.intro * 100) : Math.round(full * (100 - percent) / 100);
  const annualSaving = months === 12 ? Math.round(p.monthly * 100) * 12 - full : 0;
  return { full, total, percent, source: second ? 'second' : reward ? 'reward' : null, annualSaving,
    monthlyEquivalent: months > 1 ? Math.round(total / months) : null };
}
