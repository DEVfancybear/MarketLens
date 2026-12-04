-- A device that never reported its chart zone was stored as 'UTC' (column
-- default, and the API also turned an empty value into 'UTC'). Closed-browser
-- Discord/Telegram/push messages then said UTC instead of the account's chart
-- zone. Unknown is NULL from now on; the evaluator falls back to a sibling
-- device's zone and the API to the saved chart setting. A device that really
-- uses UTC sends it again on its next sync.
ALTER TABLE push_tokens
  ALTER COLUMN notification_time_zone DROP DEFAULT,
  ALTER COLUMN notification_time_zone DROP NOT NULL;

UPDATE push_tokens
SET notification_time_zone = NULL
WHERE notification_time_zone = 'UTC';
