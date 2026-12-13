CREATE TABLE IF NOT EXISTS product_supplier_sources (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  supplier_code TEXT NOT NULL,
  external_product_id TEXT NOT NULL,
  display_name TEXT,
  priority INTEGER NOT NULL DEFAULT 100,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  equivalence_confirmed INTEGER NOT NULL DEFAULT 0,
  cached_stock INTEGER NOT NULL DEFAULT 0,
  cached_price TEXT,
  currency TEXT,
  delivery_type TEXT,
  last_checked_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(product_id, supplier_code, external_product_id)
);

CREATE INDEX IF NOT EXISTS idx_supplier_sources_product
  ON product_supplier_sources(product_id, is_enabled, equivalence_confirmed, priority);

INSERT OR IGNORE INTO product_supplier_sources(
  id,product_id,supplier_code,external_product_id,display_name,priority,is_enabled,
  equivalence_confirmed,cached_stock,created_at,updated_at
)
SELECT lower(hex(randomblob(16))),id,lower(supplier_code),external_product_id,'主货源',10,1,1,0,unixepoch(),unixepoch()
FROM products
WHERE delivery_type='API' AND supplier_code IS NOT NULL AND external_product_id IS NOT NULL;

ALTER TABLE fulfillment_jobs ADD COLUMN supplier_source_id TEXT REFERENCES product_supplier_sources(id);
