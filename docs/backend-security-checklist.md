# Backend security checklist

Code review of the 20 controls in [this checklist](https://www.instagram.com/reel/DhFvSKgz6oy/). Code coverage does not establish live provider configuration or guarantee that every route is free of defects.

| # | Control | LedgerLine review |
|--:|---|---|
| 1 | Password storage | Firebase Auth handles passwords. LedgerLine does not store account password hashes. Verify the Firebase password policy separately. |
| 2 | Sign-in throttling | App passkey endpoints are rate-limited and authenticator attempts use a server-side cooldown. Email/password sign-in goes to Firebase directly; app API limits do not cover it. |
| 3 | Token signing keys | Firebase Admin credentials and app signing/encryption keys come from runtime configuration; do not commit them. |
| 4 | Token expiry | Firebase verifies token expiry; authenticator proof expires and is bound to the account and sign-in. |
| 5 | Object access | Keep server-side ownership or membership checks and separate admin authorization. Reviewed account-data and chat download paths; this is not exhaustive endpoint certification. |
| 6 | Input validation | Validate per route after parsing, including sizes, IDs, enums and ownership. JSON parsing alone is not schema validation. |
| 7 | SQL binding | Reviewed paths bind user values as query parameters. Keep identifiers static or allowlisted. |
| 8 | Body and connection limits | JSON handlers cap streamed bytes; reject an oversized declared length immediately too. HTTP timeouts bound slow connections. |
| 9 | CORS | Browser API traffic uses the same-origin Worker. Do not add wildcard CORS or treat CORS as authorization. |
| 10 | Response data | Keep private data tied to the requesting account or membership; use explicit public projections. The Worker rejects unexpected upstream document types. |
| 11 | Database credentials | Deployment credentials are environment variables. Role setup no longer creates a login with a reusable placeholder password. |
| 12 | Database privileges | Use a separately provisioned non-admin runtime login; reserve schema ownership for migrations. Verify the actual deployed role before switching it. |
| 13 | Encryption | Production Postgres uses verified TLS. Application-level encryption covers selected fields when configured; verify deployment, backfill and backups before claiming coverage. |
| 14 | Session fixation | Firebase issues a new sign-in token; app MFA proof is bound to that sign-in. Bulk trade deletion now requires a recent sign-in. |
| 15 | Revocation | Mutations and sensitive downloads recheck Firebase revocation, now including chat files and exports. Ordinary reads follow the existing policy. |
| 16 | Debug in production | The Render blueprint sets production mode. Keep debug settings disabled on the deployed service. |
| 17 | Stack traces | The central handler sends generic unexpected errors. Edge responses no longer forward upstream HTML error pages. |
| 18 | Security headers | The Worker adds restrictive API headers without buffering downloads or notification streams. The separate site-wide CSP rollout still needs browser validation before enforcement. |
| 19 | Dependencies | CI runs npm audit, secret scanning and CodeQL; Dependabot is configured. Check the current CI result rather than assuming the historical audit still applies. |
| 20 | Audit logging | Admin decisions use an audit table. Verify runtime privileges and operational alerting separately; this is not a claim that every application action is audited. |

No provider configuration, secrets, roles, or production rows are changed by this patch.
