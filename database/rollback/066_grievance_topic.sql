UPDATE support_tickets SET topic='Data request' WHERE topic='Grievance';
ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_topic_check;
ALTER TABLE support_tickets ADD CONSTRAINT support_tickets_topic_check CHECK (topic IN ('Bug','Billing','Feature idea','Data request'));
