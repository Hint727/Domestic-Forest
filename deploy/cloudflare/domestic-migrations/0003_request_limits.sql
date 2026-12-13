CREATE TABLE IF NOT EXISTS request_limits (
  rate_key TEXT NOT NULL,
  window_id INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(rate_key, window_id)
);

CREATE INDEX IF NOT EXISTS idx_request_limits_updated ON request_limits(updated_at);
