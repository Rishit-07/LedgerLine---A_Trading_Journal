# App performance pass

The focus is reducing work that starts before the user needs it. No journal, message history, user profile, permissions, or entitlement response is shared in a cache.

- **Database round trips:** [database audit](db-performance.md). The unread badge uses one count instead of reading and cleaning the inbox. Chat group membership and sender lookup are batched. Billing usage now uses two statements rather than seven while retaining each feature’s existing time window.
- **Indexes:** Migration 093 adds account-and-time indexes for replay quota and mistake usage, leaving existing indexes in place. A PostgreSQL planner test with synthetic data covers both. Production still needs the migration as part of rollout; use the normal migration runner and keep index-build lock time in mind.
- **Caching:** Concurrent readers reuse public exchange holiday/hour lookups for up to two minutes. Replay resolves exact instrument IDs at most once per ten minutes for the same instrument, without sharing distinct trade windows. Failures are retried rather than cached as valid data.
- **Images:** Authenticated chart screenshots wait until their section nears the viewport. The MT5 setup guide requests its poster only on opening; its video waits for playback. Existing eager hero images and user-triggered zooms remain eager. For images already sent inline by an API, lazy decoding does not shrink that response.
- **Immediate actions:** General Community votes, reactions, likes, and bookmarks update while the request is pending, reconcile against the response with a quiet refresh, and roll back after failures. Reads, writes, and ordering still come from the existing server. Trade, account, and destructive actions still wait for confirmation from the server.

These checks prove fewer requests and targeted differences in behavior in local fixtures. They do not measure a production latency or Lighthouse improvement.
