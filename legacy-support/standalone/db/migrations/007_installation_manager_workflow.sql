-- Route newly created daily-installation requests through the installation manager.
ALTER TABLE daily_installations
  ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'installation_manager';

-- Preserve existing assignments: an already assigned technician continues to own the record.
UPDATE daily_installations
SET stage = 'field'
WHERE COALESCE(TRIM(technician), '') <> '';
