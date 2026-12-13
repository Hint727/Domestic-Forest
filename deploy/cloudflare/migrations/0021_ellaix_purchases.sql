CREATE TABLE ellaix_purchases (
  external_order_id TEXT PRIMARY KEY,
  reference TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  currency TEXT NOT NULL CHECK(currency IN ('CNY','USD','USDT')),
  conversion_rate TEXT NOT NULL,
  trade_no TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
