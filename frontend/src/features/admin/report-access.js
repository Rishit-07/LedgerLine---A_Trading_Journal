import { node, button } from '../../pages/workspace-ui.js';

export function reportAccessControls(apply) {
  const details = node('details');
  details.append(node('summary', 'Account safety actions'));
  const reason = node('input', '', 'n-in');
  reason.maxLength = 500;
  const why = node('label', 'Reason for the audit log ', 'ws-stack');
  why.append(reason);
  const days = node('input', '', 'n-in');
  days.type = 'number'; days.min = '1'; days.max = '365'; days.value = '7';
  const duration = node('label', 'Suspension days ', 'ws-stack');
  duration.append(days);
  const row = node('div', '', 'btn-row');
  for (const [label, action, question] of [
    ['Suspend account','account_suspend','Temporarily suspend access to LedgerLine?'],
    ['Ban and remove app access','account_ban','Ban this account from LedgerLine? No account data will be deleted.'],
    ['Revoke this report’s restriction','account_revoke','Revoke the active restriction imposed from this report?'],
  ]) row.append(button(label, () => {
    if (reason.value.trim().length < 5) { reason.setCustomValidity('Enter a reason of at least 5 characters.'); reason.reportValidity(); return; }
    if (action === 'account_suspend' && !days.reportValidity()) return;
    return apply({ action, reason: reason.value.trim(), days: Number(days.value) }, question);
  }));
  reason.addEventListener('input', () => reason.setCustomValidity(''));
  details.append(why, duration, row, node('small', 'A reversal only lifts the restriction recorded by this report. It does not lift a newer decision.'));
  return details;
}
