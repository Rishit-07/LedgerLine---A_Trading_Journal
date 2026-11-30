-- A second kind of streak reward: a percentage off one Pro purchase. It is claimed like the free month, then applied by checkout.
ALTER TABLE reward_vouchers DROP CONSTRAINT IF EXISTS reward_vouchers_reward_check;
ALTER TABLE reward_vouchers ADD CONSTRAINT reward_vouchers_reward_check CHECK (reward IN ('pro_month', 'pro_discount'));
ALTER TABLE reward_vouchers ADD COLUMN IF NOT EXISTS use_until timestamptz;
ALTER TABLE reward_vouchers ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES report_checkouts(id) ON DELETE SET NULL;
