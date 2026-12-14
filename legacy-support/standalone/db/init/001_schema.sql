CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT '[]',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  branch_id INTEGER,
  phone TEXT,
  avatar_url TEXT
);

CREATE TABLE branches (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  logo_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#e5292f',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO branches (name) VALUES ('الفرع الرئيسي');
ALTER TABLE users ADD CONSTRAINT users_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES branches(id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL, phone TEXT NOT NULL, national_id TEXT NOT NULL,
  package_name TEXT NOT NULL, speed TEXT NOT NULL, subject TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT 'قيد الفحص',
  diagnosis TEXT NOT NULL DEFAULT '—', tower TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'مفتوح',
  stage TEXT NOT NULL DEFAULT 'programming', technician TEXT, location TEXT,
  dish_photo TEXT, speed_photo TEXT, self_handled INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id), branch_id INTEGER REFERENCES branches(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE daily_installations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL, phone TEXT NOT NULL, package_name TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '', technician TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'قيد التنفيذ', stage TEXT NOT NULL DEFAULT 'installation_manager', notes TEXT NOT NULL DEFAULT '',
  installation_date TEXT NOT NULL, created_by INTEGER REFERENCES users(id),
  branch_id INTEGER REFERENCES branches(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE audit_log (
  id SERIAL PRIMARY KEY, user_id INTEGER REFERENCES users(id), user_name TEXT NOT NULL,
  action TEXT NOT NULL, ticket_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE notifications (
  id SERIAL PRIMARY KEY, recipient_role TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
  ticket_id TEXT, is_read INTEGER NOT NULL DEFAULT 0, branch_id INTEGER REFERENCES branches(id), recipient_user_id INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, read_at TIMESTAMPTZ
);
CREATE TABLE app_settings (
  setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO app_settings(setting_key,setting_value) VALUES
('company_name','Techno Fiber'),('copyright','abood.7halabi'),('primary_color','#e5292f');

-- Admin-defined fields. Values are stored separately so changing or disabling a
-- field never deletes data already saved on older tickets or installations.
CREATE TABLE custom_fields (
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
CREATE TABLE custom_field_values (
  id SERIAL PRIMARY KEY,
  field_id INTEGER NOT NULL REFERENCES custom_fields(id),
  record_type TEXT NOT NULL CHECK (record_type IN ('ticket', 'installation')),
  record_id TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(field_id, record_type, record_id)
);

CREATE TABLE option_lists (
  id SERIAL PRIMARY KEY, list_key TEXT NOT NULL, label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(list_key, label)
);
CREATE TABLE navigation_items (
  id SERIAL PRIMARY KEY, label TEXT NOT NULL, target TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, allowed_roles TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE user_branch_access (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, branch_id)
);
CREATE TABLE password_change_requests (
  id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by INTEGER REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMPTZ
);
CREATE TABLE login_attempts (
  id SERIAL PRIMARY KEY, username TEXT NOT NULL, ip_address TEXT NOT NULL,
  success INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE ticket_edit_locks (
  ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, user_name TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A record is never deleted immediately by staff.  A system administrator
-- reviews the request and records the approval or rejection.
CREATE TABLE deletion_requests (
  id SERIAL PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('ticket', 'installation')),
  item_id TEXT NOT NULL,
  requested_by INTEGER NOT NULL REFERENCES users(id),
  requested_by_name TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_sessions_expires ON sessions(expires_at);
CREATE INDEX idx_tickets_stage ON tickets(stage);
CREATE INDEX idx_tickets_updated ON tickets(updated_at DESC);
CREATE INDEX idx_daily_installations_date ON daily_installations(installation_date DESC);
CREATE INDEX idx_notifications_role_unread ON notifications(recipient_role, is_read, created_at DESC);
CREATE INDEX idx_login_attempts_ip_time ON login_attempts(ip_address, created_at DESC);
CREATE INDEX idx_custom_field_values_record ON custom_field_values(record_type, record_id);
CREATE INDEX idx_deletion_requests_status ON deletion_requests(status, created_at DESC);
