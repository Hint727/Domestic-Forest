import { resolvePaymentRate, paymentRateRecord } from "./payment-rate";
import { sealCheckout, PurchaseSafetyBlocked } from "./purchase-safety";
import { strongGuestCredential, expirePendingOrders, checkoutError, checkoutIp } from "./checkout-security";
import type { Context } from "./types";
import { body, decimal, fail, hmac, id, iso, json, money, now } from "./utils";
import { cachedSupplierStock, requireSupplierStock } from "./supplier-inventory";
import { uniqueCryptoAmount } from "./payment-amount";

type Row = Record<string, any>;
const owner = (ctx: Context) => ctx.user ? `u:${ctx.user.id}` : `s:${ctx.sessionToken}`;
const canAccess = (ctx: Context, order: Row) => (ctx.user && order.owner_id === ctx.user.id) || (!order.owner_id && order.session_hash === ctx.sessionToken);
const quantity = (value: unknown) => Number(value ?? 1);
const validQuantity = (value: unknown) => Number.isSafeInteger(quantity(value)) && quantity(value)>=1 && quantity(value)<=5000;
async function configNumber(ctx: Context, key: string, fallback: number) { const row = await ctx.env.DB.prepare("SELECT config_value FROM site_configs WHERE config_key=?").bind(key).first<Row>(); return Number(row?.config_value || fallback); }

export async function getCart(ctx: Context) {
  const rows = await ctx.env.DB.prepare("SELECT x.*,p.title product_title,p.cover_url,p.base_price,p.currency,p.delivery_type,p.manual_delivery_confirmed,p.split_purchase_enabled,s.name spec_name,s.price spec_price,(SELECT COUNT(*) FROM inventory i WHERE i.product_id=p.id AND ((x.spec_id IS NULL AND i.spec_id IS NULL) OR i.spec_id=x.spec_id) AND i.status='AVAILABLE') stock FROM carts x JOIN products p ON p.id=x.product_id LEFT JOIN product_specs s ON s.id=x.spec_id WHERE x.owner_key=? ORDER BY x.created_at").bind(owner(ctx)).all<Row>();
  const items = await Promise.all((rows.results || []).map(async row => {
    const price = Number(row.spec_price || row.base_price);
    // x.id 是购物车项 ID；供应商库存必须用商品 ID 查询货源，否则所有 API 商品都会得到 0 库存。
    const stock = row.delivery_type === "API" ? await cachedSupplierStock(ctx.env,{ ...row, id: row.product_id }) : Number(row.stock);
    return { id: row.id, product_id: row.product_id, spec_id: row.spec_id, product_title: row.product_title, spec_name: row.spec_name, cover_url: row.cover_url, currency: row.currency || "CNY", unit_price: price, quantity: row.quantity, subtotal: Number((price * row.quantity).toFixed(6)), stock_available: stock };
  }));
  return json({ items, total_amount: Number(items.reduce((sum, item) => sum + item.subtotal, 0).toFixed(6)) });
}

export async function addCart(ctx: Context) {
  const data = await body<Row>(ctx.request);
  if(!validQuantity(data.quantity))return fail(30004,"购买数量必须是 1–5000 的整数");
  const product = await ctx.env.DB.prepare("SELECT id,currency FROM products WHERE id=? AND is_enabled=1 AND is_deleted=0").bind(data.product_id).first<Row>();
  if (!product) return fail(30001, "商品不存在", 404);
  if (data.spec_id) { const spec = await ctx.env.DB.prepare("SELECT id FROM product_specs WHERE id=? AND product_id=? AND is_deleted=0 AND is_visible=1").bind(data.spec_id, data.product_id).first(); if (!spec) return fail(30003, "商品规格不存在"); }
  const otherCurrency = await ctx.env.DB.prepare("SELECT p.currency FROM carts x JOIN products p ON p.id=x.product_id WHERE x.owner_key=? AND COALESCE(p.currency,'CNY')<>? LIMIT 1").bind(owner(ctx), product.currency || "CNY").first();
  if (otherCurrency) return fail(40009, "不同币种的商品请分开加入购物车");
  const current = await ctx.env.DB.prepare("SELECT * FROM carts WHERE owner_key=? AND product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?)").bind(owner(ctx), data.product_id, data.spec_id || null, data.spec_id || null).first<Row>();
  const ts = now();
  if (current) await ctx.env.DB.prepare("UPDATE carts SET quantity=MIN(5000,quantity+?),updated_at=? WHERE id=? AND owner_key=?").bind(quantity(data.quantity), ts, current.id, owner(ctx)).run();
  else await ctx.env.DB.prepare("INSERT INTO carts(id,owner_key,product_id,spec_id,quantity,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(id(), owner(ctx), data.product_id, data.spec_id || null, quantity(data.quantity), ts, ts).run();
  return json(null);
}

export async function updateCart(ctx: Context) { const data = await body<Row>(ctx.request); if(!validQuantity(data.quantity))return fail(30004,"购买数量必须是 1–5000 的整数"); await ctx.env.DB.prepare("UPDATE carts SET quantity=?,updated_at=? WHERE id=? AND owner_key=?").bind(quantity(data.quantity), now(), ctx.params.id, owner(ctx)).run(); return json(null); }
export async function removeCart(ctx: Context) { await ctx.env.DB.prepare("DELETE FROM carts WHERE id=? AND owner_key=?").bind(ctx.params.id, owner(ctx)).run(); return json(null); }

export async function createCartOrder(ctx: Context) {
  const data = await body<Row>(ctx.request), idem = String(data.idempotency_key || id());
  const existing = await ctx.env.DB.prepare("SELECT * FROM orders WHERE idempotency_key=?").bind(idem).first<Row>();
  if (existing) { if (!canAccess(ctx, existing)) return fail(10003, "无权访问该订单", 403); return json({ order: await orderDetail(ctx, existing), payment: payment(existing) }); }
  const email = String(data.email || "").trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(10001, "邮箱格式不正确");
  const queryName = String(data.query_name || "").trim(); if (!ctx.user && !strongGuestCredential(queryName)) return fail(10001, "查询凭据需为 12-32 位，同时包含文字和数字 ");
  const queryNameHash = ctx.user ? null : await hmac(ctx.env.JWT_SECRET, `${queryName.toLowerCase()}\n${email}`);
  const cart = await ctx.env.DB.prepare("SELECT x.*,p.title,p.base_price,p.currency,p.delivery_type,p.manual_delivery_confirmed,p.split_purchase_enabled,p.wholesale_enabled,s.id resolved_spec_id,s.name spec_name,s.price spec_price FROM carts x JOIN products p ON p.id=x.product_id AND p.is_enabled=1 AND p.is_deleted=0 LEFT JOIN product_specs s ON s.id=x.spec_id AND s.product_id=p.id AND s.is_deleted=0 AND s.is_visible=1 WHERE x.owner_key=?").bind(owner(ctx)).all<Row>();
  const items = cart.results || [];
  if (!items.length) return fail(40008, "购物车为空");
  if (items.some(row => row.spec_id && !row.resolved_spec_id)) return fail(30003, "购物车中存在已失效的商品规格，请删除后重新选择");
  const currencies = new Set(items.map(row => String(row.currency || "CNY").toUpperCase()));
  if (currencies.size !== 1) return fail(40009, "不同币种的商品请分开结算");
  const currency = [...currencies][0];
  const channel = await ctx.env.DB.prepare("SELECT config_data FROM payment_channels WHERE channel_code=? AND is_enabled=1 AND is_deleted=0").bind(String(data.payment_method || "")).first<Row>();
  if (!channel) return fail(50001, "支付渠道不可用");
  const pricedItems = [];
  for (const row of items) {
    if(!validQuantity(row.quantity))return fail(30004,"购物车数量异常，请重新设置数量");
    row.quantity = quantity(row.quantity);
    row.unit_price = Number(row.spec_price || row.base_price);
    if (Number(row.wholesale_enabled)) { const rule = await ctx.env.DB.prepare("SELECT unit_price FROM wholesale_rules WHERE product_id=? AND (spec_id=? OR spec_id IS NULL) AND min_quantity<=? ORDER BY min_quantity DESC LIMIT 1").bind(row.product_id, row.spec_id || null, row.quantity).first<Row>(); if (rule) row.unit_price = Number(rule.unit_price); }
    if(!Number.isFinite(row.unit_price) || row.unit_price<=0)return fail(30004,"商品价格配置异常");
    if (row.delivery_type === "API") { try { await requireSupplierStock(ctx.env,{ ...row, id: row.product_id },row.quantity,row.unit_price); } catch (error) { return fail(error instanceof PurchaseSafetyBlocked?60002:30002,`${row.title}：${error instanceof Error ? error.message : "供应商实时库存不足"}`,409); } }
    pricedItems.push(row);
  }
  const config = JSON.parse(channel.config_data || "{}"), total = Number(pricedItems.reduce((sum, row) => sum + row.unit_price * row.quantity, 0).toFixed(6)), quote = await resolvePaymentRate(ctx.env,config), rate = quote.rate;
  if (!Number.isFinite(rate) || !(rate > 0) || !Number.isFinite(total) || total <= 0) return fail(50001, "USDT 汇率配置错误");
  const oid = id(), ts = now(), expires = ts + (await configNumber(ctx, "order_expire_minutes", 30)) * 60, statements = [];
  await expirePendingOrders(ctx);
  const cryptoAmount = await uniqueCryptoAmount(ctx, currency === "USDT" ? total : total / rate, String(config.wallet_address), oid, ts, expires);
  const fiatAmount = currency === "USDT" ? money(total * rate) : money(total);
  statements.push(ctx.env.DB.prepare("INSERT INTO orders(id,order_no,idempotency_key,owner_id,session_hash,email,query_name,query_name_hash,status,order_type,payment_method,wallet_address,crypto_amount,fiat_amount,expires_at,created_at,updated_at,checkout_ip_hash) VALUES(?,?,?,?,?,?,NULL,?,'PENDING','CART',?,?,?,?,?,?,?,?)").bind(oid, `F${Date.now()}${Math.floor(Math.random() * 900 + 100)}`, idem, ctx.user?.id || null, ctx.user ? null : ctx.sessionToken, email, queryNameHash, String(data.payment_method), String(config.wallet_address), cryptoAmount, fiatAmount, expires, ts, ts, await checkoutIp(ctx)));
  statements.push(paymentRateRecord(ctx,oid,quote));
  for (const row of pricedItems) {
    row.order_item_id=id();
    statements.push(ctx.env.DB.prepare("INSERT INTO order_items(id,order_id,product_id,spec_id,product_title,spec_name,quantity,unit_price,currency,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(row.order_item_id, oid, row.product_id, row.spec_id, row.title, row.spec_name, row.quantity, decimal(row.unit_price), currency, ts));
    if (row.delivery_type === "LOCAL") {
      const reserved = await ctx.env.DB.prepare("UPDATE inventory SET status='RESERVED',order_id=?,reserved_at=? WHERE id IN (SELECT id FROM inventory WHERE product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?) AND status='AVAILABLE' LIMIT ?) AND status='AVAILABLE' RETURNING id").bind(oid, ts, row.product_id, row.spec_id, row.spec_id, row.quantity).all<Row>();
      if ((reserved.results || []).length < row.quantity) { await ctx.env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE order_id=? AND status='RESERVED'").bind(oid).run(); return fail(30002, `${row.title} 库存不足`, 409); }
    }
  }
  if(pricedItems.some(row=>row.delivery_type==='API'))statements.push(await sealCheckout(ctx.env,{id:oid,payment_method:String(data.payment_method),wallet_address:String(config.wallet_address),crypto_amount:cryptoAmount,created_at:ts,expires_at:expires},pricedItems.map(row=>({id:row.order_item_id,product_id:row.product_id,spec_id:row.spec_id,quantity:row.quantity,unit_price:decimal(row.unit_price),currency}))));
  // Clean up only the rows included in this order. Keep later additions.
  for (const row of pricedItems) {
    statements.push(ctx.env.DB.prepare("DELETE FROM carts WHERE id=? AND owner_key=? AND quantity=?").bind(row.id,owner(ctx),row.quantity));
    statements.push(ctx.env.DB.prepare("UPDATE carts SET quantity=quantity-?,updated_at=? WHERE id=? AND owner_key=? AND quantity>?").bind(row.quantity,ts,row.id,owner(ctx),row.quantity));
  }
  try { await ctx.env.DB.batch(statements); } catch (error) { await ctx.env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE order_id=? AND status='RESERVED'").bind(oid).run(); const message=checkoutError(error); if(message)return fail(40010,message,409); throw error; }
  const order = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(oid).first<Row>();
  return json({ order: await orderDetail(ctx, order!), payment: payment(order!) }, 201);
}

async function orderDetail(ctx: Context, order: Row) { const rows = await ctx.env.DB.prepare("SELECT * FROM order_items WHERE order_id=?").bind(order.id).all<Row>(); return { id: order.id, order_no: order.order_no, total_amount: Number(order.fiat_amount), actual_amount: Number(order.fiat_amount), status: order.status, order_type: order.order_type, payment_method: order.payment_method, created_at: iso(order.created_at), email: order.email, points_deducted: 0, points_discount: 0, expires_at: iso(order.expires_at), paid_at: iso(order.paid_at), delivered_at: iso(order.delivered_at), items: (rows.results || []).map(item => ({ id: item.id, product_id: item.product_id, product_title: item.product_title, spec_name: item.spec_name, quantity: item.quantity, currency: item.currency || "CNY", unit_price: Number(item.unit_price), subtotal: Number(item.unit_price) * item.quantity })) }; }
function payment(order: Row) { return { order_id: order.id, payment_url: "", expires_at: iso(order.expires_at), wallet_address: order.wallet_address, crypto_amount: order.crypto_amount, chain: order.payment_method }; }
export async function repay(ctx: Context) { const order = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(ctx.params.id).first<Row>(); if (!order) return fail(40001, "订单不存在", 404); const own = (ctx.user && (order.owner_id === ctx.user.id)) || (!order.owner_id && order.session_hash === ctx.sessionToken); if (!own) return fail(40001, "订单不存在", 404); if (order.status !== "PENDING" || Number(order.expires_at)<=now()) return fail(40005, "订单状态不允许重新支付"); return json(payment(order)); }
export async function points(ctx: Context) { if (!ctx.user) return fail(10002, "请先登录", 401); return json({ total_points: 0, list: [], pagination: { page: 1, page_size: 20, total: 0, total_pages: 1 } }); }
