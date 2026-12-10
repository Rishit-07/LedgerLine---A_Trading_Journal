# Shared image screening

The optional server-side gate checks new still images in chats, community posts and replies, club posts and replies and branding, account profile pictures, and mentor card photos. It runs before saving the image or sending any chat notification. The request to OpenAI contains the normalized image and no account ID, filename, chat text or caption. Chat publishes only the normalized still JPEG that was screened. The gate rejects an image when the image-supported sexual-content category is flagged. If the service is unavailable, returns an unusable response, or times out, the upload does not publish.

This does **not** rescan older content, scan videos, PDFs or text, or send private mentor verification documents, support ticket files, coach uploads or journal screenshots. Animated chat images are rejected while screening is enabled. Automated classification isn't perfect. This is not a dedicated child-safety classifier.

## Setup

1. Review the screening disclosure in the Privacy Policy. Set `SHARED_IMAGE_MODERATION=off` to keep a deploy from screening even if a key is present. Use a dedicated OpenAI project key with only the moderation access needed. OpenAI lists the moderation model as free and supports its API free tier, subject to the documented limits.
2. Store `OPENAI_MODERATION_API_KEY` in the **backend** secret settings, never the frontend, source control or a chat. The key used for optional AI features does not automatically enable this gate.
3. In a staging backend, set `SHARED_IMAGE_MODERATION=openai`. Test an ordinary synthetic profile photo and chat image, a mocked blocked verdict, and provider failure. Keep the production switch off until those checks pass. In production, verify with harmless fixtures or mock results, not users' real photos.
4. In production, the dedicated key enables screening unless `SHARED_IMAGE_MODERATION=off` overrides it. The backend checks OpenAI once at boot using an internally generated neutral image, and exposes only the cached startup check state as `sharedImageScreening` in `/api/health`. Monitor rate limits and false positives. In an outage, leave the gate on to fail closed if the screening policy must continue; setting it to `off` restores unscreened uploads.

[OpenAI Moderation guide](https://developers.openai.com/api/docs/guides/moderation) · [Model and rate limits](https://developers.openai.com/api/docs/models/omni-moderation-latest) · [Render environment variables](https://render.com/docs/configure-environment-variables)

Chat links are clickable once sent in an accepted conversation. The optional **Show preview** action fetches the first link on the server, and only shows an image after normal chat image screening. No thumbnail is downloaded by recipients' browsers from the linked site. HTTP-only, redirecting, unsupported or private sites keep their normal link without a preview. A site may see requests coming from the LedgerLine backend after a user chooses to load its preview.
