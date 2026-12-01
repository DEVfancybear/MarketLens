-- Smart Money Concepts overlays were removed from the product; drop their
-- per-user preference section.
ALTER TABLE user_settings DROP COLUMN IF EXISTS smc;
