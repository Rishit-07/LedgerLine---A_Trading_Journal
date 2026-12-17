-- Off until a two-step reviewer explicitly enables it. Changing mode rotates the generation.
CREATE TABLE mentor_auto_approval (
 singleton boolean PRIMARY KEY CHECK (singleton),
 enabled boolean NOT NULL DEFAULT false,
 generation uuid NOT NULL DEFAULT gen_random_uuid()
);
-- Enablement is explicitly false; true identifies the single settings row.
INSERT INTO mentor_auto_approval (singleton, enabled) VALUES (true, false);
ALTER TABLE mentor_verifications
 ADD COLUMN auto_submission uuid,
 ADD COLUMN auto_generation uuid;
CREATE UNIQUE INDEX mentor_auto_submission_idx ON mentor_verifications(auto_submission)
 WHERE auto_submission IS NOT NULL;
