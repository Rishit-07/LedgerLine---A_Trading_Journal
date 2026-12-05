-- Keep all minted connection tokens and imported trades usable by the old bridge.
DROP TABLE IF EXISTS mt5_pairing_limits;
DROP TABLE IF EXISTS mt5_pairing_codes;
ALTER TABLE mt_links
  DROP COLUMN IF EXISTS paired_at,
  DROP COLUMN IF EXISTS first_trade_imported_at;
