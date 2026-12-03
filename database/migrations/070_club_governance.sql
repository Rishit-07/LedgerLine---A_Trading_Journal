-- Governance lives beside the original clubs schema so older installations can keep serving clubs.
CREATE TABLE IF NOT EXISTS club_governance_rules (
  club_id uuid PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  rules text[] NOT NULL CHECK (cardinality(rules) <= 20)
);

CREATE TABLE IF NOT EXISTS club_roles (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 32 AND lower(btrim(name)) NOT IN ('owner','member')),
  priority integer NOT NULL CHECK (priority BETWEEN 1 AND 100),
  permissions text[] NOT NULL DEFAULT '{}' CHECK (permissions <@ ARRAY['rules','requests','remove','ban']::text[]),
  PRIMARY KEY (club_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS club_roles_name_key ON club_roles (club_id, lower(name));

CREATE TABLE IF NOT EXISTS club_member_roles (
  user_id text NOT NULL,
  club_id uuid NOT NULL,
  role_id uuid NOT NULL,
  PRIMARY KEY (user_id, club_id),
  FOREIGN KEY (user_id, club_id) REFERENCES club_members(user_id, club_id) ON DELETE CASCADE,
  FOREIGN KEY (club_id, role_id) REFERENCES club_roles(club_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS club_member_roles_role_idx ON club_member_roles (club_id, role_id);

CREATE TABLE IF NOT EXISTS club_bans (
  club_id uuid NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  target_priority integer NOT NULL CHECK (target_priority BETWEEN 0 AND 100),
  PRIMARY KEY (club_id, user_id)
);
