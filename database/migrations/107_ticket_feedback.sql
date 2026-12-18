-- "Did this fix it?" answer from the customer after a ticket is resolved. NULL means not asked or not answered.
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS solved boolean;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS solved_at timestamptz;
