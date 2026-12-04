UPDATE push_tokens
SET notification_time_zone = 'UTC'
WHERE notification_time_zone IS NULL;

ALTER TABLE push_tokens
  ALTER COLUMN notification_time_zone SET DEFAULT 'UTC',
  ALTER COLUMN notification_time_zone SET NOT NULL;
