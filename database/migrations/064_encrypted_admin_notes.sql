-- Access to these tables must be granted to named service roles.
REVOKE ALL PRIVILEGES ON TABLE admin_user_notes, mentor_documents, mentor_verifications,
  billing_profiles, billing_invoices, user_totp, totp_recovery_codes, device_sessions, push_tokens FROM PUBLIC;

-- The API caps note input at 1000 characters. Allow room for UTF-8 and the authenticated envelope.
ALTER TABLE admin_user_notes DROP CONSTRAINT IF EXISTS admin_user_notes_body_check;
ALTER TABLE admin_user_notes ADD CONSTRAINT admin_user_notes_body_check
  CHECK (char_length(body) BETWEEN 1 AND 1000 OR
         (body LIKE 'enc:v1:%' AND octet_length(body) <= 5500));

ALTER TABLE mentor_notes DROP CONSTRAINT IF EXISTS mentor_notes_body_check;
ALTER TABLE mentor_notes ADD CONSTRAINT mentor_notes_body_check
  CHECK (char_length(body) <= 2000 OR (body LIKE 'enc:v1:%' AND octet_length(body) <= 11000));
