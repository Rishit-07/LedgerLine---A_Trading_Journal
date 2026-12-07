-- A participant's personal clear boundary. The shared messages stay intact.
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS cleared_through_id bigint NOT NULL DEFAULT 0;
