# BoardUI component trial

Trade History uses an adapted [BoardUI Segmented Control](https://github.com/BoardUI/boardui/blob/c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89/components/base/segmented-control/segmented-control.tsx) for All, Wins, Losses, and Open. It uses LedgerLine's existing design tokens, keyboard focus styling, and the existing filter logic. It falls back to the original controls if the enhancement cannot load. The selected pill follows reduced-motion preferences.

This preview is based on main, independent of the parked Unslop branch. It keeps the search and market controls, charts, layout, and write paths unchanged. The Calendar market selector, mobile Settings navigation, Subscriptions tabs, and Notifications tabs were reviewed as possible candidates and left alone; swapping those controls would not improve this trial.

React Aria and the adapter load only on Trade History. The frontend resolves React and React DOM to one copy so the new controls share the existing renderer. The BoardUI MIT notice is next to the adapted source.
