# Ledgerline DESIGN.md

The design system for Ledgerline, written in the DESIGN.md format described by [awesome-design-md](https://github.com/voltagent/awesome-design-md) so a coding agent can build consistent screens. This file describes Ledgerline's own look, taken from `frontend/src/styles/tokens.css` and the design pack. It does not copy any other brand. Read it before any UI work, and record deviations in `DEVIATIONS.md`.

## 1. Visual theme and atmosphere
Calm, tactile, neumorphic. Quiet raised and inset surfaces on a cool neutral background, one blue accent, generous space. The product scores process, so the tone is steady and encouraging, never loud about money. Streaks are the one place that uses warm orange, because the design pack does.

## 2. Color palette and roles
Use the reel’s 60/30/10 rule as a hierarchy, not a measured quota: neutral canvas dominates, supporting panels provide separation, and blue is reserved for primary actions, links, focus and selected states.
- Light: canvas `--bg #f6f7fa`, panel `--raised-bg #fff`, inset `--inset-bg #eef1f7`, ink `--ink #182236`, link `--acc #354cc0`, primary fill `--acc-fill #3b50c5`.
- Dark: canvas `--bg #121722`, panel `--raised-bg #1c2433`, inset `--inset-bg #0e141f`, floating `--float-bg #263144`, ink `--ink #e9ebf4`, link `--acc #a0b1ff`, primary fill `--acc-fill #5365d3`.
- Use `--on-acc-fill` on primary fills, not white text on the link token. Use `--up` and `--down` for statuses, not decoration. Keep the existing Streak orange, branded illustrations and featured Pro blue.

## 3. Typography
Sans: Schibsted Grotesk Variable. Mono: IBM Plex Mono for numbers, labels and eyebrows. Big numbers use tabular figures. Headlines tight (`letter-spacing` about -0.03em to -0.045em). Body at 15 to 16px. No em dashes in visible copy.

## 4. Component stylings
The spacing scale uses multiples of 4px. Prefer `--space-*` for component padding and gaps. When two corners visibly track one another, use inner radius = outer radius minus the inset (e.g. account menu: 20px outer, 8px inset, 12px inner). Use `--radius-parent`, `--surface-gutter`, and `--radius-nested` for new pairs. Raised card: `.n-out` (28px); inset card: `.n-in` (20px). Buttons use only `.btn`, `.btn-primary` (blue) and `.btn-secondary`. Pills and chips are inset. Icons are inline SVG with one stroke width. No checkboxes on streak pages; use a small button.

## 5. Layout principles
Workspace pages use the `.ws-card` stack inside `.dash-content`. Max reading width about 1000px for streak pages. Two columns collapse to one under 820px. Use CSS Grid, not flex percentage math.

## 6. Depth and elevation
Three levels: canvas, panels, and floating menus/dialogs. Use surface tone and a visible edge first, then a small shadow for panels or a deeper shadow for floating content. Recessed fields are cut into their layer, not treated as floating cards. Do not add glow to ordinary surfaces; intentional illustrations and the milestone ceremony keep their treatments.

## 7. Do's and Don'ts
Do: state loading, empty and error cases; keep focus rings (`outline: 3px solid var(--acc)`); respect `prefers-reduced-motion`; copy describes only what is built.
Don't: show currency in results, prices or broker names on public surfaces or certificates; add dead buttons; add a second accent; use scroll cues or decorative dots; put secrets or wallet keys in code.

## 8. Responsive behavior
Under 1000px the interface is not zoomed down. Tracks and tables scroll horizontally inside their card. Touch targets at least 40px. On a laptop or desktop with a mouse (1000px and up) `.btn` is compact (34px); `.btn-sm` is 32px. Common actions get a small icon from `button-icons.js`; add `data-no-icon` to opt out. The pendulum and ceremony work with touch and fall back to static text with reduced motion.

## 9. Agent prompt guide
"Build this screen with Ledgerline's neumorphic tokens: `.n-out` cards on `--bg`, `.btn` classes, Schibsted Grotesk and IBM Plex Mono, one blue accent, orange only for streaks. Use `node()` and `button()` from `pages/workspace-ui.js` with textContent only. Add loading, empty and error states, reduced-motion fallbacks, and dark mode. Do not invent features."
