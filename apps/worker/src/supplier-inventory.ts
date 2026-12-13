import { getEllaixProduct, ellaixQuote, ellaixUsd, ellaixStock, ellaixReference } from "./ellaix";
import { assertNewPurchaseEnabled } from "./purchase-safety";
import type { Env } from "./types";
import { getHstoraProduct, hstoraStock } from "./hstora";
import { id, now } from "./utils";

type Row = Record<string, any>;
export const SUPPLIER_STOCK_MAX_AGE = 900;

function enabled(source: Row) {
  return Number(source.is_enabled) === 1 && Number(source.equivalence_confirmed) === 1;
}

export async function supplierSources(env: Env, product: Row, includeDisabled = false) {
  const rows = await env.DB.prepare(`SELECT * FROM product_supplier_sources WHERE product_id=? ${includeDisabled ? "" : "AND is_enabled=1 AND equivalence_confirmed=1"} ORDER BY priority,id`).bind(product.id).all<Row>();
  if ((rows.results || []).length) return rows.results || [];
  const configured = await env.DB.prepare("SELECT id FROM product_supplier_sources WHERE product_id=? LIMIT 1").bind(product.id).first<Row>();
  if (configured) return [];
  if (!product.supplier_code || !product.external_product_id) return [];
  return [{ id: `legacy-${product.id}`, product_id: product.id, supplier_code: product.supplier_code, external_product_id: product.external_product_id, display_name: "主货源", priority: 10, is_enabled: 1, equivalence_confirmed: 1, cached_stock: 0 }];
}

export async function refreshSource(env: Env, source: Row) {
  try {
    const supplier=String(source.supplier_code).toLowerCase();
    if (!["hstora","ellaix"].includes(supplier)) throw new Error("该供应商暂不支持库存同步");
    const remote = supplier === "ellaix" ? await getEllaixProduct(env,String(source.external_product_id)) : await getHstoraProduct(env,String(source.external_product_id));

    const snapshot = {
      ...source,
      cached_stock: supplier === "ellaix" ? ellaixStock(remote.stock_available) : hstoraStock(remote),
      cached_price: Number(remote.price || 0), currency: String(remote.currency || "USD"),
      delivery_type: String(remote.delivery_type || ""), last_checked_at: now(), last_error: null,
      remote,
    };
    if (!String(source.id).startsWith("legacy-")) await env.DB.prepare("UPDATE product_supplier_sources SET display_name=COALESCE(NULLIF(display_name,''),?),cached_stock=?,cached_price=?,currency=?,delivery_type=?,last_checked_at=?,last_error=NULL,updated_at=? WHERE id=?").bind(String(remote.name || ""),snapshot.cached_stock,String(snapshot.cached_price),snapshot.currency,snapshot.delivery_type,snapshot.last_checked_at,now(),source.id).run();
    return snapshot;
  } catch (error) {
    const message = error instanceof Error ? error.message : "供应商库存同步失败";
    if (!String(source.id).startsWith("legacy-")) await env.DB.prepare("UPDATE product_supplier_sources SET cached_stock=0,last_checked_at=?,last_error=?,updated_at=? WHERE id=?").bind(now(),message,now(),source.id).run();
    return { ...source, cached_stock: 0, last_checked_at: now(), last_error: message, remote: null };
  }
}

export async function cachedSupplierStock(env: Env, product: Row) {
  const sources = await supplierSources(env, product);
  const fresh = sources.filter(source => (String(source.delivery_type).toLowerCase()!=="manual" || Number(product.manual_delivery_confirmed)===1) && enabled(source) && !source.last_error && Number(source.last_checked_at || 0) >= now() - SUPPLIER_STOCK_MAX_AGE);
  return Number(product.split_purchase_enabled) === 1 ? fresh.reduce((total, source) => total + Number(source.cached_stock || 0), 0) : fresh.reduce((maximum, source) => Math.max(maximum, Number(source.cached_stock || 0)), 0);
}

export async function liveSupplierOptions(env: Env, product: Row, quantity: number, saleUnitPrice: number, allowPartial = false) {
  const sources = await supplierSources(env, product), rate = Number(env.CNY_PER_USDT || 7.2);
  const saleCurrency = String(product.currency || "CNY").toUpperCase();
  const saleUsd = saleCurrency === "CNY" ? saleUnitPrice / rate : saleUnitPrice;
  const checked: Row[] = [];
  for (const source of sources) {
    if (!enabled(source)) continue;
    const snapshot = await refreshSource(env, source);
    const remote = snapshot.remote;
    if (String(remote?.delivery_type).toLowerCase()==="manual" && Number(product.manual_delivery_confirmed)!==1) continue;
    if (String(source.supplier_code).toLowerCase()==="ellaix") {
      if (!remote) continue;
      try {
        const q=await ellaixQuote(env,String(source.external_product_id),quantity,remote);
        const cost=ellaixUsd(env,q.total,q.currency)/1e6/quantity;
        if (cost>0 && saleUsd>cost) checked.push({...snapshot,cost,allocatable:quantity});
      } catch { /* An unavailable or misconfigured upstream must never be offered at checkout. */ }
      continue;
    }
    if (!remote || !["auto","manual"].includes(String(remote.delivery_type || "").toLowerCase()) || String(remote.currency || "USD").toUpperCase() !== "USD") continue;
    const allocatable = Math.min(quantity,hstoraStock(remote)); let cost = Number(remote.price || 0);
    const tiers = (Array.isArray(remote.price_tiers) ? remote.price_tiers : []).slice().sort((a: Row,b: Row) => Number(a.min_quantity)-Number(b.min_quantity));
    for (const tier of tiers) if (allocatable >= Number(tier.min_quantity) && Number(tier.unit_price) > 0) cost = Number(tier.unit_price);
    if (allocatable > 0 && (allowPartial || allocatable >= quantity) && cost > 0 && saleUsd > cost) checked.push({ ...snapshot, cost, allocatable });
  }
  return checked;
}

export async function requireSupplierStock(env: Env, product: Row, quantity: number, saleUnitPrice: number) {
  await assertNewPurchaseEnabled(env);
  const split = Number(product.split_purchase_enabled) === 1, options = await liveSupplierOptions(env, product, quantity, saleUnitPrice, split);
  const available = split ? options.reduce((total,source) => total + Number(source.allocatable || 0),0) : Number(options[0]?.allocatable || 0);
  if (!options.length || available < quantity) throw new Error("供应商实时库存不足、接口异常或当前售价已无利润，请稍后重试");
  return options;
}

export async function syncProductSources(env: Env, productId: string, rawSources: unknown, legacySupplier?: string, legacyExternal?: string) {
  const supplied = Array.isArray(rawSources) ? (rawSources as Row[]).slice(0,10) : [];
  const splitPurchaseEnabled = supplied.some(source => source.split_purchase_enabled === true);
  const sources = supplied.length ? supplied : (legacySupplier && legacyExternal ? [{ supplier_code: legacySupplier, external_product_id: legacyExternal, display_name: "主货源", priority: 10, is_enabled: true, equivalence_confirmed: true }] : []);
  const normalized = sources.map((source, index) => ({
    id: id(), supplier_code: String(source.supplier_code || "hstora").toLowerCase(),
    external_product_id: String(source.external_product_id || "").trim(), display_name: String(source.display_name || `货源 ${index + 1}`).trim().slice(0,120),
    priority: Math.max(1, Math.min(10000, Number.isFinite(Number(source.priority)) ? Number(source.priority) : (index + 1) * 10)), is_enabled: source.is_enabled !== false,
    equivalence_confirmed: index === 0 || source.equivalence_confirmed === true,
  }));
  if (!normalized.length) throw new Error("API 商品至少需要一个供应货源");
  for (const source of normalized) {
    if(source.supplier_code==="ellaix") source.external_product_id=ellaixReference(source.external_product_id);
    else if(source.supplier_code!=="hstora" || !/^\d{1,18}$/.test(source.external_product_id)) throw new Error("请选择支持的供应商；HStora 商品 ID 必须为 1 至 18 位数字");
  }
  if(normalized.some(source=>source.supplier_code!==normalized[0].supplier_code)) throw new Error("同一个商品的备用货源须来自同一平台，请为不同平台分别建立商品");
  if(splitPurchaseEnabled && normalized[0].supplier_code==="ellaix") throw new Error("ELLAIXSHOP 暂不支持跨货源拆单，请关闭拆单采购");
  if (normalized.some((source,index) => index > 0 && !source.equivalence_confirmed)) throw new Error("备用货源必须确认交付内容与主货源完全一致");
  const seen = new Set<string>();
  if (normalized.some(source => { const key = `${source.supplier_code}:${source.external_product_id}`; if (seen.has(key)) return true; seen.add(key); return false; })) throw new Error("同一个供应货源不能重复添加");
  const ts = now(), statements = [env.DB.prepare("UPDATE product_supplier_sources SET is_enabled=0,updated_at=? WHERE product_id=?").bind(ts,productId)];
  for (const source of normalized) statements.push(env.DB.prepare("INSERT INTO product_supplier_sources(id,product_id,supplier_code,external_product_id,display_name,priority,is_enabled,equivalence_confirmed,cached_stock,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,?,?) ON CONFLICT(product_id,supplier_code,external_product_id) DO UPDATE SET display_name=excluded.display_name,priority=excluded.priority,is_enabled=excluded.is_enabled,equivalence_confirmed=excluded.equivalence_confirmed,updated_at=excluded.updated_at").bind(source.id,productId,source.supplier_code,source.external_product_id,source.display_name,source.priority,source.is_enabled?1:0,source.equivalence_confirmed?1:0,ts,ts));
  await env.DB.batch(statements);
  await env.DB.prepare("UPDATE products SET split_purchase_enabled=? WHERE id=?").bind(splitPurchaseEnabled?1:0,productId).run();
  const product = { id: productId, supplier_code: normalized[0].supplier_code, external_product_id: normalized[0].external_product_id };
  for (const source of await supplierSources(env, product)) await refreshSource(env, source);
  return normalized;
}

export async function refreshAllSupplierStocks(env: Env) {
  const rows = await env.DB.prepare("SELECT * FROM product_supplier_sources WHERE is_enabled=1 AND equivalence_confirmed=1 ORDER BY last_checked_at NULLS FIRST LIMIT 50").all<Row>();
  for (const source of rows.results || []) await refreshSource(env, source);
}
