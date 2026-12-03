# Club interface patterns

The three-column feed draws on the user’s LinkedIn reference: member snapshot, contribution stream, and discovery/context. Cards, typography, theme tokens and button roles remain LedgerLine’s. No branding, code or image assets are copied from the reference.

The native Club dialogs and cover chooser use a local implementation of the header/body/footer, preview and clear-file patterns shown by [Origin UI’s edit dialog on 21st.dev](https://dev.21st.dev/@originui/components/dialog/edit-profile-dialog) and [ReUI’s cover upload on 21st.dev](https://dev.21st.dev/@sean0205/components/file-upload/cover-upload). No external components, fonts or media endpoints are added.

The roster uses the overlapping ring and overflow treatment of [shadcn's Avatar Group on 21st.dev](https://21st.dev/@shadcn/components/avatar/avatar-group). Opening a club or composer uses a short reveal through the existing Motion package. The motion is skipped when reduced motion is set, and never hides the content while the animation loads.
