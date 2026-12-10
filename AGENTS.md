# Ledgerline

- Look for and use the relevant official Firebase agent skills before making Firebase changes. Use Firebase Authentication skills for identity and the Firebase Basics skill for project or web app registration.
- Use the Neon and Neon Postgres skills for database setup, schema changes, and migrations. Keep Firebase as the identity provider and Neon Postgres as the application database.
- Keep database connection strings and service credentials in local environment files or the deployment environment. Run database migrations from `database/migrations/`.

- Read `DESIGN.md` before any UI work. It lists the design tokens, components and do/don't rules.

## Kokonut UI

- Check the [Kokonut catalog](https://kokonutui.com/llms.txt) before building an animated or interactive control from scratch.
- Use `npx shadcn@4.24.1 add @kokonutui/<name> -c frontend` from the repo root. The registry is defined in `frontend/components.json`; edit installed source directly. Read component docs as Markdown by appending `.md` to their URL.
- Import `@/styles/kokonut.css` only from the React entry that uses the new component. Keep Preflight out of the existing app and align imported components with DESIGN.md, including both themes and reduced motion.
- Review the installer diff before keeping it. Registry paths, dependencies and any CSS changes should stay within the intended frontend scope.
