ALTER TABLE orders ADD COLUMN query_name_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_orders_query_name_hash ON orders(query_name_hash, lower(email), created_at DESC);

CREATE TABLE IF NOT EXISTS order_query_failures (
  credential_hash TEXT PRIMARY KEY,
  failure_count INTEGER NOT NULL DEFAULT 0,
  window_started_at INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_query_failures_updated ON order_query_failures(updated_at);
