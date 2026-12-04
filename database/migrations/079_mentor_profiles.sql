-- What a mentor chooses to show students: bio, experience, socials and channels.
CREATE TABLE IF NOT EXISTS mentor_profiles (
  user_id text PRIMARY KEY REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  headline text NOT NULL DEFAULT '' CHECK (char_length(headline) <= 100),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 1200),
  years_experience smallint CHECK (years_experience BETWEEN 0 AND 60),
  experience jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(experience) = 'array'),
  socials jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(socials) = 'object'),
  channels jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(channels) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
