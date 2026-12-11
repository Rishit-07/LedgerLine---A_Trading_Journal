import { send } from './http.js';

export const LIVE_PATH = '/api/health';
export const READY_PATH = '/api/ready';

export function createHealthHandlers({ query, imageScreeningStatus, onCheck = () => {}, now = Date.now }) {
  let sample;
  let pending;
  const sampleMs = 60_000;

  function checkDatabase() {
    if (pending) return pending;
    if (sample && now() - sample.at < sampleMs) return Promise.resolve(sample.result);
    pending = Promise.resolve().then(async () => {
      let database;
      try {
        await query();
        database = 'ok';
      } catch {
        database = 'unavailable';
      }
      const at = now();
      const result = { database, checkedAt: new Date(at).toISOString() };
      sample = { at, result };
      onCheck(result);
      return result;
    }).finally(() => { pending = undefined; });
    return pending;
  }

  return {
    checkDatabase,
    live(_request, response) {
      return send(response, 200, { status: 'ok', check: 'process', sharedImageScreening: imageScreeningStatus() });
    },
    async ready(_request, response) {
      const { database, checkedAt } = await checkDatabase();
      const ok = database === 'ok';
      return send(response, ok ? 200 : 503, {
        status: ok ? 'ok' : 'database unavailable', check: 'database', checkedAt,
      });
    },
  };
}
