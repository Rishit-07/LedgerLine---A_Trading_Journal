/** Production database clients require a trusted certificate for the requested host. */
export function databaseConnectionString(value, env = process.env) {
  if (env.NODE_ENV !== 'production') return value;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid production database URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new Error('A PostgreSQL host is required in production.');
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error('Production database connections require TLS certificate verification.');
  }
  url.searchParams.set('sslmode', 'verify-full');
  return url.toString();
}
