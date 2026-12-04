-- Level 3 now means "your full journal". Anyone who agreed to the older, narrower wording is asked again:
-- their Level 3 sharing ends here, and the consent log records that it ended.
INSERT INTO mentor_consents(membership_id, student_id, space_id, action, level, version)
SELECT id, student_id, space_id, 'expire', 3, '2026-12' FROM space_memberships WHERE level3 AND status IN ('active','paused','waitlist');
UPDATE space_memberships SET level3 = false WHERE level3 AND status IN ('active','paused','waitlist');
DELETE FROM student_rollups;
