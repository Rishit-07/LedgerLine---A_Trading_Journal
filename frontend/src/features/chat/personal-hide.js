export const HIDE_UNDO_MS = 8000;

// The workspace request is bound to its authenticated user. Keep pending
// work in memory, across conversations and soft navigation, not in storage.
const queues = new WeakMap();
export function personalHideQueue(request) {
  let queue = queues.get(request);
  if (!queue) {
    queue = createPersonalHideQueue((id, message) =>
      request('/api/chat', 'POST', { action:'hide_message', id, message }));
    queues.set(request, queue);
  }
  return queue;
}

export function createPersonalHideQueue(commit, clock = globalThis) {
  const entries = new Map();
  const listeners = new Set();
  const emit = (id, entry, phase) => {
    for (const listener of listeners) listener(id, entry.message, phase);
  };
  return {
    get: id => entries.get(id),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hide(id, message) {
      if (entries.has(id)) return false;
      const entry = { message, phase:'pending', timer:null };
      entries.set(id, entry);
      entry.timer = clock.setTimeout(async () => {
        if (entries.get(id) !== entry) return;
        entry.phase = 'saving';
        emit(id, entry, 'saving');
        let phase;
        try { await commit(id, message); phase = 'committed'; }
        catch { phase = 'failed'; }
        entries.delete(id);
        emit(id, entry, phase);
      }, HIDE_UNDO_MS);
      emit(id, entry, 'pending');
      return true;
    },
    undo(id, message) {
      const entry = entries.get(id);
      if (entry?.message !== message || entry.phase !== 'pending') return false;
      entries.delete(id);
      clock.clearTimeout(entry.timer);
      emit(id, entry, 'undone');
      return true;
    }
  };
}

export function withoutPersonalMessage(messages, message) {
  if (!message) return messages;
  return messages.filter(m=>m.id!==message).map(m=>m.reply?.id===message
    ? {...m,reply:{id:message,deleted:true}} : m);
}
