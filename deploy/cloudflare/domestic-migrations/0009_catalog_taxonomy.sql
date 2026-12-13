ALTER TABLE categories ADD COLUMN parent_id TEXT REFERENCES categories(id);
ALTER TABLE categories ADD COLUMN display_name TEXT;
ALTER TABLE categories ADD COLUMN slug TEXT;
UPDATE categories SET display_name=name WHERE display_name IS NULL;
UPDATE categories SET slug=lower(replace(name,' ','-'))||'-'||substr(id,1,8) WHERE slug IS NULL;
CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id,is_deleted,sort_order);

CREATE TABLE IF NOT EXISTS product_attributes (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  attribute_key TEXT NOT NULL,
  attribute_value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(product_id,attribute_key)
);
CREATE INDEX IF NOT EXISTS idx_product_attributes_filter ON product_attributes(attribute_key,attribute_value,product_id);

