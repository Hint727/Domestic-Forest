import type { Context } from "./types";
import { body, decimal, fail, id, iso, json, money, now } from "./utils";

type Row = Record<string, any>;
const owner = (ctx: Context) => ctx.user ? `u:${ctx.user.id}` : `s:${ctx.sessionToken}`;

export async function getCart(ctx: Context) {
  const rows = await ctx.env.DB.prepare("SELECT x.*,p.title product_title,p.cover_url,p.base_price,p.currency,p.delivery_type,s.name spec_name,s.price spec_price,(SELECT COUNT(*) FROM inventory i WHERE i.product_id=p.id AND ((x.spec_id IS NULL AND i.spec_id IS NULL) OR i.spec_id=x.spec_id) AND i.status='AVAILABLE') stock FROM carts x JOIN products p ON p.id=x.product_id LEFT JOIN product_specs s ON s.id=x.spec_id WHERE x.owner_key=? ORDER BY x.created_at").bind(owner(ctx)).all<Row>();
  const items = (rows.results || []).map(row => {
    const price = Number(row.spec_price || row.base_price);
    const stock = row.delivery_type === "API" ? 999999 : Number(row.stock);
    return { id: row.id, product_id: row.product_id, spec_id: row.spec_id, product_title: row.product_title, spec_name: row.spec_name, cover_url: row.cover_url, currency: row.currency || "CNY", unit_price: price, quantity: row.quantity, subtotal: Number((price * row.quantity).toFixed(6)), stock_available: stock };
  });
  return json({ items, total_amount: Number(items.reduce((sum, item) => sum + item.subtotal, 0).toFixed(6)) });
}

export async function addCart(ctx: Context) {
  const data = await body<Row>(ctx.request);
  const product = await ctx.env.DB.prepare("SELECT id,currency FROM products WHERE id=? AND is_enabled=1 AND is_deleted=0").bind(data.product_id).first<Row>();
  if (!product) return fail(30001, "商品不存在", 404);
  const otherCurrency = await ctx.env.DB.prepare("SELECT p.currency FROM carts x JOIN products p ON p.id=x.product_id WHERE x.owner_key=? AND COALESCE(p.currency,'CNY')<>? LIMIT 1").bind(owner(ctx), product.currency || "CNY").first();
  if (otherCurrency) return fail(40009, "不同币种的商品请分开加入购物车");
  const current = await ctx.env.DB.prepare("SELECT * FROM carts WHERE owner_key=? AND product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?)").bind(owner(ctx), data.product_id, data.spec_id || null, data.spec_id || null).first<Row>();
  const ts = now();
  if (current) await ctx.env.DB.prepare("UPDATE carts SET quantity=?,updated_at=? WHERE id=?").bind(Math.min(100, current.quantity + Math.max(1, Number(data.quantity || 1))), ts, current.id).run();
  else await ctx.env.DB.prepare("INSERT INTO carts(id,owner_key,product_id,spec_id,quantity,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(id(), owner(ctx), data.product_id, data.spec_id || null, Math.max(1, Number(data.quantity || 1)), ts, ts).run();
  return json(null);
}

export async function updateCart(ctx: Context) { const data = await body<Row>(ctx.request), quantity = Math.max(1, Math.min(100, Number(data.quantity || 1))); await ctx.env.DB.prepare("UPDATE carts SET quantity=?,updated_at=? WHERE id=? AND owner_key=?").bind(quantity, now(), ctx.params.id, owner(ctx)).run(); return json(null); }
export async function removeCart(ctx: Context) { await ctx.env.DB.prepare("DELETE FROM carts WHERE id=? AND owner_key=?").bind(ctx.params.id, owner(ctx)).run(); return json(null); }

export async function createCartOrder(ctx: Context) {
  const data = await body<Row>(ctx.request), idem = String(data.idempotency_key || id());
  const existing = await ctx.env.DB.prepare("SELECT * FROM orders WHERE idempotency_key=?").bind(idem).first<Row>();
  if (existing) return json({ order: await orderDetail(ctx, existing), payment: payment(existing) });
  const cart = await ctx.env.DB.prepare("SELECT x.*,p.title,p.base_price,p.currency,p.delivery_type,s.name spec_name,s.price spec_price FROM carts x JOIN products p ON p.id=x.product_id AND p.is_enabled=1 AND p.is_deleted=0 LEFT JOIN product_specs s ON s.id=x.spec_id WHERE x.owner_key=?").bind(owner(ctx)).all<Row>();
  const items = cart.results || [];
  if (!items.length) return fail(40008, "购物车为空");
  const currencies = new Set(items.map(row => String(row.currency || "CNY").toUpperCase()));
  if (currencies.size !== 1) return fail(40009, "不同币种的商品请分开结算");
  const currency = [...currencies][0];
  const channel = await ctx.env.DB.prepare("SELECT config_data FROM payment_channels WHERE channel_code=? AND is_enabled=1 AND is_deleted=0").bind(String(data.payment_method || "")).first<Row>();
  if (!channel) return fail(50001, "支付渠道不可用");
  const config = JSON.parse(channel.config_data || "{}"), total = Number(items.reduce((sum, row) => sum + Number(row.spec_price || row.base_price) * Number(row.quantity), 0).toFixed(6)), rate = Number(config.cny_per_usdt || ctx.env.CNY_PER_USDT || 7.2);
  if (!(rate > 0)) return fail(50001, "USDT 汇率配置错误");
  const cryptoAmount = currency === "USDT" ? decimal(total) : decimal(total / rate);
  const fiatAmount = currency === "USDT" ? money(total * rate) : money(total);
  const oid = id(), ts = now(), expires = ts + 1800, statements = [];
  statements.push(ctx.env.DB.prepare("INSERT INTO orders(id,order_no,idempotency_key,owner_id,session_hash,email,status,order_type,payment_method,wallet_address,crypto_amount,fiat_amount,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,'PENDING','CART',?,?,?,?,?,?,?)").bind(oid, `F${Date.now()}${Math.floor(Math.random() * 900 + 100)}`, idem, ctx.user?.id || null, ctx.user ? null : ctx.sessionToken, String(data.email || ""), String(data.payment_method), String(config.wallet_address), cryptoAmount, fiatAmount, expires, ts, ts));
  for (const row of items) {
    statements.push(ctx.env.DB.prepare("INSERT INTO order_items(id,order_id,product_id,spec_id,product_title,spec_name,quantity,unit_price,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id(), oid, row.product_id, row.spec_id, row.title, row.spec_name, Number(row.quantity), decimal(row.spec_price || row.base_price), ts));
    if (row.delivery_type === "LOCAL") {
      const cards = await ctx.env.DB.prepare("SELECT id FROM inventory WHERE product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?) AND status='AVAILABLE' LIMIT ?").bind(row.product_id, row.spec_id, row.spec_id, Number(row.quantity)).all<Row>();
      if ((cards.results || []).length < Number(row.quantity)) return fail(30002, `${row.title} 库存不足`, 409);
      for (const card of cards.results || []) statements.push(ctx.env.DB.prepare("UPDATE inventory SET status='RESERVED',order_id=? WHERE id=? AND status='AVAILABLE'").bind(oid, card.id));
    }
  }
  statements.push(ctx.env.DB.prepare("DELETE FROM carts WHERE owner_key=?").bind(owner(ctx)));
  await ctx.env.DB.batch(statements);
  const order = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(oid).first<Row>();
  return json({ order: await orderDetail(ctx, order!), payment: payment(order!) }, 201);
}

async function orderDetail(ctx: Context, order: Row) { const rows = await ctx.env.DB.prepare("SELECT * FROM order_items WHERE order_id=?").bind(order.id).all<Row>(); return { id: order.id, order_no: order.order_no, total_amount: Number(order.fiat_amount), actual_amount: Number(order.fiat_amount), status: order.status, order_type: order.order_type, payment_method: order.payment_method, created_at: iso(order.created_at), email: order.email, points_deducted: 0, points_discount: 0, expires_at: iso(order.expires_at), paid_at: iso(order.paid_at), delivered_at: iso(order.delivered_at), items: (rows.results || []).map(item => ({ id: item.id, product_id: item.product_id, product_title: item.product_title, spec_name: item.spec_name, quantity: item.quantity, unit_price: Number(item.unit_price), subtotal: Number(item.unit_price) * item.quantity })) }; }
function payment(order: Row) { return { order_id: order.id, payment_url: "", expires_at: iso(order.expires_at), wallet_address: order.wallet_address, crypto_amount: order.crypto_amount, chain: order.payment_method }; }
export async function repay(ctx: Context) { const order = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(ctx.params.id).first<Row>(); if (!order) return fail(40001, "订单不存在", 404); const own = (ctx.user && (ctx.user.role === "ADMIN" || order.owner_id === ctx.user.id)) || (!order.owner_id && order.session_hash === ctx.sessionToken); if (!own) return fail(40001, "订单不存在", 404); if (order.status !== "PENDING") return fail(40005, "订单状态不允许重新支付"); return json(payment(order)); }
export async function points(ctx: Context) { if (!ctx.user) return fail(10002, "请先登录", 401); return json({ total_points: 0, list: [], pagination: { page: 1, page_size: 20, total: 0, total_pages: 1 } }); }
