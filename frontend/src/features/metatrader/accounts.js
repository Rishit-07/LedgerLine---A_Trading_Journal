/* Accounts and imports: which broker accounts the journal knows, and a way to undo one import or remove one account.
   Deleting a trade also deletes its journal notes, so every delete first asks the server what it would remove and says so. */
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const btn = (text, cls, onclick) => { const b = el('button', text, 'btn ' + cls); b.type = 'button'; b.onclick = onclick; return b; };
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const KINDS = [['unknown', 'Not set'], ['live', 'Live'], ['demo', 'Demo'], ['prop', 'Prop firm']];
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
// Update only the confirmed deletion, preserving every other broker and batch.
export function afterAccountRemoval(state,{kind,id,login}){
  if(kind==='account')return {...state,
    accounts:(state.accounts??[]).filter(a=>String(a.id)!==String(id)),
    batches:(state.batches??[]).filter(b=>login==null||b.accountLogin!==login)};
  if(kind==='batch')return {...state,batches:(state.batches??[]).filter(b=>String(b.id)!==String(id))};
  return state;
}
const removes = (p) => plural(p.trades, 'trade') + (p.withNotes ? ' (' + plural(p.withNotes, 'journal note') + ' will go with them)' : '');

export function createAccountsCard(request, onChange) {
  const card = el('section', undefined, 'n-out mt-broker-card mt-accounts');
  const status = el('p', undefined, 'mt-result'); status.setAttribute('role', 'status');
  const post = (body) => request('/api/metatrader', 'POST', body);

  function confirmBox(row, text, { typed, label, run }) {
    row.querySelector('.mt-confirm-inline')?.remove();
    const box = el('div', undefined, 'mt-confirm-inline'); box.append(el('p', text));
    let input;
    if (typed) {
      input = el('input'); input.className = 'n-in'; input.autocomplete = 'off'; input.spellcheck = false;
      const prompt = el('label', 'Type “' + typed + '” to confirm.');
      prompt.append(input); box.append(prompt);
    }
    const go = btn(label, 'btn-danger', async () => {
      if (typed && input.value.trim() !== typed) { status.textContent = 'Type “' + typed + '” exactly to confirm.'; input.focus(); return; }
      go.disabled = true;
      try { await run(input?.value.trim()); } catch (e) { status.textContent = e.message || 'Could not delete. Try again.'; go.disabled = false; }
    });
    const keep = btn('Keep it', 'btn-secondary', () => box.remove());
    const bar = el('div', undefined, 'mt-actions'); bar.append(go, keep); box.append(bar); row.append(box); (input ?? keep).focus();
  }

  function render(state) {
    const { accounts = [], batches = [] } = state;
    card.replaceChildren(el('h3', 'Accounts and imports'),
      el('p', 'Every imported trade belongs to one broker account and one import, so a wrong file can be undone without touching anything else. Trades you added by hand are never removed here.', 'mt-note'));
    if (!accounts.length && !batches.length) { card.append(el('p', 'Nothing imported yet. Accounts appear here after your first import or live sync.'), status); return; }
    const list = el('ul', undefined, 'mt-rows');
    for (const a of accounts) {
      const li = el('li', undefined, 'mt-row');
      const name = el('span'); name.append(el('strong', a.label || (a.login === 'unknown' ? 'Account not named in the file' : 'Account ' + a.login)),
        el('br'), el('small', [a.login !== 'unknown' ? a.login : null, a.currency, plural(a.trades, 'trade'), a.archivedAt ? 'archived' : null].filter(Boolean).join(' · ')));
      const kind = el('select'); kind.className = 'n-in'; kind.setAttribute('aria-label', 'Account type for ' + (a.label || a.login));
      for (const [v, t] of KINDS) kind.append(new Option(t, v)); kind.value = a.kind;
      kind.onchange = async () => { try { onChange(await post({ action: 'account_update', id: a.id, kind: kind.value })); } catch (e) { status.textContent = e.message; } };
      const rename = btn('Rename', 'btn-secondary', () => {
        const input = el('input'); input.className = 'n-in'; input.value = a.label || ''; input.maxLength = 60; input.placeholder = 'Name, like FTMO challenge'; input.setAttribute('aria-label', 'Account name');
        const save = btn('Save', 'btn-primary', async () => { try { onChange(await post({ action: 'account_update', id: a.id, label: input.value })); } catch (e) { status.textContent = e.message; } });
        name.replaceChildren(input); rename.replaceWith(save); input.focus();
      });
      const archive = btn(a.archivedAt ? 'Restore' : 'Archive', 'btn-secondary', async () => { try { onChange(await post({ action: 'account_update', id: a.id, archived: !a.archivedAt })); } catch (e) { status.textContent = e.message; } });
      const del = btn('Delete…', 'btn-danger', async () => {
        try {
          const p = await post({ action: 'account_delete_preview', id: a.id });
          confirmBox(li, 'This removes the broker account and ' + removes(p) + '. It cannot be undone.', { typed: p.confirmationPhrase ?? p.confirmName, label: 'Delete account and trades',
            run: async (typed) => { const r = await post({ action: 'account_delete', id: a.id,
              ...(p.confirmationPhrase ? { confirmation: typed } : { confirmName: typed }) }); status.textContent = r.removed ? 'Broker account deleted with ' + plural(r.removed, 'trade') + '.' : 'Broker account deleted.'; onChange(null,{kind:'account',id:a.id,login:a.login}); } });
        } catch (e) { status.textContent = e.message; }
      });
      const actions = el('span', undefined, 'mt-row-actions'); actions.append(kind, rename, archive, del);
      li.append(name, actions); list.append(li);
    }
    card.append(list);
    if (batches.length) {
      card.append(el('h4', 'Recent imports'));
      const bl = el('ul', undefined, 'mt-rows');
      for (const b of batches) {
        const li = el('li', undefined, 'mt-row');
        const text = el('span'); text.append(el('strong', b.filename || (b.source === 'live' ? 'Live sync' : 'Imported report')),
          el('br'), el('small', [day(b.createdAt), b.accountLabel || (b.accountLogin && b.accountLogin !== 'unknown' ? b.accountLogin : null),
            plural(b.rowsNew, 'trade') + ' added', b.source === 'live' ? 'verified by your broker' : 'from a file, not verified'].filter(Boolean).join(' · ')));
        const del = btn('Delete this import', 'btn-secondary', async () => {
          try {
            const p = await post({ action: 'batch_delete_preview', id: b.id });
            if (!p.trades) { await post({ action: 'batch_delete', id: b.id }); status.textContent = 'Import deleted.'; onChange(null,{kind:'batch',id:b.id}); return; }
            confirmBox(li, 'This removes ' + removes(p) + ' from this import only. It cannot be undone.', { label: 'Delete import',
              run: async () => { const r = await post({ action: 'batch_delete', id: b.id }); status.textContent = 'Import deleted. Removed ' + plural(r.removed, 'trade') + '.'; onChange(null,{kind:'batch',id:b.id}); } });
          } catch (e) { status.textContent = e.message; }
        });
        li.append(text, del); bl.append(li);
      }
      card.append(bl);
    }
    card.append(status);
  }
  return { card, render };
}
