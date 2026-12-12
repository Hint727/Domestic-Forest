import { resolvePaymentRate, paymentRateRecord } from "./payment-rate";
import { sealCheckout, PurchaseSafetyBlocked } from "./purchase-safety";
import { strongGuestCredential, expirePendingOrders, checkoutError, checkoutIp } from "./checkout-security";
import type { Context } from "./types";
import { body, decimal, decrypt, fail, hmac, id, iso, json, money, now, page, paginated } from "./utils";
import { fulfillItem } from "./supplier";
import { requireSupplierStock } from "./supplier-inventory";
import { uniqueCryptoAmount } from "./payment-amount";
import { detectBscPayment } from "./payment";

type Row = Record<string, any>;
function canAccess(ctx: Context, order: Row) { return (ctx.user && order.owner_id === ctx.user.id) || (!order.owner_id && order.session_hash === ctx.sessionToken); }
function brief(o: Row) { return { id: o.id, order_no: o.order_no, total_amount: Number(o.fiat_amount), actual_amount: Number(o.fiat_amount), status: o.status, order_type: o.order_type, payment_method: o.payment_method, created_at: iso(o.created_at), usdt_tx_id: o.txid || undefined }; }
async function detail(ctx: Context, o: Row) {
  const rows = await ctx.env.DB.prepare("SELECT * FROM order_items WHERE order_id=? ORDER BY created_at").bind(o.id).all<Row>();
  return { ...brief(o), email: o.email || "", points_deducted: 0, points_discount: 0, expires_at: iso(o.expires_at), paid_at: iso(o.paid_at), delivered_at: iso(o.delivered_at), items: (rows.results || []).map(i => ({ id: i.id, product_id: i.product_id, product_title: i.product_title, spec_name: i.spec_name, quantity: i.quantity, currency: i.currency || "CNY", unit_price: Number(i.unit_price), subtotal: Number(i.unit_price) * i.quantity })) };
}
function payment(o: Row) { return { order_id: o.id, payment_url: "", expires_at: iso(o.expires_at), wallet_address: o.wallet_address, crypto_amount: o.crypto_amount, chain: o.payment_method }; }
async function channel(ctx: Context, code: string) {
  const row = await ctx.env.DB.prepare("SELECT * FROM payment_channels WHERE channel_code=? AND is_enabled=1 AND is_deleted=0").bind(code).first<Row>();
  if (!row) return null; const config = JSON.parse(row.config_data || "{}"); return { row, config };
}
async function configNumber(ctx: Context, key: string, fallback: number) { const r = await ctx.env.DB.prepare("SELECT config_value FROM site_configs WHERE config_key=?").bind(key).first<Row>(); return Number(r?.config_value || fallback); }

export async function createOrder(ctx: Context) {
  const data = await body<Row>(ctx.request); const existing = data.idempotency_key ? await ctx.env.DB.prepare("SELECT * FROM orders WHERE idempotency_key=?").bind(String(data.idempotency_key)).first<Row>() : null;
  if (existing) { if (!canAccess(ctx, existing)) return fail(10003, "无权访问该订单", 403); return json({ order: await detail(ctx, existing), payment: payment(existing) }); }
  const email = String(data.email || "").trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(10001, "邮箱格式不正确");
  const queryName = String(data.query_name || "").trim(); if (!ctx.user && !strongGuestCredential(queryName)) return fail(10001, "查询凭据需为 12-32 位，同时包含文字和数字 ");
  const queryNameHash = ctx.user ? null : await hmac(ctx.env.JWT_SECRET, `${queryName.toLowerCase()}\n${email}`);
  const quantity = Number(data.quantity ?? 1); if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 5000) return fail(30004, "购买数量必须是 1–5000 的整数"); const product = await ctx.env.DB.prepare("SELECT * FROM products WHERE id=? AND is_enabled=1 AND is_deleted=0").bind(String(data.product_id || "")).first<Row>();
  if (!product) return fail(30001, "商品不存在", 404); if (quantity > 5000) return fail(30004, "单次购买数量不能超过 5000");
  let unitPrice = Number(product.base_price), spec: Row | null = null;
  if (data.spec_id) { spec = await ctx.env.DB.prepare("SELECT * FROM product_specs WHERE id=? AND product_id=? AND is_deleted=0 AND is_visible=1").bind(String(data.spec_id), product.id).first<Row>(); if (!spec) return fail(30003, "商品规格不存在"); unitPrice = Number(spec.price); }
  if (Number(product.wholesale_enabled)) { const rule = await ctx.env.DB.prepare("SELECT unit_price FROM wholesale_rules WHERE product_id=? AND (spec_id=? OR spec_id IS NULL) AND min_quantity<=? ORDER BY min_quantity DESC LIMIT 1").bind(product.id, spec?.id || null, quantity).first<Row>(); if (rule) unitPrice = Number(rule.unit_price); }
  if (product.delivery_type === "API") { try { await requireSupplierStock(ctx.env,product,quantity,unitPrice); } catch (error) { return fail(error instanceof PurchaseSafetyBlocked?60002:30002,error instanceof Error ? error.message : "供应商实时库存不足",409); } }
  const pay = await channel(ctx, String(data.payment_method || "")); if (!pay) return fail(50001, "支付渠道不可用");
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) return fail(30004, "商品价格配置异常");
  const total = Number((unitPrice * quantity).toFixed(6)), quote = await resolvePaymentRate(ctx.env,pay.config), rate = quote.rate; if (!Number.isFinite(rate) || !(rate > 0)) return fail(50001, "USDT 汇率配置错误");
  const currency = String(product.currency || "CNY").toUpperCase();
  const oid = id(), ts = now(), expires = ts + (await configNumber(ctx, "order_expire_minutes", 30)) * 60; const ownerId = ctx.user?.id || null; const sessionHash = ownerId ? null : ctx.sessionToken; const idem = String(data.idempotency_key || id());
  await expirePendingOrders(ctx);
  const cryptoAmount = await uniqueCryptoAmount(ctx, currency === "USDT" ? total : total / rate, String(pay.config.wallet_address), oid, ts, expires);
  const orderItemId=id();
  const fiatAmount = currency === "USDT" ? money(total * rate) : money(total);
  const statements = [ctx.env.DB.prepare("INSERT INTO orders(id,order_no,idempotency_key,owner_id,session_hash,email,query_name,query_name_hash,status,order_type,payment_method,wallet_address,crypto_amount,fiat_amount,expires_at,created_at,updated_at,checkout_ip_hash) VALUES(?,?,?,?,?,?,NULL,?,'PENDING','DIRECT',?,?,?,?,?,?,?,?)").bind(oid, `F${Date.now()}${Math.floor(Math.random()*900+100)}`, idem, ownerId, sessionHash, email, queryNameHash, String(data.payment_method), String(pay.config.wallet_address), cryptoAmount, fiatAmount, expires, ts, ts, await checkoutIp(ctx)), ctx.env.DB.prepare("INSERT INTO order_items(id,order_id,product_id,spec_id,product_title,spec_name,quantity,unit_price,currency,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(orderItemId, oid, product.id, spec?.id || null, product.title, spec?.name || null, quantity, decimal(unitPrice), currency, ts)];
  statements.push(paymentRateRecord(ctx,oid,quote));
  if(product.delivery_type === "API")statements.push(await sealCheckout(ctx.env,{id:oid,payment_method:String(data.payment_method),wallet_address:String(pay.config.wallet_address),crypto_amount:cryptoAmount,created_at:ts,expires_at:expires},[{id:orderItemId,product_id:product.id,spec_id:spec?.id||null,quantity,unit_price:decimal(unitPrice),currency}]));
  if (product.delivery_type === "LOCAL") {
    const reserved = await ctx.env.DB.prepare("UPDATE inventory SET status='RESERVED',order_id=?,reserved_at=? WHERE id IN (SELECT id FROM inventory WHERE product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?) AND status='AVAILABLE' LIMIT ?) AND status='AVAILABLE' RETURNING id").bind(oid, ts, product.id, spec?.id || null, spec?.id || null, quantity).all<Row>();
    if ((reserved.results || []).length < quantity) { await ctx.env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE order_id=? AND status='RESERVED'").bind(oid).run(); return fail(30002, "库存不足", 409, { available: (reserved.results || []).length }); }
  }
  try { await ctx.env.DB.batch(statements); } catch (error) { await ctx.env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE order_id=? AND status='RESERVED'").bind(oid).run(); const message=checkoutError(error); if(message)return fail(40010,message,409); throw error; }
  const order = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(oid).first<Row>(); return json({ order: await detail(ctx, order!), payment: payment(order!) }, 201);
}

export async function orderStatus(ctx: Context) {
  const o = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(ctx.params.id).first<Row>(); if (!o || !canAccess(ctx, o)) return fail(40001, "订单不存在", 404);
  if (o.status === "PENDING" && o.expires_at <= now()) { await expire(ctx, o.id); o.status = (await ctx.env.DB.prepare("SELECT status FROM orders WHERE id=?").bind(o.id).first<Row>())?.status || o.status; }
  return json({ order_id: o.id, status: o.status, expires_at: iso(o.expires_at), remaining_seconds: Math.max(0, o.expires_at - now()), payment_url: "" });
}
export async function refreshStatus(ctx: Context) {
  const o = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(ctx.params.id).first<Row>();
  if (!o || !canAccess(ctx, o)) return fail(40001, "订单不存在", 404);
  let chainCheckStatus = "NOT_APPLICABLE";
  if (["PENDING", "EXPIRED"].includes(String(o.status)) && o.payment_method === "usdt_bep20") {
    try { const matched=await detectBscPayment(ctx, o); chainCheckStatus=matched?"MATCHED":"NOT_FOUND"; if (matched) o.status = "PAID"; } catch(error) { chainCheckStatus=String(error).includes("PAYMENT_STOCK_UNAVAILABLE")?"STOCK_REQUIRED":"UNAVAILABLE"; }
  }
  if (o.status === "PENDING" && o.expires_at <= now()) { await expire(ctx, o.id); o.status = (await ctx.env.DB.prepare("SELECT status FROM orders WHERE id=?").bind(o.id).first<Row>())?.status || o.status; }
  return json({ order_id: o.id, status: o.status, expires_at: iso(o.expires_at), remaining_seconds: Math.max(0, o.expires_at - now()), payment_url: "", chain_check_status: chainCheckStatus, chain_checked_at: iso(now()) });
}
async function expire(ctx: Context, orderId: string) { await ctx.env.DB.batch([ctx.env.DB.prepare("UPDATE orders SET status='EXPIRED',updated_at=? WHERE id=? AND status='PENDING'").bind(now(), orderId), ctx.env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE order_id=? AND status='RESERVED' AND EXISTS(SELECT 1 FROM orders o WHERE o.id=inventory.order_id AND o.status='EXPIRED')").bind(orderId)]); }

export async function queryOrders(ctx: Context) {
  const data = await body<Row>(ctx.request), identifier=String(data.order_id||data.order_no||(Array.isArray(data.order_ids)?data.order_ids[0]:"")).trim(), queryName=String(data.query_name||"").trim(), email=String(data.email||(Array.isArray(data.emails)?data.emails[0]:"")).trim().toLowerCase();
  if (identifier.length > 128 || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return json([]);
  if (queryName && !/^[\p{L}\p{N}_ .-]{2,32}$/u.test(queryName)) return json([]);
  if (!identifier && !queryName && !(ctx.user && email)) return json([]);
  if (queryName && email) {
    const credentialHash=await hmac(ctx.env.JWT_SECRET,`${queryName.toLowerCase()}\n${email}`), ts=now();
    const attempt=await ctx.env.DB.prepare("SELECT * FROM order_query_failures WHERE credential_hash=?").bind(credentialHash).first<Row>();
    if (attempt&&Number(attempt.blocked_until)>ts) return json([]);
    const rows=await ctx.env.DB.prepare("SELECT * FROM orders WHERE owner_id IS NULL AND lower(email)=lower(?) AND (query_name_hash=? OR (query_name_hash IS NULL AND lower(query_name)=lower(?))) ORDER BY created_at DESC LIMIT 20").bind(email,credentialHash,queryName).all<Row>();
    if ((rows.results||[]).length) {
      await ctx.env.DB.batch([ctx.env.DB.prepare("UPDATE orders SET query_name_hash=?,query_name=NULL WHERE owner_id IS NULL AND lower(email)=lower(?) AND query_name_hash IS NULL AND lower(query_name)=lower(?)").bind(credentialHash,email,queryName),ctx.env.DB.prepare("DELETE FROM order_query_failures WHERE credential_hash=?").bind(credentialHash)]);
      return json((rows.results||[]).map(brief));
    }
    const failures=attempt&&ts-Number(attempt.window_started_at)<3600?Number(attempt.failure_count)+1:1;
    const cooldown=failures<3?0:Math.min(900,2**Math.min(10,failures-3)*5);
    await ctx.env.DB.prepare("INSERT INTO order_query_failures(credential_hash,failure_count,window_started_at,blocked_until,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(credential_hash) DO UPDATE SET failure_count=excluded.failure_count,window_started_at=excluded.window_started_at,blocked_until=excluded.blocked_until,updated_at=excluded.updated_at").bind(credentialHash,failures,attempt&&ts-Number(attempt.window_started_at)<3600?attempt.window_started_at:ts,ts+cooldown,ts).run();
    return json([]);
  }
  if (!identifier && ctx.user && email) { const rows=await ctx.env.DB.prepare("SELECT * FROM orders WHERE owner_id=? AND email=? ORDER BY created_at DESC LIMIT 20").bind(ctx.user.id,email).all<Row>(); return json((rows.results||[]).map(brief)); }
  const order=await ctx.env.DB.prepare("SELECT * FROM orders WHERE (id=? OR order_no=?) LIMIT 1").bind(identifier,identifier).first<Row>();
  if (!order) return json([]); const authorized=canAccess(ctx,order);
  return json(authorized?[brief(order)]:[]);
}

export async function userOrders(ctx: Context) { if (!ctx.user) return fail(10002, "请先登录", 401); const p = page(ctx.url); const status = ctx.url.searchParams.get("status"); const params: unknown[] = [ctx.user.id]; let where = "owner_id=?"; if (status) { where += " AND status=?"; params.push(status); } const c = await ctx.env.DB.prepare(`SELECT COUNT(*) n FROM orders WHERE ${where}`).bind(...params).first<Row>(); const rows = await ctx.env.DB.prepare(`SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...params, p.pageSize, p.offset).all<Row>(); return json(paginated((rows.results || []).map(brief), Number(c?.n || 0), p.page, p.pageSize)); }

export async function deliver(ctx: Context) {
  const data = await body<Row>(ctx.request); const ids = Array.isArray(data.order_ids) ? data.order_ids.slice(0, 20).map(String) : []; const results = [];
  const queryName=String(data.query_name||"").trim(), queryEmail=String(data.email||"").trim().toLowerCase(), credentialHash=queryName&&queryEmail?await hmac(ctx.env.JWT_SECRET,`${queryName.toLowerCase()}\n${queryEmail}`):"";
  const validCredentials=/^[\p{L}\p{N}_ .-]{2,32}$/u.test(queryName)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(queryEmail);
  for (const oid of ids) { const o = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(oid).first<Row>(); const credentialAccess=Boolean(o&&!o.owner_id&&validCredentials&&String(o.email||"").toLowerCase()===queryEmail&&(o.query_name_hash===credentialHash||(!o.query_name_hash&&String(o.query_name||"").toLowerCase()===queryName.toLowerCase()))); if (!o || (!canAccess(ctx, o)&&!credentialAccess)) continue; if (credentialAccess&&!o.query_name_hash) await ctx.env.DB.prepare("UPDATE orders SET query_name_hash=?,query_name=NULL WHERE id=? AND query_name_hash IS NULL").bind(credentialHash,o.id).run(); if (!["PAID","DELIVERED"].includes(o.status)) { results.push({ order_id: oid, status: o.status, groups: [] }); continue; }
    const items = await ctx.env.DB.prepare("SELECT * FROM order_items WHERE order_id=?").bind(oid).all<Row>(); const groups = []; let fulfilled = true;
    for (const item of items.results || []) { const product = await ctx.env.DB.prepare("SELECT * FROM products WHERE id=?").bind(item.product_id).first<Row>(); if (o.status === "PAID" && product?.delivery_type === "API") { try { await fulfillItem(ctx.env, item, product); } catch { fulfilled = false; } } const cards = await ctx.env.DB.prepare("SELECT * FROM inventory WHERE order_id=? AND product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?) AND status IN('RESERVED','SOLD') LIMIT ?").bind(oid, item.product_id, item.spec_id, item.spec_id, item.quantity).all<Row>(); const keys = []; for (const card of cards.results || []) keys.push(await decrypt(ctx.env.INVENTORY_SECRET, card.encrypted_content, card.content_iv)); const complete=keys.length===Number(item.quantity); if (!complete) fulfilled = false; groups.push({ product_title: item.product_title, spec_name: item.spec_name, card_keys: complete?keys:[] }); }
    if (o.status === "PAID" && fulfilled) await ctx.env.DB.batch([ctx.env.DB.prepare("UPDATE inventory SET status='SOLD',sold_at=? WHERE order_id=? AND status='RESERVED'").bind(now(), oid), ctx.env.DB.prepare("UPDATE orders SET status='DELIVERED',delivered_at=?,updated_at=? WHERE id=? AND status='PAID'").bind(now(), now(), oid)]); results.push({ order_id: oid, status: fulfilled ? "DELIVERED" : o.status, groups });
  } return json(results);
}

export async function exportKeys(ctx: Context) { const o = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(ctx.params.id).first<Row>(); if (!o || !canAccess(ctx, o) || o.status !== "DELIVERED") return fail(40003, "订单尚未交付"); const cards = await ctx.env.DB.prepare("SELECT encrypted_content,content_iv FROM inventory WHERE order_id=? AND status='SOLD'").bind(o.id).all<Row>(); const values = []; for (const c of cards.results || []) values.push(await decrypt(ctx.env.INVENTORY_SECRET, c.encrypted_content, c.content_iv)); return json(values.join("\n")); }
