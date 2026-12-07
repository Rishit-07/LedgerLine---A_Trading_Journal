-- Preserve submitted evidence when a DM is removed or a group is disbanded.
ALTER TABLE chat_reports DROP CONSTRAINT IF EXISTS chat_reports_conversation_id_fkey;
ALTER TABLE chat_reports ADD COLUMN IF NOT EXISTS message_id bigint;
CREATE INDEX IF NOT EXISTS chat_reports_open_scope_idx
  ON chat_reports (reporter_id, conversation_id, message_id) WHERE status='open';

-- One private support conversation per report and participant. No message evidence is copied to it.
CREATE TABLE IF NOT EXISTS chat_report_contacts (
  report_id bigint NOT NULL REFERENCES chat_reports(id) ON DELETE CASCADE,
  recipient_role text NOT NULL CHECK (recipient_role IN ('reporter','reported')),
  ticket_id bigint NOT NULL UNIQUE REFERENCES support_tickets(id) ON DELETE CASCADE,
  PRIMARY KEY (report_id, recipient_role)
);

CREATE TABLE IF NOT EXISTS chat_hidden_messages (
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  message_id bigint NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX IF NOT EXISTS chat_hidden_messages_message_idx ON chat_hidden_messages (message_id);
