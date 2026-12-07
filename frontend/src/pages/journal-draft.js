const fields = ['side', 'symbol', 'market', 'entry', 'stop', 'target', 'mood', 'setup', 'result'];
const uuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const ttl = 4 * 60 * 60 * 1000;

// Only explicit trade inputs are saved; never a token, screenshot, or file path.
export function readJournalFields(form) {
  const values = Object.fromEntries(fields.map(name => [name, form.elements.namedItem(name)?.value ?? '']));
  values.kept = [...form.querySelectorAll('[name="kept"]:checked')].map(check => check.value);
  return values;
}

export function restoreJournalFields(form, values) {
  for (const name of fields) {
    const control = form.elements.namedItem(name);
    if (control?.value !== undefined && typeof values[name] === 'string') control.value = values[name];
  }
  const kept = new Set(Array.isArray(values.kept) ? values.kept : []);
  for (const check of form.querySelectorAll('[name="kept"]')) check.checked = kept.has(check.value);
}

export function journalDraftStore(uid, storage, now = Date.now) {
  const key = uid && `ledgerline:journal-draft:v1:${uid}`;
  const read = () => {
    if (!key || !storage) return null;
    try {
      const draft = JSON.parse(storage.getItem(key));
      if (draft && uuid.test(draft.id) && draft.values && now() - draft.updated < ttl) return draft;
      storage.removeItem(key);
    } catch { /* The draft is optional when storage is unavailable. */ }
    return null;
  };
  return {
    read,
    write(id, values, { uncertain = false, attachment = false } = {}) {
      if (!key || !storage) return false;
      const savedFields = Object.fromEntries(fields.filter(name => typeof values[name] === 'string')
        .map(name => [name, values[name].slice(0, 100)]));
      savedFields.kept = (Array.isArray(values.kept) ? values.kept : [])
        .filter(id => typeof id === 'string' && /^\d{1,18}$/.test(id));
      try {
        storage.setItem(key, JSON.stringify({ id, values: savedFields, uncertain, attachment, updated: now() }));
        return true;
      } catch { return false; }
    },
    clear(id) {
      if (id !== read()?.id) return;
      try { storage.removeItem(key); } catch { /* Storage can be disabled. */ }
    },
  };
}
