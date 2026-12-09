-- An event may be routed to email or push without appearing in the Inbox.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS in_app_visible boolean NOT NULL DEFAULT true;
