ALTER TABLE inventory ADD COLUMN content_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_content_hash
  ON inventory(product_id, IFNULL(spec_id, ''), content_hash)
  WHERE content_hash IS NOT NULL;
