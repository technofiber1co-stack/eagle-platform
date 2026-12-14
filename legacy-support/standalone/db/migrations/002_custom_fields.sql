-- Safe upgrade for an already running PostgreSQL database.
-- It only adds new tables and indexes; no existing ticket, installation, user,
-- branch, or setting is changed or removed.
CREATE TABLE IF NOT EXISTS custom_fields (
  id SERIAL PRIMARY KEY,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL CHECK (field_type IN ('text', 'select')),
  scope TEXT NOT NULL CHECK (scope IN ('tickets', 'installations', 'both')),
  required INTEGER NOT NULL DEFAULT 0,
  options_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS custom_field_values (
  id SERIAL PRIMARY KEY,
  field_id INTEGER NOT NULL REFERENCES custom_fields(id),
  record_type TEXT NOT NULL CHECK (record_type IN ('ticket', 'installation')),
  record_id TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(field_id, record_type, record_id)
);

CREATE INDEX IF NOT EXISTS idx_custom_field_values_record ON custom_field_values(record_type, record_id);
