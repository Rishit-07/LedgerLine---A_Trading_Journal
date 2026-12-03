# LedgerLine account interface

## Design references

- The supplied Velvet Hearts Profile screenshots inform the left identity card and right one-action-per-row layout. The linked Edit Profile and Settings screenshots inform the live preview, grouped controls, and separation of destructive actions. LedgerLine keeps its own indigo palette, serif display typography, shadow surfaces, and trading identity.
- [Shadcn Studio Account Settings, 21st.dev](https://docs.21st.dev/@clevision/components/shadcn-studio-account-settings-01) informs the responsive section rail and grouping of account, workspace, and privacy controls. LedgerLine uses its own accessible native navigation and existing sections.
- [Origin UI Edit Profile Dialog, 21st.dev](https://dev.21st.dev/@originui/components/dialog/edit-profile-dialog) informs the compact modal header, photo preview, labeled fields, and separate actions. LedgerLine retains its existing file uploader and native dialog, without importing sample component code or dependencies.

## Existing behavior retained

- Profile keeps the real account avatar, display name, markets, Trader Score, clubs, streak, portfolio sharing, badges, and Overview, Performance, and Activity views. There is no profile-strength score or fake follower metric. A shared portfolio shortcut only appears for an existing public or link-visible portfolio.
- Settings routes and section hashes stay valid. The new `#account-edit` alias opens the editor from Profile without adding a route. Profile details and picture save separately via the existing account APIs; previewing an edit does not write it. The photo preview URL is revoked after selection changes or closure.
- Portfolio visibility, notifications and streak preferences, MetaTrader, trading rules, theme, two-step sign-in, devices, data export, deletion confirmation, and billing still use their existing controls. The new sign-out shortcut invokes the authenticated shared sign-out handler.

Profile, Settings, and the editor use a brief entry animation from the project’s existing Motion dependency. Reduced-motion visitors see a static interface, data refreshes do not replay the layout animation, and identity avatars keep equal width and height.

The Devices panel pins the current session and pages the other sessions in groups of five from the existing list API. Individual and confirmed bulk sign-out use the same backend actions.
