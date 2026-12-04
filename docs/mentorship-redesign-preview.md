# Mentorship redesign preview

## Design direction

- Product: one place for traders to get process feedback or lead a private cohort.
- Character: calm, clear, and practical.
- World: the existing LedgerLine workspace, with its current light and dark surfaces, typography, and accent.
- Moment: the active next step gets the strongest emphasis, rather than decorations.
- Signature: a numbered sequence for each role and a persistent setup checklist.

The redesign takes the role distinction and verification → plan → space progression from the repository's `design/billing-spaces-clubs-design.html` reference. It follows Unslop's restraint without copying the reference's demo pricing or payment methods. The no-role view now presents two clearly different paths; returning students and mentors see context specific to their role. Verified mentors can see exactly what needs to happen next. The redesign preserves application review, member tools, privacy choices, and consent.

## Checkout

- Verified mentors enter Subscriptions with the Mentor plan selected. Students select Pro. An unverified mentor cannot start a Mentor checkout.
- If payment is confirmed, the existing confirmation flow can return users to Mentorship. Reports and Spaces keep their previous destinations. Only known local destinations are accepted.
- A personal invite isn't added to a billing or gateway URL. Students use their original link to finish joining after upgrading.
- The gateway, price and backend entitlement rules are unchanged. The repository's `docs/billing-nowpayments.md` describes the provider test environment.

Local browser fixtures cover roles, consent, the create-space form and the invoice handoff. The build and regression tests run with no production credentials. Live credentials, the hosted checkout, and live payment settlement were not tested. Use a dedicated NOWPayments sandbox environment before release, and confirm the payment callback and restored access.
