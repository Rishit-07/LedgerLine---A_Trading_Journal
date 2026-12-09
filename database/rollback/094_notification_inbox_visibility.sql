-- Run only after rolling back the dispatcher. Remove external-only event records
-- before dropping the flag so they never appear in an older Inbox.
DELETE FROM notifications WHERE in_app_visible=false;
ALTER TABLE notifications DROP COLUMN IF EXISTS in_app_visible;
