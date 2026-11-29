-- Messages: private chats between people who are already connected, and small groups.
-- Files and voice notes are kept in this database (no separate storage), so they are small and expire after 30 days.
CREATE TABLE IF NOT EXISTS chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('direct','group')),
  title text CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 60),
  direct_key text UNIQUE,                       -- "smaller-uid:larger-uid" so a pair has only one chat
  created_by text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_members (
  conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','request')),   -- request = invited, not yet accepted
  pinned_at timestamptz,
  muted boolean NOT NULL DEFAULT false,
  last_read_id bigint NOT NULL DEFAULT 0,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS chat_members_user_idx ON chat_members (user_id, status);
CREATE TABLE IF NOT EXISTS chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  sender_id text REFERENCES ledgerline_accounts(firebase_uid) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('text','file','voice','system')),
  body text CHECK (body IS NULL OR char_length(body) <= 2000),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_conv_idx ON chat_messages (conversation_id, id);
CREATE TABLE IF NOT EXISTS chat_files (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id bigint NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  mime text NOT NULL,
  size integer NOT NULL CHECK (size BETWEEN 1 AND 3145728),
  seconds smallint,
  data bytea,                                   -- emptied when the file expires or the message is deleted
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_files_message_idx ON chat_files (message_id);
CREATE INDEX IF NOT EXISTS chat_files_created_idx ON chat_files (created_at) WHERE data IS NOT NULL;
CREATE TABLE IF NOT EXISTS chat_blocks (
  blocker_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  blocked_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE TABLE IF NOT EXISTS chat_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  reporter_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  reported_id text REFERENCES ledgerline_accounts(firebase_uid) ON DELETE SET NULL,
  reason text NOT NULL CHECK (reason IN ('spam','harassment','broker-promotion','profit-claims','other')),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  excerpt jsonb NOT NULL DEFAULT '[]',          -- the last few messages, copied at report time so support can review
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','actioned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz
);
CREATE INDEX IF NOT EXISTS chat_reports_status_idx ON chat_reports (status, id);
