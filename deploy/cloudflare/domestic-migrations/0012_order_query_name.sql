ALTER TABLE orders ADD COLUMN query_name TEXT;
CREATE INDEX IF NOT EXISTS idx_orders_query_name_email ON orders(lower(query_name), lower(email), created_at DESC);
