-- Add 30-day rolling TTL to Flash Memory volumes
ALTER TABLE flash_volumes ADD COLUMN expires_at TEXT;

UPDATE flash_volumes
  SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+30 days')
  WHERE expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_flash_volumes_expires_at
  ON flash_volumes(expires_at);
