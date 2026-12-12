/* A page can be remounted without a reload. Keep acknowledgments in memory when
   browser storage is blocked, and persist them when storage is available. */
const acknowledged = new Set();
const stores = [() => globalThis.localStorage, () => globalThis.sessionStorage];
const key = (uid, id) => 'fr:battle-result:' + uid + ':' + id;

function stored(name) {
  return acknowledged.has(name) || stores.some((storage) => {
    try { return storage()?.getItem(name) === '1'; } catch { return false; }
  });
}

export function rememberBattleResult(uid, id) {
  const name = key(uid, id);
  acknowledged.add(name);
  for (const storage of stores) {
    try { storage()?.setItem(name, '1'); } catch { /* keep the in-memory acknowledgment */ }
  }
}

export function nextBattleMoment(uid, battles) {
  const completed = battles.filter((battle) => battle.status === 'completed');
  const legacy = completed.findIndex(({ id }) => stored('fr:battle:' + id));
  const migrated = completed.some(({ id }) => stored(key(uid, id)));
  const candidates = !migrated && legacy >= 0 ? completed.slice(0, legacy) : completed;
  // Ending your own battle is already explicit. Don’t interrupt future visits
  // with that result, even after browser storage is cleared.
  const next = candidates.find(({ id, forfeited }) => forfeited !== 'me' && !stored(key(uid, id)));
  // Show only the most recent unseen result in this snapshot, not a backlog
  // of full-screen dialogs every time Friends is reopened or refreshed.
  for (const { id } of completed) {
    if (!stored(key(uid, id))) rememberBattleResult(uid, id);
  }
  return next;
}
