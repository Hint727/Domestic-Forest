import type { Env } from "./types";
import { purchaseHstora } from "./hstora";
import { liveSupplierOptions } from "./supplier-inventory";
import { encrypt, id, now, sha256 } from "./utils";

type Row = Record<string, any>;
const encoder = new TextEncoder();

async function hexDigest(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

async function hexHmac(secret: string, value: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

async function purchaseGeneric(env: Env, item: Row, product: Row, idem: string) {
  if (!env.SUPPLIER_GENERIC_BASE_URL || !env.SUPPLIER_GENERIC_API_KEY || !env.SUPPLIER_GENERIC_API_SECRET) throw new Error("通用供应商 API 尚未配置");
  const timestamp = String(now()), nonce = id();
  const requestBody = JSON.stringify({ external_product_id: product.external_product_id, quantity: item.quantity, order_id: item.order_id, order_item_id: item.id });
  const signature = await hexHmac(env.SUPPLIER_GENERIC_API_SECRET, `${timestamp}\n${nonce}\n${await hexDigest(requestBody)}`);
  const response = await fetch(`${env.SUPPLIER_GENERIC_BASE_URL.replace(/\/$/, "")}/orders`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-Api-Key": env.SUPPLIER_GENERIC_API_KEY, "X-Timestamp": timestamp, "X-Nonce": nonce, "X-Signature": signature, "Idempotency-Key": idem },
    body: requestBody,
  });
  const result = await response.json() as Row;
  if (!response.ok || !result.success || !Array.isArray(result.items) || result.items.length !== Number(item.quantity)) throw new Error(String(result.message || `供应商返回异常 (${response.status})`));
  return { orderId: String(result.order_id || ""), items: result.items };
}

async function saveDelivery(env: Env, item: Row, jobId: string, supplierOrderId: string, items: unknown[]) {
  const statements = [], seen = new Set<string>();
  for (const content of items) {
    const value = typeof content === "string" ? content : JSON.stringify(content), contentHash = await sha256(value);
    if (seen.has(contentHash)) throw new Error("供应商返回了重复卡密");
    seen.add(contentHash);
    const encrypted = await encrypt(env.INVENTORY_SECRET, value);
    statements.push(env.DB.prepare("INSERT INTO inventory(id,product_id,spec_id,encrypted_content,content_iv,content_hash,status,order_id,created_at,sold_at) VALUES(?,?,?,?,?,?,'SOLD',?,?,?)").bind(id(), item.product_id, item.spec_id, encrypted.encrypted, encrypted.iv, contentHash, item.order_id, now(), now()));
  }
  statements.push(env.DB.prepare("UPDATE fulfillment_jobs SET status='SUCCEEDED',supplier_order_id=?,last_error=NULL,next_attempt_at=NULL,updated_at=? WHERE id=?").bind(supplierOrderId, now(), jobId));
  await env.DB.batch(statements);
}

export async function fulfillItem(env: Env, item: Row, product: Row) {
  if (product.delivery_type !== "API") return true;
  const supplier = String(product.supplier_code || "").toLowerCase(), idem = `forest-${item.order_id}-${item.id}`;
  let job = await env.DB.prepare("SELECT * FROM fulfillment_jobs WHERE order_item_id=?").bind(item.id).first<Row>();
  if (job?.status === "SUCCEEDED") return true;
  if (job?.status === "FAILED" && Number(job.next_attempt_at || 0) > now()) throw new Error("供应商订单等待下一次自动重试");
  if (job?.status === "PROCESSING" && Number(job.updated_at || 0) > now() - 300) throw new Error("供应商订单正在处理中");
  if (Number(job?.attempts || 0) >= 5) throw new Error("供应商履约已达到最大重试次数");
  if (!job) {
    job = { id: id(), attempts: 0 };
    await env.DB.prepare("INSERT INTO fulfillment_jobs(id,order_item_id,supplier_code,idempotency_key,status,attempts,created_at,updated_at) VALUES(?,?,?,?, 'PENDING',0,?,?)").bind(job.id, item.id, supplier, idem, now(), now()).run();
  }
  try {
    await env.DB.prepare("UPDATE fulfillment_jobs SET status='PROCESSING',attempts=attempts+1,updated_at=? WHERE id=?").bind(now(), job.id).run();
    let result = null;
    if (supplier === "hstora") {
      const options = await liveSupplierOptions(env, product, Number(item.quantity), Number(item.unit_price));
      const selected = job.supplier_source_id ? options.find(source => String(source.id) === String(job.supplier_source_id)) : options[0];
      if (!selected) throw new Error(job.supplier_source_id ? "已选货源当前不可采购，为避免重复采购不会自动切换，请稍后重试或人工处理" : "所有已确认的 HStora 货源均库存不足、接口异常或无利润");
      if (!job.supplier_source_id) {
        job.supplier_source_id = selected.id;
        await env.DB.prepare("UPDATE fulfillment_jobs SET supplier_source_id=?,updated_at=? WHERE id=?").bind(selected.id,now(),job.id).run();
      }
      result = await purchaseHstora(env,item,{ ...product, external_product_id: selected.external_product_id },`${idem}-${selected.id}`,String(selected.id),selected.remote);
    } else if (supplier === "generic") result = await purchaseGeneric(env,item,product,idem);
    if (!result) throw new Error(`不支持的供应商：${supplier || "未配置"}`);
    await saveDelivery(env, item, String(job.id), result.orderId, result.items);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "供应商请求失败";
    await env.DB.prepare("UPDATE fulfillment_jobs SET status='FAILED',last_error=?,next_attempt_at=?,updated_at=? WHERE id=?").bind(message, now() + 300, now(), job.id).run();
    throw error;
  }
}

export async function retryFulfillment(env: Env) {
  const rows = await env.DB.prepare("SELECT j.*,i.order_id,i.product_id,i.spec_id,i.quantity,i.unit_price,i.currency,p.delivery_type,p.supplier_code,p.external_product_id,p.currency product_currency FROM fulfillment_jobs j JOIN order_items i ON i.id=j.order_item_id JOIN products p ON p.id=i.product_id JOIN orders o ON o.id=i.order_id WHERE ((j.status='FAILED' AND j.next_attempt_at<=?) OR (j.status='PROCESSING' AND j.updated_at<=?)) AND j.attempts<5 AND o.status='PAID' LIMIT 10").bind(now(),now()-300).all<Row>();
  for (const row of rows.results || []) {
    try { await fulfillItem(env, row, { ...row, id: row.product_id, currency: row.product_currency }); }
    catch (error) { console.error("supplier retry failed", row.id, error); }
  }
}
