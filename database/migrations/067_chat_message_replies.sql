-- Optional until the normal release migration has run; older APIs continue to work.
ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS reply_to bigint REFERENCES chat_messages(id) ON DELETE SET NULL;
