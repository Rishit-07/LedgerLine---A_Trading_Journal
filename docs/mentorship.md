
## Automatic checks on applications
Reviewers see a check summary beside every application and a full list when they open one. The checks only point out where to look. Nothing is approved, declined or hidden automatically, and a failed check never blocks the queue.
- **Proof:** live camera photo, photo ID, proof of teaching.
- **Wording:** promised returns (guarantee, sure shot, risk free) is flagged as look closely. Tips, signals, calls or paid groups are flagged to check.
- **Links:** shortened links and chat group links are flagged. Insecure and repeated links are noted.
- **Registration:** a SEBI number that is not INA or INH followed by 9 digits, or a verification link not on sebi.gov.in, is flagged. A well formed number reminds the reviewer to check the register. The number is not checked against the register automatically.
- **Other records:** the same phone number or evidence link on another application, open student reports, earlier declines and long waits.
- The queue has a "Show closer look first" button. The default order is unchanged.
- Computed when the page loads from existing columns, so no migration is needed. The rules are in `backend/src/mentor-triage.js`.
