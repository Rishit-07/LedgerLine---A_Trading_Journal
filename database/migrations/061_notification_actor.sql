-- Who a notification is about (the person who sent a message or challenge), so the inbox can show their photo.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_id text;
