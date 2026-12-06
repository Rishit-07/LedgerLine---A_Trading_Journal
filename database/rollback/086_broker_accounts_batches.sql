-- Removes account and batch links. Trades themselves are kept.
ALTER TABLE trades DROP COLUMN IF EXISTS import_batch_id;
ALTER TABLE trades DROP COLUMN IF EXISTS broker_account_id;
DROP TABLE IF EXISTS import_batches;
ALTER TABLE mt_links DROP COLUMN IF EXISTS account_login;
DROP TABLE IF EXISTS broker_accounts;
