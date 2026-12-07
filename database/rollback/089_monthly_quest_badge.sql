-- Remove the catalog entry, but keep earned monthly badges safe for reapplication.
DELETE FROM badge_catalog WHERE key = 'monthly-quest';
