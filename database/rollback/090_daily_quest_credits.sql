-- Older app versions ignore this table. Keep earned daily credits for reapplication.
DELETE FROM ledgerline_schema_migrations WHERE name = '090_daily_quest_credits.sql';
