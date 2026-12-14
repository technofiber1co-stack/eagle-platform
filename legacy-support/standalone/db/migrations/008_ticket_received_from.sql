ALTER TABLE tickets ADD COLUMN IF NOT EXISTS received_from TEXT;

UPDATE tickets
SET received_from = CASE stage
  WHEN 'programming' THEN 'خدمة العملاء'
  WHEN 'customer' THEN 'الفني البرمجي'
  WHEN 'installation_manager' THEN 'خدمة العملاء'
  WHEN 'field' THEN 'مدير المركبين'
  WHEN 'review' THEN 'فني التركيب'
  WHEN 'archived' THEN 'مدير النظام'
  ELSE 'النظام'
END
WHERE received_from IS NULL OR received_from = '';
