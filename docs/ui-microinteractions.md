# UI motion

Letter reveals, trade importing, voice, and special-purpose animations still own their sequences. The shared motion layer adds feedback on top of LedgerLine’s existing components, not a new visual theme.

| Effect | Integration |
| --- | --- |
| Button press | Native buttons, button-style links and disclosures; pointer and keyboard |
| Tab indicator | Accessible tablists and selected segmented controls |
| Number count | Dashboard, shared metric tiles, and Admin overview; exact value remains available to assistive tech |
| Expanding cards | Native details, and marked quick-trade, plan, search, account editor and composer dialogs |
| Magnetic button | Opt in with `data-motion-magnet`, used on the prominent Log a trade control |
| Pointer spotlight | Metric panels; gentle accent only within the panel, not a resting glow |
| Icon morph | Existing shared action icons, when the icon actually changes |
| Expanding button | Shared account trigger, with its label shown on desktop hover or keyboard focus |
| Slide direction | Tab panels, previous/next pages in History and Admin, and forward/back workspace navigation |
| Animated sorting | Club and general-feed replies, keyed to the actual row |
| Drag and drop | Dashboard widget editor, including the accessible move arrows and existing save flow |
| Interruptible motion | Active feedback is replaced; rapid tab switching and navigation don’t queue animations |
| Animated undo | The Sizing Lab flashes the recalculated result of its existing Undo action |

Mouse hover effects are off on touch. Reduced motion disables movement without disabling functionality. Do not put hover-dependent information behind motion or animate irreversible actions as though they can be undone.
