-- Abort rather than silently discard historical duplicate payment evidence.
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_tx_canonical ON payment_events(lower(replace(lower(txid),'0x','')));
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_tx_canonical ON orders(lower(replace(lower(txid),'0x',''))) WHERE txid IS NOT NULL;
CREATE TABLE security_migration_assertion(value INTEGER NOT NULL CHECK(value=0));
INSERT INTO security_migration_assertion(value)
  SELECT count(*) FROM payment_events pe JOIN orders o
    ON lower(replace(lower(pe.txid),'0x',''))=lower(replace(lower(o.txid),'0x','')) WHERE pe.order_id<>o.id;
DROP TABLE security_migration_assertion;
CREATE TABLE IF NOT EXISTS payment_amount_leases (
  wallet TEXT NOT NULL, amount TEXT NOT NULL, order_id TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL, PRIMARY KEY(wallet,amount)
);
CREATE TABLE IF NOT EXISTS admin_action_tokens (
  token_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, action TEXT NOT NULL,
  expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pending_email ON orders(email,status,expires_at);
ALTER TABLE orders ADD COLUMN checkout_ip_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_pending_ip ON orders(checkout_ip_hash,status,expires_at);
CREATE TRIGGER IF NOT EXISTS checkout_pending_limit BEFORE INSERT ON orders
WHEN NEW.status='PENDING'
BEGIN
  SELECT CASE WHEN (SELECT count(*) FROM orders WHERE status='PENDING' AND expires_at>unixepoch()
    AND ((NEW.owner_id IS NOT NULL AND owner_id=NEW.owner_id)
      OR (NEW.session_hash IS NOT NULL AND session_hash=NEW.session_hash)
      OR (NEW.owner_id IS NULL AND owner_id IS NULL AND lower(email)=lower(NEW.email)))) >= 3
    THEN RAISE(ABORT,'PENDING_ORDER_LIMIT') END;
  SELECT CASE WHEN NEW.checkout_ip_hash IS NOT NULL AND
    (SELECT count(*) FROM orders WHERE status='PENDING' AND expires_at>unixepoch() AND checkout_ip_hash=NEW.checkout_ip_hash)>=10
    THEN RAISE(ABORT,'PENDING_ORDER_LIMIT') END;
END;
CREATE TRIGGER IF NOT EXISTS payment_event_owner BEFORE INSERT ON payment_events
BEGIN
  SELECT CASE WHEN EXISTS(SELECT 1 FROM orders WHERE txid IS NOT NULL
    AND lower(replace(lower(txid),'0x',''))=lower(replace(lower(NEW.txid),'0x','')) AND id<>NEW.order_id)
    THEN RAISE(ABORT,'PAYMENT_ALREADY_CLAIMED') END;
END;
CREATE TRIGGER IF NOT EXISTS order_payment_owner BEFORE UPDATE OF txid ON orders
WHEN NEW.txid IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS(SELECT 1 FROM payment_events
    WHERE lower(replace(lower(txid),'0x',''))=lower(replace(lower(NEW.txid),'0x','')) AND order_id<>NEW.id)
    THEN RAISE(ABORT,'PAYMENT_ALREADY_CLAIMED') END;
END;
-- Every route which sets PAID (including manual approvals) must own enough local stock.
CREATE TRIGGER IF NOT EXISTS paid_order_stock BEFORE UPDATE OF status ON orders
WHEN NEW.status='PAID' AND OLD.status IN ('PENDING','EXPIRED')
BEGIN
  UPDATE inventory SET status='RESERVED',order_id=NEW.id,reserved_at=unixepoch()
  WHERE id IN (
    SELECT i.id FROM inventory i WHERE i.status='AVAILABLE' AND EXISTS (
      SELECT 1 FROM order_items oi JOIN products p ON p.id=oi.product_id
      WHERE oi.order_id=NEW.id AND p.delivery_type='LOCAL' AND oi.product_id=i.product_id AND oi.spec_id IS i.spec_id
      AND (SELECT count(*) FROM inventory held WHERE held.order_id=NEW.id AND held.product_id=oi.product_id
        AND held.spec_id IS oi.spec_id AND held.status IN ('RESERVED','SOLD'))
        + (SELECT count(*) FROM inventory avail WHERE avail.status='AVAILABLE' AND avail.product_id=i.product_id
          AND avail.spec_id IS i.spec_id AND avail.id<=i.id) <= oi.quantity
    )
  );
  SELECT CASE WHEN EXISTS(SELECT 1 FROM order_items oi JOIN products p ON p.id=oi.product_id
    WHERE oi.order_id=NEW.id AND p.delivery_type='LOCAL' AND
      (SELECT count(*) FROM inventory i WHERE i.order_id=NEW.id AND i.product_id=oi.product_id
        AND i.spec_id IS oi.spec_id AND i.status IN ('RESERVED','SOLD')) < oi.quantity)
    THEN RAISE(ABORT,'PAYMENT_STOCK_UNAVAILABLE') END;
END;
