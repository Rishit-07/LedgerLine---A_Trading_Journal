# Ledgerline privacy launch checklist

## What is implemented

- Public Privacy Policy, Terms and Cookie Policy. The Privacy Policy describes the first-party, opt-in page counts, not the unrelated Codex MCP connector. The public support form and signed-in settings link to a data-request or grievance route.
- Versioned signup notice with separate adult self-declaration and terms acceptance/privacy acknowledgment. The server requires this for new journals regardless of how the user signed in, and records the accepted version and server time in the same database statement as account creation. Existing journals are not enrolled again. The record proves what was attested to, not the person's age. No birth date or identity document is collected at signup. Google/Firebase may handle identity data before the journal enrollment step.
- User controls already exist for first-party analytics, local preferences, AI review preferences, newsletter unsubscribe, account export and account deletion. Signup does not opt users into these uses.
- Ledgerline remains adult-only. Do not add child accounts, parental OTP, DOB or child IDs without a separate product/legal review. An OTP by itself does not establish an adult's identity or parental relationship.

## Deployment

Release the Cloudflare frontend and Render API together. No new database migration or environment variable is required; the API role needs INSERT access to the existing `terms_acceptances` table and USAGE on its identity sequence. After rollout, verify a fresh signup in staging and that a legacy account opens its journal without a new prompt.

## Owner and counsel to confirm before approving the policy drafts

- Confirm the operator's legal name, complete service address, grievance officer details and team procedures for handling rights requests, nominations, complaints, retention, backups, incident reporting and requests about a child. Do not claim workflow or retention guarantees that have not been implemented and tested.
- Have counsel review subscription disclosures and refunds, pricing/taxes and invoices, non-waivable consumer rights, liability and dispute terms. Do not change refund eligibility or start new data collection merely to match the video.
- Verify processing locations, vendor and transfer terms, and regional/language notice obligations. Conduct a separate review before adding a third-party analytics or verification provider.
- The DPDP Act and Rules have staggered commencement. Refer to the official [Act](https://www.indiacode.nic.in/indiacode/handle/123456789/22037?view_type=browse), [commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf#page=2) and [2025 Rules](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa). This is an engineering checklist, not a determination of compliance.
