# Admin account controls
Admin Profile is for the signed-in identity (verified email and editable display name); Admin Settings is for two-step sign-in, device sessions, console preferences, and links to the existing audit, moderation, and health screens.

## Design decisions
- Keep identity separate from operational permissions. [Firebase account management](https://firebase.google.com/docs/auth/web/manage-users) treats display-name updates separately from email and security changes. The console uses the same reviewer and two-step checks as the admin endpoints; editing a name or shortcut cannot grant access.
- Show signed-in devices and let administrators revoke other sessions, following [Google's session management example](https://support.google.com/accounts/answer/3067630). No passwords, secrets, or recovery codes are displayed in the profile.
- Make the audit log easy to reach, following [GitHub's organization audit log](https://docs.github.com/en/organizations/keeping-your-organization-secure/managing-security-settings-for-your-organization/reviewing-the-audit-log-for-your-organization). Keep existing permissions and operational actions in their existing tools rather than adding duplicate or unverified controls.
- Pinning a page is a per-account browser preference over an allowlist. The theme follows LedgerLine’s existing preference handling. Two-step setup and device management reuse the existing account services.
