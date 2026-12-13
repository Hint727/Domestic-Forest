ALTER TABLE order_items ADD COLUMN currency TEXT NOT NULL DEFAULT 'CNY'
  CHECK(currency IN ('CNY', 'USDT'));
