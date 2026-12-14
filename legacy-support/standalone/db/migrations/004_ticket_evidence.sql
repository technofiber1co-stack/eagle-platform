-- صور إثبات الصيانة. تحفظ حالياً داخل قاعدة البيانات بصيغة Data URL
-- (حد أقصى 2MB للصورة الواحدة من واجهة النظام).
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS dish_photo TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS speed_photo TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS self_handled INTEGER NOT NULL DEFAULT 0;
