export const subscriptionsPath = '/subscriptions';

export function legacyBillingRoute(path, search) {
  return path==='/billing'||path==='/settings/billing'||
    (path==='/settings'&&new URLSearchParams(search).get('tab')==='billing');
}

export function subscriptionRedirect(path,search='',hash='') {
  if(!legacyBillingRoute(path,search))return null;
  const params=new URLSearchParams(search);
  if(params.get('tab')==='billing')params.delete('tab');
  return subscriptionsPath+(params.size?'?'+params:'')+hash;
}

// Sign-in only accepts local subscription destinations, never an arbitrary return URL.
export function subscriptionNext(value) {
  if(typeof value!=='string'||!/^\/(?:billing|subscriptions)(?:[?#]|$)/.test(value))return null;
  const url=new URL(value,'https://ledgerline.invalid');
  if(url.origin!=='https://ledgerline.invalid'||!['/billing',subscriptionsPath].includes(url.pathname))return null;
  return subscriptionsPath+url.search+url.hash;
}

// Pricing can request a period, but only the subscription UI creates an order.
export function subscriptionTerm(search) {
  return new URLSearchParams(search).get('term') === 'yearly' ? 'yearly' : 'monthly';
}
export function subscriptionWithTerm(value, term) {
  const path = subscriptionNext(value);
  if (!path) return null;
  const url = new URL(path, 'https://ledgerline.invalid');
  if (term === 'yearly') url.searchParams.set('term', 'yearly');
  else url.searchParams.delete('term');
  return url.pathname + url.search + url.hash;
}

// Billing sources and saved order destinations are both checked against local routes.
export function billingReturnDestination(source) {
  return ['reports','spaces','mentorship'].includes(source) ? '/'+source : subscriptionsPath;
}
export function billingSuccessPath(destination) {
  if (destination === '/reports') return '/reports?welcome=pro';
  if (destination === '/spaces' || destination === '/mentorship') return destination;
  return subscriptionsPath;
}
