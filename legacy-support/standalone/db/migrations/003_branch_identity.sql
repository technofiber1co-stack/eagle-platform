-- Safe upgrade for branch identity and availability. Existing branches keep
-- their current name and remain active.
ALTER TABLE branches ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS primary_color TEXT NOT NULL DEFAULT '#e5292f';
