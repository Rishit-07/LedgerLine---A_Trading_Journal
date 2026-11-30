DELETE FROM reward_vouchers WHERE reward = 'pro_discount';
ALTER TABLE reward_vouchers DROP COLUMN IF EXISTS order_id;
ALTER TABLE reward_vouchers DROP COLUMN IF EXISTS use_until;
ALTER TABLE reward_vouchers DROP CONSTRAINT IF EXISTS reward_vouchers_reward_check;
ALTER TABLE reward_vouchers ADD CONSTRAINT reward_vouchers_reward_check CHECK (reward IN ('pro_month'));
