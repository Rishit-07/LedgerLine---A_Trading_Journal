# Mentorship redesign preview

## Design direction

- Product: one place for traders to get process feedback or lead a private cohort.
- Character: calm, clear, and practical.
- World: the existing LedgerLine workspace, with its current light and dark surfaces, typography, and accent.
- Moment: the active next step gets the strongest emphasis, rather than decorations.
- Signature: a numbered sequence for each role and a persistent setup checklist.

The redesign takes the role distinction and verification → plan → space progression from the repository's `design/billing-spaces-clubs-design.html` reference. It follows Unslop's restraint without copying the reference's demo pricing or payment methods. The no-role view now presents two clearly different paths; returning students and mentors see context specific to their role. Verified mentors can see exactly what needs to happen next. The redesign preserves application review, member tools, privacy choices, and consent.

## Checkout

- Verified mentors enter Subscriptions with the Mentor plan selected. Students do not buy anything to join: the mentor's plan covers their seat (see `docs/billing-nowpayments.md`, Student seats). An unverified mentor cannot start a Mentor checkout.
- If payment is confirmed, the existing confirmation flow can return users to Mentorship. Reports and Spaces keep their previous destinations. Only known local destinations are accepted.
- A personal invite isn't added to a billing or gateway URL. Students use their original link to finish joining after upgrading.
- The gateway, price and backend entitlement rules are unchanged. The repository's `docs/billing-nowpayments.md` describes the provider test environment.

Local browser fixtures cover roles, consent, the create-space form and the invoice handoff. The build and regression tests run with no production credentials. Live credentials, the hosted checkout, and live payment settlement were not tested. Use a dedicated NOWPayments sandbox environment before release, and confirm the payment callback and restored access.

## Signed-in journeys

The approval screen now returns mentors directly to Mentorship. Verified
mentors see their existing plan and create-space steps, followed by a workspace
for invitations, member progress and waitlist, and the existing Cohort,
Students, Feedback, and Admin tools. List content leads; longer authoring forms
open on demand. Student metrics and feedback scores are laid out for scanning
without exposing anything the API previously hid.

Learners without a mentor enter through an invitation, with rules and sharing
choices grouped before confirmation. After joining, the default view puts
announcements, agenda, sessions, assignments, resources, and feedback together.
Sharing controls, access history, reporting, and leaving are under Sharing &
privacy. Switching mentors still requires reviewing and confirming a new
invite. Waitlisted students see their status and cannot open the learning feed.

This extension uses the existing theme variables, fonts, components, and
server permissions. No new data collection, migration, payment changes, or
new permissions were added. Preview screenshots use fictional fixture data.

## Progress and published materials

Open **Members → View progress** or **Mentor tools → Students**. Progress uses
the existing audited student-detail request, with weekly rule adherence, 30-day
journal days and mistake tags, current and best streak, and optionally shared
results and setup counts. A missing week is labelled N/A, never drawn as a zero.
The cohort heat map keeps its existing minimum of three sharing students.
Students who paused sharing or whose seat or Pro plan ended do not appear in the progress
picker. Frozen spaces do not load progress.

The student’s **My learning** view now includes the welcome message and house
rules, in addition to published announcements, agenda, resources, sessions,
assignments, and their own feedback. Scheduled announcements remain hidden until
publication. The recent-item limits for announcements, assignments, and sessions
match the mentor view; the student can expand their own older feedback within
the recent history. Private notes, reports, other students’ feedback and journal
data, and unearned session links are not added to that view. No schema or billing
changes are required.
