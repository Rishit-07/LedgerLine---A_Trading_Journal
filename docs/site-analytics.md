# Site analytics
Open **Admin → Site analytics** with the existing verified reviewer account and configured MFA. The time ranges cover UTC calendar dates ending today. Existing account, trading activity, plan and newsletter totals stay on the Admin home page.

- Page views start when a visitor opts into **Share anonymous page counts** in Cookie settings. Existing preferences do not opt anyone in. The browser sends one category per visit, with no account, tracking identifier, query, hash, or private slug. Page views are not unique visitors.
- API counts come from completed requests that reached this application, independent of the page-view preference. Known routes are grouped by method; unknown paths share one bucket. Client errors (4xx) and server errors (5xx) are separate. p95 is a histogram estimate, not a precise trace.
- The health tile is the latest application database probe from startup or an explicit /api/ready check. This is not external uptime or hosted-provider monitoring.
- This first version keeps at most 30 calendar dates of aggregate counters in the API process. A restart or redeploy clears them. Nothing is backfilled. No database migration or third-party tracker is required; use a dedicated aggregate store if you need uninterrupted cross-restart history.
