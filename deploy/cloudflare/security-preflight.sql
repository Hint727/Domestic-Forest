-- Read-only. Every result must be 0 before migration 0019.
SELECT count(*) AS duplicate_payment_txids FROM (
  SELECT lower(replace(lower(txid),'0x','')) FROM payment_events GROUP BY 1 HAVING count(*)>1
);
SELECT count(*) AS duplicate_order_txids FROM (
  SELECT lower(replace(lower(txid),'0x','')) FROM orders WHERE txid IS NOT NULL GROUP BY 1 HAVING count(*)>1
);
SELECT count(*) AS cross_order_txid_claims FROM payment_events pe JOIN orders o
  ON lower(replace(lower(pe.txid),'0x',''))=lower(replace(lower(o.txid),'0x','')) WHERE pe.order_id<>o.id;
