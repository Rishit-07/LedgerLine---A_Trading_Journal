# Ledgerline DESIGN.md

The design system for Ledgerline, written in the DESIGN.md format described by [awesome-design-md](https://github.com/voltagent/awesome-design-md) so a coding agent can build consistent screens. This file describes Ledgerline's own look, taken from `frontend/src/styles/tokens.css` and the design pack. It does not copy any other brand. Read it before any UI work, and record deviations in `DEVIATIONS.md`.

## 1. Visual theme and atmosphere
Calm, tactile, neumorphic. Soft raised and pressed surfaces on a warm paper background, one indigo accent, generous space. The product scores process, so the tone is steady and encouraging, never loud about money. Streaks are the one place that uses warm orange, because the design pack does.

## 2. Color palette and roles
Light: `--bg #f3f2ec` page, `--ink #1f1f1c` text, `--mut #6e6d66` and `--sub #5a5953` secondary text, `--acc #4f5bd5` the only accent (buttons, links, focus), `--track #e2e0d6` tracks, `--up #1fa971` and `--down #e5484d` for state only.
Dark: `--bg #141720`, raised `--raised-bg #1f2333`, inset `--inset-bg #10141e`, and text `--ink #e9ebf4`. Use the readable indigo `--acc #928df7` for links and focus. Shared primary buttons use `--acc-fill #695bde` with white text.
Streak orange (streak surfaces only): `#ffd27a` to `#ff8a3d` to `#ff5a1f`, ink on it `#c2410c`.
Soft pastel tints are used only on the landing pendulum. Never invent a second accent elsewhere.

## 3. Typography
Sans: Schibsted Grotesk Variable. Mono: IBM Plex Mono for numbers, labels and eyebrows. Big numbers use tabular figures. Headlines tight (`letter-spacing` about -0.03em to -0.045em). Body at 15 to 16px. No em dashes in visible copy.

## 4. Component stylings
Raised card: `.n-out` (`--surface-raised`, radius 28px). Pressed or input surface: `.n-in` (`--surface-inset`, radius 20px). Buttons use only `.btn`, `.btn-primary` (indigo) and `.btn-secondary`. Pills and chips are inset. Icons are inline SVG with one stroke width. No checkboxes on streak pages; use a small button.

## 5. Layout principles
Workspace pages use the `.ws-card` stack inside `.dash-content`. Max reading width about 1000px for streak pages. Two columns collapse to one under 820px. Use CSS Grid, not flex percentage math.

## 6. Depth and elevation
Depth comes from the paired light and dark shadows in the tokens, never from pure black drop shadows. Tinted glow only on streak orange and the accent. Overlays (the milestone ceremony) use a dark scrim with a glass card.

## 7. Do's and Don'ts
Do: state loading, empty and error cases; keep focus rings (`outline: 3px solid var(--acc)`); respect `prefers-reduced-motion`; copy describes only what is built.
Don't: show currency in results, prices or broker names on public surfaces or certificates; add dead buttons; add a second accent; use scroll cues or decorative dots; put secrets or wallet keys in code.

## 8. Responsive behavior
Under 1000px the interface is not zoomed down. Tracks and tables scroll horizontally inside their card. Touch targets at least 40px. On a laptop or desktop with a mouse (1000px and up) `.btn` is compact (34px); `.btn-sm` is 32px. Common actions get a small icon from `button-icons.js`; add `data-no-icon` to opt out. The pendulum and ceremony work with touch and fall back to static text with reduced motion.

## 9. Agent prompt guide
"Build this screen with Ledgerline's neumorphic tokens: `.n-out` cards on `--bg`, `.btn` classes, Schibsted Grotesk and IBM Plex Mono, one indigo accent, orange only for streaks. Use `node()` and `button()` from `pages/workspace-ui.js` with textContent only. Add loading, empty and error states, reduced-motion fallbacks, and dark mode. Do not invent features."
