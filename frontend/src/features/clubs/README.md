# Club interface patterns

The three-column feed draws on the user’s LinkedIn and Venture Launcher references: member snapshot, contribution stream, discovery/context, distinct manage and join cards, and a stepped creation flow. Cards, typography, theme tokens and button roles remain LedgerLine’s. No branding, code or image assets are copied from the reference.

The native Club dialogs and cover chooser use a local implementation of the header/body/footer, preview and clear-file patterns shown by [Origin UI’s edit dialog on 21st.dev](https://dev.21st.dev/@originui/components/dialog/edit-profile-dialog) and [ReUI’s cover upload on 21st.dev](https://dev.21st.dev/@sean0205/components/file-upload/cover-upload). No external components, fonts or media endpoints are added.

The roster uses the overlapping ring and overflow treatment of [shadcn's Avatar Group on 21st.dev](https://21st.dev/@shadcn/components/avatar/avatar-group). Opening a club or composer uses a short reveal through the existing Motion package. The motion is skipped when reduced motion is set, and never hides the content while the animation loads.

The Leaderboard is scoped to the active club. It shows real display names/avatars and points from eligible discussion and reply activity: +3 per published discussion, +1 per reply to another author. It does not use trade or journal data. The API requires current club membership and reports only aggregate scores, including the viewer's own rank when outside the top list.

Clubs Home is a general feed for signed-in LedgerLine members, not an aggregation of private club rooms. Post, Blog, and Ask Other Traders publish only after showing their general audience. General replies can attach to another reply and preserve a shareable thread URL. Existing club discussions retain their membership rules.

Threads on the general feed work like a forum: every post and reply has an up/down vote and four reactions (Helpful, Insightful, Well said, Agree), replies nest and can be folded, and a thread sorts by Best, Newest or Oldest. Posts can carry a photo, video or PDF; a reply can carry one image or PDF. PDFs are checked on the server (no scripts, launch actions or embedded files) and are only ever downloaded, never opened in the page. Migration 072 adds the tables; until it is run the feed keeps its likes and hides votes, reactions and PDFs.
