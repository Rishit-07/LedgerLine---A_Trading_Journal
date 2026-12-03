# LedgerLine design preview coverage

Design direction: a working trade journal, not a generic finance dashboard. Use existing indigo, typography and trade-process visuals. Prefer meaningful labels and one clear primary action before adding decoration. Preserve contracts, access rules, consent, trading data, motion preferences and visual design patterns already approved.

Batch 1 is a direction preview. Only routes marked **Checked** were compared in both desktop light and mobile dark using the before and after builds. **Shared change** means the same template changed but the route was not checked separately yet. Other routes must be audited individually; a shared shell is not a substitute.

## Public and entry pages

| Route | Status |
| --- | --- |
| `/` | Checked |
| `/about` | Pending |
| `/support` | Checked |
| `/terms` | Shared change; check independently |
| `/privacy` | Checked |
| `/cookies` | Shared change; check independently |
| `/legal` | Shared change; check independently |
| `/auth` | Checked |
| `/onboarding` | Pending |
| `/streak/share` | Pending |
| `/streak/invite` | Pending |

## Signed-in workspaces

| Route | Status |
| --- | --- |
| `/dashboard` | Pending |
| `/subscriptions` | Pending |
| `/mentor-verification` | Pending |
| `/tickets` | Pending |
| `/notifications` | Pending |
| `/mentorship` | Pending |
| `/mentor/join` | Pending |
| `/journal` | Pending |
| `/history` | Pending |
| `/forecast` | Pending |
| `/calendar` | Pending |
| `/sizing` | Pending |
| `/clubs` | Pending |
| `/coach` | Pending |
| `/plan` | Pending |
| `/mistake` | Pending |
| `/reports` | Pending |
| `/badges` | Pending |
| `/rewards` | Pending |
| `/streak` | Pending |
| `/messages` | Pending |
| `/portfolio` | Pending |
| `/people` | Pending |
| `/spaces` | Pending |
| `/settings` | Pending |
| `/profile` | Pending |

## Admin console

| Route | Status |
| --- | --- |
| `/admin` | Pending |
| `/admin/users` | Pending |
| `/admin/mentors` | Pending |
| `/admin/tickets` | Pending |
| `/admin/chat` | Pending |
| `/admin/billing` | Pending |
| `/admin/newsletter` | Pending |
| `/admin/audit` | Pending |
| `/admin/analytics` | Pending |

## Dynamic templates

| Route | Status |
| --- | --- |
| `/p/*` | Pending |
| `/newsletter/*` | Pending |
| `/clubs/*` | Pending |
| `/spaces/*` | Pending |
| `/community/*` | Pending |

## Redirect compatibility

| Route | Status |
| --- | --- |
| `/billing` | Pending |
| `/settings/billing` | Pending |

Review per page: capture desktop and phone, verify readability in both themes, check primary and keyboard flows, and inspect empty/error states where meaningful. Use fixture accounts, not production trading data. Finish the Unslop pass before the scroll-hero, icon/library, and font experiments. No merge to main until approved.
