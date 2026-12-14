ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS recipient_user_id INTEGER REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_user_unread
  ON notifications(recipient_user_id, is_read, created_at DESC);
