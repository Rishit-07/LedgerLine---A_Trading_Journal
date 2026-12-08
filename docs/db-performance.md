# Database performance review

| Path | Observed before | Change |
| --- | --- | --- |
| Workspace unread poll | Ran the inbox cleanup, fetched up to 200 inbox rows with per-chat previews, avatars and counts, then counted total unread. | The normal poll now issues one count query. The full inbox still removes disconnected direct chats; the badge excludes those chats even before a cleanup. Existing read, clear, hide, delete and membership rules are preserved. |
| Group creation | Up to 2 checks and 1 member insert per invitee, plus fixed work. | One permission query for all invitees and one member insert for the whole group, within the transaction. Any invalid invitee still rejects the entire request. |
| Group message alerts | One identical sender-profile lookup per recipient. | One shared sender lookup per send. Delivery is still per recipient and retains each recipient's existing notification controls. |
| Billing usage | Seven usage/token queries in sequence. | One usage count statement and one token-state statement. The original window definitions and per-tool enforcement queries remain in use. |

The trade date ranges and chat history already have owner/date and conversation/message indexes. Existing migrations also cover general-community feed ordering, coach time windows, AI tool counts and MT imports; do not duplicate those indexes. Migration 093 adds owner/date indexes just for replay use and mistakes, which lacked matching date-range indexes. In local PostgreSQL-engine fixtures with 50,000 synthetic rows per table, the replay plan switched off its sequential scan and both quota lookups chose their new index. This is a plan check, not a production latency claim.

The migration runner wraps migrations in one transaction, so these are normal additive indexes, not concurrent index builds. On a large existing database, normal index construction can temporarily block writes to the two tables; apply using the normal direct migration workflow at an appropriate time after staging verification.

The MetaTrader per-row import loop still handles ordered deduplication, repair and user-level quotas within one transaction. It was not rewritten as a blind batch insert: a bulk refactor needs fixtures for ordering, near-duplicate identity, retry and row-level reporting before changing those semantics.
