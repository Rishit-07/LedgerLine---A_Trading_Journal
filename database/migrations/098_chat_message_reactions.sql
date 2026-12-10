-- A member can set one reaction per message. Changing it replaces the previous emoji.
CREATE TABLE IF NOT EXISTS chat_message_reactions (
  message_id bigint NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (emoji IN ('❤️','😂','😮','😢','🔥','👍')),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS chat_reactions_by_user_idx ON chat_message_reactions(user_id);

-- Unsend and moderation both soft-delete messages, including during rolling deploys.
CREATE OR REPLACE FUNCTION chat_drop_reactions_after_unsend() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM chat_message_reactions WHERE message_id=NEW.id;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS chat_drop_reactions_after_unsend ON chat_messages;
CREATE TRIGGER chat_drop_reactions_after_unsend
  AFTER UPDATE OF deleted_at ON chat_messages FOR EACH ROW
  WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION chat_drop_reactions_after_unsend();
