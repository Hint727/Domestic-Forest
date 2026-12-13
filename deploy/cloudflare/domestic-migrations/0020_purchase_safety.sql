CREATE TABLE purchase_order_snapshots (
  order_id TEXT PRIMARY KEY REFERENCES orders(id), payload TEXT NOT NULL,
  signature TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE purchase_control (
  id INTEGER PRIMARY KEY CHECK(id=1), config_json TEXT NOT NULL DEFAULT '{}',
  signature TEXT, tripped_at INTEGER, trip_reason TEXT, updated_at INTEGER NOT NULL
);
INSERT INTO purchase_control(id,updated_at) VALUES(1,unixepoch());
CREATE TABLE supplier_spend_authorizations (
  external_order_id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
  order_item_id TEXT NOT NULL REFERENCES order_items(id), supplier TEXT NOT NULL,
  product_ref TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
  cost_micros INTEGER NOT NULL CHECK(cost_micros>0),
  allowed_quantity INTEGER NOT NULL, allowed_item_micros INTEGER NOT NULL,
  policy_json TEXT NOT NULL, policy_signature TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN('RESERVED','CONFIRMED','UNCERTAIN')),
  actual_micros INTEGER, supplier_order_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX idx_spend_time ON supplier_spend_authorizations(created_at,status);
CREATE INDEX idx_spend_item ON supplier_spend_authorizations(order_item_id);
CREATE TABLE purchase_security_alerts (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, order_id TEXT, message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_purchase_alert_time ON purchase_security_alerts(created_at);
CREATE TRIGGER supplier_spend_guard BEFORE INSERT ON supplier_spend_authorizations
BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM purchase_control WHERE id=1 AND signature=NEW.policy_signature
    AND config_json=NEW.policy_json AND tripped_at IS NULL AND json_extract(config_json,'$.enabled')=1)
    THEN RAISE(ABORT,'PURCHASE_DISABLED_OR_POLICY_CHANGED') END;
  SELECT CASE WHEN NEW.quantity+(SELECT COALESCE(sum(quantity),0) FROM supplier_spend_authorizations WHERE order_item_id=NEW.order_item_id)>NEW.allowed_quantity
    OR NEW.cost_micros+(SELECT COALESCE(sum(max(cost_micros,COALESCE(actual_micros,0))),0) FROM supplier_spend_authorizations WHERE order_item_id=NEW.order_item_id)>NEW.allowed_item_micros
    THEN RAISE(ABORT,'PURCHASE_EXCEEDS_PAID_ITEM') END;
  SELECT CASE WHEN json_extract(NEW.policy_json,'$.single_enabled')=1 AND NEW.cost_micros>json_extract(NEW.policy_json,'$.single_micros')
    THEN RAISE(ABORT,'PURCHASE_SINGLE_LIMIT') END;
  SELECT CASE WHEN json_extract(NEW.policy_json,'$.hour_enabled')=1 AND NEW.cost_micros+
    (SELECT COALESCE(sum(max(cost_micros,COALESCE(actual_micros,0))),0) FROM supplier_spend_authorizations
      WHERE created_at>=unixepoch()-3600 OR status IN('RESERVED','UNCERTAIN'))>json_extract(NEW.policy_json,'$.hour_micros')
    THEN RAISE(ABORT,'PURCHASE_HOUR_LIMIT') END;
  SELECT CASE WHEN json_extract(NEW.policy_json,'$.day_enabled')=1 AND NEW.cost_micros+
    (SELECT COALESCE(sum(max(cost_micros,COALESCE(actual_micros,0))),0) FROM supplier_spend_authorizations
      WHERE created_at>=((unixepoch()+28800)/86400)*86400-28800 OR status IN('RESERVED','UNCERTAIN'))>json_extract(NEW.policy_json,'$.day_micros')
    THEN RAISE(ABORT,'PURCHASE_DAY_LIMIT') END;
  SELECT CASE WHEN json_extract(NEW.policy_json,'$.breaker_enabled')=1 AND
    (SELECT count(*) FROM supplier_spend_authorizations WHERE created_at>=unixepoch()-json_extract(NEW.policy_json,'$.burst_seconds'))>=json_extract(NEW.policy_json,'$.burst_count')
    THEN RAISE(ABORT,'PURCHASE_BURST') END;
END;
