import type { Context, Env } from "./types";
import { body, fail, id, json, now } from "./utils";
import { authorizePurchase, purchaseResult, usdMicros, assertNewPurchaseEnabled } from "./purchase-safety";

type Row = Record<string, any>;
const encoder = new TextEncoder();
const ORIGIN = "https://hstora.com";

class HstoraError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export class HstoraPendingError extends Error {
  constructor(readonly orderId:string) { super("供应商已接单，等待交付"); }
}

function hex(bytes: Uint8Array) {
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

async function digest(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

async function sign(secret: string, value: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

function credentials(env: Env) {
  if (!env.HSTORA_API_KEY || !env.HSTORA_API_SECRET) throw new HstoraError("HStora API 密钥尚未配置", 503);
  return { key: env.HSTORA_API_KEY, secret: env.HSTORA_API_SECRET };
}

async function request(env: Env, method: "GET" | "POST", path: string, query = "", payload?: Row, idempotencyKey?: string) {
  const auth = credentials(env), timestamp = String(now()), nonce = id().replaceAll("-", ""), rawBody = payload ? JSON.stringify(payload) : "";
  const canonical = [method, path, query, timestamp, nonce, rawBody ? await digest(rawBody) : ""].join("\n");
  const headers: Record<string, string> = {
    "Accept": "application/json",
    "User-Agent": "Forest-HStora/1.0 (+https://lumaoshop.vip)",
    "Cache-Control": "no-cache",
    "Origin": "https://lumaoshop.vip",
    "Referer": "https://lumaoshop.vip/",
    "X-API-Key": auth.key,
    "X-Timestamp": timestamp,
    "X-Nonce": nonce,
    "X-Signature": await sign(auth.secret, canonical),
  };
  if (rawBody) headers["Content-Type"] = "application/json";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const response = await fetch(`${ORIGIN}${path}${query ? `?${query}` : ""}`, { method, headers, body: rawBody || undefined, redirect:'manual',signal:AbortSignal.timeout(30000) });
  // Workers with the current compatibility date reject redirect: "error".
  // Do not follow a redirect with supplier credentials or a purchase body.
  if (response.status >= 300 && response.status < 400) throw new HstoraError("HStora 接口发生跳转，已停止请求，请核对供应商接口地址", 502);
  const result = await response.json().catch(() => null) as Row | null;
  if (!response.ok || !result?.success) {
    const ray = response.headers.get("CF-Ray");
    const fallback = response.status === 403 ? `HStora 安全防护拒绝了 Cloudflare Worker 请求${ray ? `（Ray ID: ${ray}）` : ""}` : `HStora 请求失败 (${response.status})`;
    const upstreamMessage = String(result?.error?.message || result?.message || fallback);
    const message = /^product is not found or unavailable[.!]?$/i.test(upstreamMessage.trim())
      ? "商品不存在或暂不可用，请核对 HStora 商品 ID 或稍后重试"
      : upstreamMessage;
    throw new HstoraError(message, response.status);
  }
  return result.data as Row;
}

export function productIdFromRef(value: unknown) {
  const ref = String(value || "").trim();
  if (/^\d+$/.test(ref)) return ref;
  try {
    const url = new URL(ref);
    if (url.hostname !== "hstora.com" && url.hostname !== "www.hstora.com") return null;
    const match = url.pathname.match(/\/product\/(\d+)(?:-[^/]*)?\/?$/);
    return match?.[1] || null;
  } catch { return null; }
}

export function hstoraStock(product:Row):number {
  const raw = product.stock_available;
  // Compatibility capacity matches the existing per-order limit, not stock quantity.
  if (String(product.delivery_type).toLowerCase()==="manual") return 5000;
  // Missing/null stock is unknown. Never silently label it as out of stock.
  if (raw === null || raw === undefined || raw === "") throw new Error("HStora API 未返回明确库存，需要核对无限库存字段与人工交付支持");
  const stock = Number(raw);
  if (!Number.isFinite(stock) || stock < 0) throw new Error("HStora API 返回非数量库存，需要核对无限库存语义");
  return Math.floor(stock);
}

export async function getHstoraProduct(env: Env, productId: string) {
  return request(env, "GET", `/api/v1/products/${productId}`);
}

export async function hstoraBalance(ctx:Context) {
  if(ctx.user?.role!=='ADMIN'||!ctx.user.is_super_admin)return fail(10003,'仅限超级管理员',403);
  try {
    const value=await request(ctx.env,'GET','/api/v1/balance');
    const balance=Number(value.balance),pending=Number(value.pending_balance||0);
    if(!Number.isFinite(balance)||!Number.isFinite(pending))throw new Error('余额返回异常');
    return json({balance,pending_balance:pending,currency:String(value.currency||'USD')});
  }catch{return fail(60001,'无法读取 HStora 余额，请检查供应商凭据或平台访问限制',502);}
}

export async function checkHstoraProduct(ctx: Context) {
  if (ctx.user?.role !== "ADMIN") return fail(10003, "无权访问", 403);
  const data = await body<Row>(ctx.request), productId = productIdFromRef(data.product_ref);
  if (!productId) return fail(10001, "请输入有效的 HStora 商品 ID 或商品链接");
  try {
    const product = await getHstoraProduct(ctx.env, productId);
    return json({
      id: String(product.id), name: String(product.name || ""),
      short_description: String(product.short_description || ""), description: String(product.description || ""),
      price: Number(product.price), currency: String(product.currency || "USD"), stock_available: String(product.delivery_type).toLowerCase()==="manual" ? null : (()=>{try{return hstoraStock(product)}catch{return null}})(),
      stock_raw: product.stock_available ?? null,
      integration_warning: String(product.delivery_type).toLowerCase()==="manual" ? "人工交付：可接受订购，付款后等待供应商交付；无数量库存保证" : "",

      delivery_type: String(product.delivery_type || ""), price_tiers: Array.isArray(product.price_tiers) ? product.price_tiers : [],
      product_url: String(product.product_url || `${ORIGIN}/en/product/${productId}`), updated_at: product.updated_at || null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "HStora 商品检测失败";
    const status = error instanceof HstoraError && error.status === 503 ? 503 : 502;
    return fail(60001, message, status);
  }
}

function supplierPrice(product: Row, quantity: number) {
  let price = Number(product.price);
  const tiers = (Array.isArray(product.price_tiers) ? product.price_tiers : []).slice().sort((a: Row, b: Row) => Number(a.min_quantity) - Number(b.min_quantity));
  for (const tier of tiers) {
    if (quantity >= Number(tier.min_quantity) && Number(tier.unit_price) > 0) price = Number(tier.unit_price);
  }
  return price;
}

export async function purchaseHstora(env: Env, item: Row, product: Row, idempotencyKey: string, sourceId = "primary", checkedProduct?: Row, fixedExternalOrderId?: string) {
  const productId = productIdFromRef(product.external_product_id);
  if (!productId) throw new Error("HStora 商品 ID 无效");
  const quantity = Number(item.quantity);
  const sourceToken = String(sourceId).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16) || "primary";
  const externalOrderId = fixedExternalOrderId || `forest-${item.order_id}-${item.id}-${sourceToken}`;
  const query = `external_order_id=${encodeURIComponent(externalOrderId)}`;
  let order: Row;
  try {
    order = await request(env, "GET", "/api/v1/orders/lookup", query);
  } catch (error) {
    if (!(error instanceof HstoraError) || error.status !== 404) throw error;
  const current = checkedProduct || await getHstoraProduct(env, productId);
  if (!["auto","manual"].includes(String(current.delivery_type || "").toLowerCase())) throw new Error("HStora 商品不是自动发货商品");
  if (hstoraStock(current) < quantity) throw new Error("HStora 商品库存不足");
  if (String(current.currency || "USD").toUpperCase() !== "USD") throw new Error("HStora 商品币种不是 USD，已停止采购");
  const cost = supplierPrice(current, quantity), saleCurrency = String(item.currency || product.currency || "CNY").toUpperCase();
  const rate = Number(env.CNY_PER_USDT || 7.2), sale = Number(item.unit_price) / (saleCurrency === "CNY" ? rate : 1);
  if (!(cost > 0) || !(sale > cost)) throw new Error(`供应价 ${cost} USD 已达到或超过 Forest 售价，已停止采购`);

    await authorizePurchase(env,item,externalOrderId,productId,usdMicros((cost*quantity).toFixed(6)));
    try {
      await assertNewPurchaseEnabled(env);
      order = await request(env, "POST", "/api/v1/orders", "", { product_id: Number(productId), quantity, external_order_id: externalOrderId }, idempotencyKey);
      await purchaseResult(env,externalOrderId,order);
    }catch(error){await purchaseResult(env,externalOrderId);throw error;}
  }
  await purchaseResult(env,externalOrderId,order);
  const items = order?.delivery?.items;
  if (String(order.status).toLowerCase() !== "delivered" || !order?.delivery?.available || !Array.isArray(items)) {
    if (["processing","pending"].includes(String(order.status).toLowerCase())) throw new HstoraPendingError(String(order.id || ""));
    throw new Error(`HStora 订单未交付，当前状态：${String(order.status)}`);
  }
  if (items.length !== quantity) throw new Error("HStora 返回的发货数量不正确");
  return { orderId: String(order.id || ""), items };
}
