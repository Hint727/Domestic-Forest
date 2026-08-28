ALTER TABLE inventory ADD COLUMN reserved_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_inventory_orphan_reservations
  ON inventory(status, reserved_at);
