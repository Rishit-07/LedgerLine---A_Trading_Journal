CREATE TABLE IF NOT EXISTS streak_monthly_badges (
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  month_start date NOT NULL CHECK (extract(day from month_start) = 1),
  earned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, month_start)
);

INSERT INTO badge_catalog (position, key, category, name, description, steps, target, unit, icon_path)
VALUES (21, 'monthly-quest', 'Community', 'Monthly Quest',
  'Complete any three monthly quests to earn the badge for that month.',
  ARRAY['Review trades on 8 separate days, review 12 closed trades, or record rule checks on 8 trades you review.',
    'The optional Friends quest reaches 40 combined review-day points. Friends are not required.'],
  3, 'quests',
  'M5 6h14v14H5z M5 10h14 M8 3v5 M16 3v5 M9 15l2 2 4-4')
ON CONFLICT (key) DO NOTHING;
