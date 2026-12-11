import type { Env } from "./types";
import { purchaseHstora, HstoraPendingError } from "./hstora";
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

async function savePartDelivery(env: Env, item: Row, part: Row, supplierOrderId: string, items: unknown[]) {
  if (items.length !== Number(part.quantity)) throw new Error("供应商子订单返回数量不正确");
  const statements = [], seen = new Set<string>();
  for (const content of items) {
    const value = typeof content === "string" ? content : JSON.stringify(content), contentHash = await sha256(value);
    if (seen.has(contentHash)) throw new Error("供应商子订单返回重复卡密"); seen.add(contentHash);
    const encrypted = await encrypt(env.INVENTORY_SECRET,value);
    statements.push(env.DB.prepare("INSERT INTO inventory(id,product_id,spec_id,encrypted_content,content_iv,content_hash,status,order_id,created_at,sold_at) VALUES(?,?,?,?,?,?,'SOLD',?,?,?)").bind(id(),item.product_id,item.spec_id,encrypted.encrypted,encrypted.iv,contentHash,item.order_id,now(),now()));
  }
  statements.push(env.DB.prepare("UPDATE supplier_purchase_parts SET status='SUCCEEDED',supplier_order_id=?,last_error=NULL,updated_at=? WHERE id=?").bind(supplierOrderId,now(),part.id));
  await env.DB.batch(statements);
}

async function fulfillSplitHstora(env: Env, item: Row, product: Row, job: Row, idem: string) {
  let parts = await env.DB.prepare("SELECT * FROM supplier_purchase_parts WHERE fulfillment_job_id=? ORDER BY created_at,id").bind(job.id).all<Row>();
  if (!(parts.results || []).length) {
    const options = await liveSupplierOptions(env,product,Number(item.quantity),Number(item.unit_price),true);
    let remaining = Number(item.quantity), index = 0; const statements = [];
    for (const source of options.slice(0,10)) {
      if (remaining <= 0) break; const amount = Math.min(remaining,Number(source.allocatable || 0)); if (amount <= 0) continue;
      const partId=id(), token=String(source.id).replace(/[^a-zA-Z0-9]/g,"").slice(0,12), external=`forest-${item.order_id}-${item.id}-p${index}-${token}`;
      statements.push(env.DB.prepare("INSERT INTO supplier_purchase_parts(id,fulfillment_job_id,order_item_id,supplier_source_id,quantity,external_order_id,idempotency_key,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'PENDING',?,?)").bind(partId,job.id,item.id,source.id,amount,external,`${idem}-part-${index}-${token}`,now(),now()));
      remaining -= amount; index++;
    }
    if (remaining > 0 || !statements.length) throw new Error("拆单规划失败：已确认货源的实时可采购库存不足");
    await env.DB.batch(statements); parts = await env.DB.prepare("SELECT * FROM supplier_purchase_parts WHERE fulfillment_job_id=? ORDER BY created_at,id").bind(job.id).all<Row>();
  }
  for (const part of parts.results || []) {
    if (part.status === "SUCCEEDED") continue;
    const source = await env.DB.prepare("SELECT * FROM product_supplier_sources WHERE id=? AND product_id=? AND is_enabled=1 AND equivalence_confirmed=1").bind(part.supplier_source_id,product.id).first<Row>();
    if (!source) throw new Error("拆单货源已停用；为避免错发，不会自动替换已规划子订单");
    await env.DB.prepare("UPDATE supplier_purchase_parts SET status='PROCESSING',attempts=attempts+1,updated_at=? WHERE id=?").bind(now(),part.id).run();
    try {
      const partItem={ ...item, quantity:Number(part.quantity) };
      const result=await purchaseHstora(env,partItem,{ ...product,external_product_id:source.external_product_id },part.idempotency_key,String(source.id),undefined,part.external_order_id);
      await savePartDelivery(env,item,part,result.orderId,result.items);
    } catch(error) {
      if (error instanceof HstoraPendingError) throw error;
      const message=error instanceof Error?error.message:"供应商子订单状态不明";
      await env.DB.prepare("UPDATE supplier_purchase_parts SET status='UNCERTAIN',last_error=?,updated_at=? WHERE id=?").bind(message,now(),part.id).run();
      throw new Error(`拆单子订单状态待核对：${message}`);
    }
  }
  const completed=await env.DB.prepare("SELECT COALESCE(SUM(quantity),0) n FROM supplier_purchase_parts WHERE fulfillment_job_id=? AND status='SUCCEEDED'").bind(job.id).first<Row>();
  if (Number(completed?.n || 0) !== Number(item.quantity)) throw new Error("拆单采购尚未完整完成");
  await env.DB.prepare("UPDATE fulfillment_jobs SET status='SUCCEEDED',last_error=NULL,next_attempt_at=NULL,updated_at=? WHERE id=?").bind(now(),job.id).run();
  return true;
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
    const jobId=id();
    await env.DB.prepare("INSERT OR IGNORE INTO fulfillment_jobs(id,order_item_id,supplier_code,idempotency_key,status,attempts,created_at,updated_at) VALUES(?,?,?,?, 'PENDING',0,?,?)").bind(jobId, item.id, supplier, idem, now(), now()).run();
    job = await env.DB.prepare("SELECT * FROM fulfillment_jobs WHERE order_item_id=?").bind(item.id).first<Row>();
    if (!job) throw new Error("无法创建供应商履约任务");
  }
  try {
    await env.DB.prepare("UPDATE fulfillment_jobs SET status='PROCESSING',attempts=attempts+1,updated_at=? WHERE id=?").bind(now(), job.id).run();
    if (supplier === "hstora" && Number(product.split_purchase_enabled) === 1) return await fulfillSplitHstora(env,item,product,job,idem);
    let result = null;
    if (supplier === "hstora") {
      const pinned = job.supplier_source_id ? await env.DB.prepare("SELECT * FROM product_supplier_sources WHERE id=? AND product_id=?").bind(job.supplier_source_id,product.id).first<Row>() : null;
      const options = pinned ? [pinned] : await liveSupplierOptions(env, product, Number(item.quantity), Number(item.unit_price));
      const selected = options[0];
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
    if (error instanceof HstoraPendingError) {
      await env.DB.prepare("UPDATE fulfillment_jobs SET status='PROCESSING',supplier_order_id=?,attempts=MAX(0,attempts-1),last_error=?,updated_at=? WHERE id=?").bind(error.orderId,error.message,now(),job.id).run();
      throw error;
    }
    const message = error instanceof Error ? error.message : "供应商请求失败";
    await env.DB.prepare("UPDATE fulfillment_jobs SET status='FAILED',last_error=?,next_attempt_at=?,updated_at=? WHERE id=?").bind(message, now() + 300, now(), job.id).run();
    throw error;
  }
}

export async function retryFulfillment(env: Env) {
  const rows = await env.DB.prepare("SELECT j.*,i.order_id,i.product_id,i.spec_id,i.quantity,i.unit_price,i.currency,p.delivery_type,p.manual_delivery_confirmed,p.supplier_code,p.external_product_id,p.split_purchase_enabled,p.currency product_currency FROM fulfillment_jobs j JOIN order_items i ON i.id=j.order_item_id JOIN products p ON p.id=i.product_id JOIN orders o ON o.id=i.order_id WHERE ((j.status='FAILED' AND j.next_attempt_at<=?) OR (j.status='PROCESSING' AND j.updated_at<=?)) AND j.attempts<5 AND o.status='PAID' LIMIT 10").bind(now(),now()-300).all<Row>();
  for (const row of rows.results || []) {
    try { await fulfillItem(env, row, { ...row, id: row.product_id, currency: row.product_currency }); }
    catch (error) { console.error("supplier retry failed", row.id, error); }
  }
}
