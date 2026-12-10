-- Street-level coordinates are separate from the existing city-level globe.
-- Existing events retain their city and address behavior.
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS venue_lat numeric(8,6),
  ADD COLUMN IF NOT EXISTS venue_lon numeric(9,6),
  ADD CONSTRAINT events_venue_coordinates_valid CHECK (
    (venue_lat IS NULL AND venue_lon IS NULL)
    OR (format = 'in_person' AND venue_lat IS NOT NULL AND venue_lon IS NOT NULL
        AND venue_lat BETWEEN -85.051128 AND 85.051128 AND venue_lon BETWEEN -180 AND 180)
  );
