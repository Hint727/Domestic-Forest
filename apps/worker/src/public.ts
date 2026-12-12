import { publicTurnstileScenes } from "./turnstile-policy";
import { maskConfig } from "./admin-system";
import type { Context } from "./types";
import { cachedSupplierStock, supplierSources } from "./supplier-inventory";
import { body, bytesToBase64, decrypt, encrypt, fail, id, iso, json, money, now, page, paginated, sha256 } from "./utils";
import { createToken, hashPassword, PASSWORD_STORAGE_ITERATIONS, verifyPassword } from "./auth";

type Row = Record<string, any>;
const bool = (v: unknown) => Number(v) === 1;

async function profile(ctx: Context, userId: string) {
  const u = await ctx.env.DB.prepare("SELECT id,username,email,role,is_super_admin,points,created_at FROM users WHERE id=? AND is_deleted=0").bind(userId).first<Row>();
  return u ? { ...u, created_at: iso(u.created_at) } : null;
}

const CAPTCHA_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function captchaCode() {
  const random = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(random, value => CAPTCHA_ALPHABET[value % CAPTCHA_ALPHABET.length]).join("");
}

export async function captcha(ctx: Context) {
  const code = captchaCode();
  const device = ctx.request.headers.get("X-Device-Id") || "unknown";
  const sealed = await encrypt(ctx.env.JWT_SECRET, JSON.stringify({ code, exp: now() + 300, device: await sha256(device) }));
  const noise = crypto.getRandomValues(new Uint8Array(8));
  const lines = Array.from({ length: 4 }, (_, index) => `<line x1="${noise[index] % 90}" y1="${noise[index + 4] % 36}" x2="${20 + noise[index + 2] % 80}" y2="${noise[index + 1] % 36}" stroke="#94a3b8" stroke-width="1" opacity=".45"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40"><rect width="120" height="40" rx="6" fill="#f1f5f9"/>${lines}<text x="60" y="28" text-anchor="middle" font-family="monospace" font-size="24" font-weight="700" letter-spacing="5" fill="#0f172a">${code}</text></svg>`;
  return json({ captcha_id: `${sealed.iv}.${sealed.encrypted}`, captcha_image: `data:image/svg+xml;base64,${bytesToBase64(new TextEncoder().encode(svg))}`, captcha_required: true });
}

async function validCaptcha(ctx: Context, captchaId: string, answer: string) {
  try {
    const [iv, encrypted, extra] = captchaId.split(".");
    if (!iv || !encrypted || extra) return false;
    const payload = JSON.parse(await decrypt(ctx.env.JWT_SECRET, encrypted, iv)) as { code?: string; exp?: number; device?: string };
    const device = ctx.request.headers.get("X-Device-Id") || "unknown";
    return Number(payload.exp || 0) >= now() && payload.device === await sha256(device) && payload.code === answer.trim().toUpperCase();
  } catch { return false; }
}

export async function register(ctx: Context) {
  const data = await body<Row>(ctx.request); const username = String(data.username || "").trim(); const email = String(data.email || "").trim().toLowerCase(); const password = String(data.password || "");
  if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) return fail(10001, "用户名需为 3–32 位英文字母、数字或下划线", 400, { field: "username" });
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(10001, "请输入有效的邮箱地址", 400, { field: "email" });
  if (password.length < 8 || password.length > 128) return fail(10001, "密码长度需为 8–128 位", 400, { field: "password" });
  if (!(await validCaptcha(ctx, String(data.captcha_id || ""), String(data.captcha || "")))) return fail(20003, "验证码错误或已过期");
  const exists = await ctx.env.DB.prepare("SELECT username,email FROM users WHERE username=? OR email=?").bind(username, email).first<Row>();
  if (exists?.username === username) return fail(20001, "用户名已存在"); if (exists) return fail(20002, "邮箱已存在");
  const uid = id(), ts = now(), hp = await hashPassword(password, ctx.env.JWT_SECRET);
  try {
  await ctx.env.DB.prepare("INSERT INTO users(id,username,email,password_hash,password_salt,password_iterations,role,created_at,updated_at) VALUES(?,?,?,?,?,?,'USER',?,?)").bind(uid, username, email, hp.hash, hp.salt, PASSWORD_STORAGE_ITERATIONS, ts, ts).run();
  } catch (error) {
    // A concurrent registration can win after the initial duplicate check.
    const duplicate = await ctx.env.DB.prepare("SELECT username,email FROM users WHERE username=? OR email=?").bind(username,email).first<Row>();
    if (duplicate?.username === username) return fail(20001, "用户名已存在");
    if (duplicate) return fail(20002, "邮箱已存在");
    throw error;
  }

  const user = await profile(ctx, uid); const token = await createToken(ctx.env, { id: uid, username, role: "USER" },ctx.request); return json({ token, user }, 201);
}

export async function login(ctx: Context) {
  const data = await body<Row>(ctx.request); const account = String(data.account || "").trim(); const password = String(data.password || "");
  const u = await ctx.env.DB.prepare("SELECT * FROM users WHERE (username=? OR email=?) AND is_deleted=0").bind(account, account.toLowerCase()).first<Row>();
  const iterations = Number(u?.password_iterations || 100_000);
  if (!u || !(await verifyPassword(password, u.password_salt, u.password_hash, iterations, ctx.env.JWT_SECRET))) return fail(20004, "账号或密码错误", 401);
  if (iterations !== PASSWORD_STORAGE_ITERATIONS) { const upgraded = await hashPassword(password, ctx.env.JWT_SECRET); await ctx.env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,password_iterations=?,updated_at=? WHERE id=?").bind(upgraded.hash, upgraded.salt, PASSWORD_STORAGE_ITERATIONS, now(), u.id).run(); }
  const mfaCode=String(data.mfa_code||"").trim();
  if(Number(u.totp_enabled)===1){const { verifyUserMfa }=await import("./admin-security");if(!mfaCode)return fail(20006,"请输入两步验证码或恢复码",401,{mfa_required:1});if(!(await verifyUserMfa(ctx.env,u,mfaCode)))return fail(20007,"两步验证码无效",401,{mfa_required:1});}
  const token = await createToken(ctx.env, { id: u.id, username: u.username, role: u.role },ctx.request); return json({ token, user: await profile(ctx, u.id) });
}

export async function getProfile(ctx: Context) { if (!ctx.user) return fail(10002, "请先登录", 401); return json(await profile(ctx, ctx.user.id)); }
export async function changePassword(ctx: Context) {
  if (!ctx.user) return fail(10002, "请先登录", 401); const data = await body<Row>(ctx.request);
  const u = await ctx.env.DB.prepare("SELECT password_hash,password_salt,password_iterations FROM users WHERE id=?").bind(ctx.user.id).first<Row>();
  if (!u || !(await verifyPassword(String(data.old_password || ""), u.password_salt, u.password_hash, Number(u.password_iterations || 100_000), ctx.env.JWT_SECRET))) return fail(20005, "原密码错误");
  const next = String(data.new_password || ""); if (next.length < 8 || next.length > 128) return fail(10001, "新密码长度需为 8–128 位",400,{field:"password"}); const hp = await hashPassword(next, ctx.env.JWT_SECRET);
  const ts=now();
  const changed = await ctx.env.DB.batch([
    ctx.env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,password_iterations=?,updated_at=? WHERE id=? AND password_hash=?").bind(hp.hash, hp.salt, PASSWORD_STORAGE_ITERATIONS, ts, ctx.user.id,u.password_hash),
    ctx.env.DB.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND id<>? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)").bind(ts,ctx.user.id,ctx.user.session_id||"",ctx.user.id,hp.hash),
  ]);
  if (!changed[0]?.meta?.changes) return fail(20005,"密码已在其他请求中修改，请重新输入当前密码",409);
  return json(null);
}

export async function categories(ctx: Context, admin = false) {
  if (admin && ctx.user?.role !== "ADMIN") return fail(10003, "无权访问", 403);
  const rows = await ctx.env.DB.prepare("SELECT id,COALESCE(display_name,name) name,slug,parent_id,sort_order,icon_url FROM categories WHERE is_deleted=0 ORDER BY sort_order,name").all<Row>();
  const items=rows.results||[],byId=new Map(items.map(item=>[item.id,item]));
  return json(items.map(item=>{let level=1,path=[item.name],parent=byId.get(item.parent_id);while(parent&&level<3){level++;path.unshift(parent.name);parent=byId.get(parent.parent_id);}return{...item,level,path};}));
}

async function stock(ctx: Context, productId: string, specId?: string | null) {
  const query = specId ? "SELECT COUNT(*) n FROM inventory WHERE product_id=? AND spec_id=? AND status='AVAILABLE'" : "SELECT COUNT(*) n FROM inventory WHERE product_id=? AND status='AVAILABLE'";
  const r = await ctx.env.DB.prepare(query).bind(...(specId ? [productId, specId] : [productId])).first<Row>(); return Number(r?.n || 0);
}

async function productMap(ctx: Context, row: Row, detail = false, admin = false) {
  const specs = await ctx.env.DB.prepare("SELECT * FROM product_specs WHERE product_id=? AND is_deleted=0 " + (admin ? "" : "AND is_visible=1 ") + "ORDER BY sort_order,name").bind(row.id).all<Row>();
  const sales = await ctx.env.DB.prepare("SELECT COALESCE(SUM(oi.quantity),0) n FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? AND o.status='DELIVERED'").bind(row.id).first<Row>();
  const apiStock = row.delivery_type === "API" ? await cachedSupplierStock(ctx.env,row) : 0;
  const manual = row.delivery_type==="API" && (await supplierSources(ctx.env,row)).some(source=>String(source.delivery_type).toLowerCase()==="manual");
  const mappedSpecs = await Promise.all((specs.results || []).map(async s => ({ id: s.id, name: s.name, price: Number(s.price), stock_available: row.delivery_type === "API" ? apiStock : await stock(ctx, row.id, s.id), card_key_count: row.delivery_type === "API" ? apiStock : await stock(ctx, row.id, s.id), is_visible: bool(s.is_visible), sort_order: s.sort_order })));
  const attrs=await ctx.env.DB.prepare("SELECT attribute_key key,attribute_value value FROM product_attributes WHERE product_id=? ORDER BY sort_order,attribute_key").bind(row.id).all<Row>();
  const result: Row = { manual_delivery_confirmed:bool(row.manual_delivery_confirmed), supplier_delivery_type:manual?"manual":"auto", stock_quantity:manual?null:(row.delivery_type==="API"?apiStock:await stock(ctx,row.id)), orderable:row.delivery_type==="API"?apiStock>0:undefined, id: row.id, title: row.title, description: row.description, cover_url: row.cover_url, base_price: Number(row.base_price), currency: row.currency || "CNY", category_id: row.category_id, category_name: row.category_name, attributes: attrs.results||[], stock_available: row.delivery_type === "API" ? apiStock : await stock(ctx, row.id), has_specs: mappedSpecs.length > 0, delivery_type: row.delivery_type, split_purchase_enabled: bool(row.split_purchase_enabled), wholesale_enabled: bool(row.wholesale_enabled), sales_count: Number(sales?.n || 0), initial_sales: Number(row.initial_sales || 0), is_enabled: bool(row.is_enabled), sort_order: row.sort_order, created_at: iso(row.created_at) };
  if (admin) { result.supplier_code = row.supplier_code; result.external_product_id = row.external_product_id; result.supplier_sources = await supplierSources(ctx.env,row,true); result.low_stock_threshold = row.low_stock_threshold; result.updated_at = iso(row.updated_at); }
  if (detail) { const rules = await ctx.env.DB.prepare("SELECT min_quantity,unit_price FROM wholesale_rules WHERE product_id=? AND spec_id IS NULL ORDER BY min_quantity").bind(row.id).all<Row>(); result.detail_md = row.detail_md; result.specs = mappedSpecs; result.spec_enabled = mappedSpecs.length > 0; result.wholesale_rules = (rules.results || []).map(r => ({ min_quantity: r.min_quantity, unit_price: Number(r.unit_price) })); }
  return result;
}

export async function productList(ctx: Context, admin = false) {
  if (admin && ctx.user?.role !== "ADMIN") return fail(10003, "无权访问", 403); const p = page(ctx.url); const params: unknown[] = []; let where = "p.is_deleted=0";
  if (!admin) where += " AND p.is_enabled=1"; const categoryId = ctx.url.searchParams.get("category_id"); const keyword = ctx.url.searchParams.get("keyword");
  if (categoryId) { where += " AND p.category_id IN (WITH RECURSIVE descendants(id) AS (SELECT id FROM categories WHERE id=? UNION ALL SELECT c.id FROM categories c JOIN descendants d ON c.parent_id=d.id WHERE c.is_deleted=0) SELECT id FROM descendants)"; params.push(categoryId); }
  const attributeKey=ctx.url.searchParams.get("attribute_key"),attributeValue=ctx.url.searchParams.get("attribute_value");if(attributeKey&&attributeValue){where+=" AND EXISTS(SELECT 1 FROM product_attributes pa WHERE pa.product_id=p.id AND pa.attribute_key=? AND pa.attribute_value=?)";params.push(attributeKey,attributeValue);}
  if (keyword) { where += " AND (p.title LIKE ? OR p.description LIKE ?)"; params.push(`%${keyword}%`, `%${keyword}%`); }
  const enabled = ctx.url.searchParams.get("is_enabled"); if (admin && enabled !== null && enabled !== "") { where += " AND p.is_enabled=?"; params.push(Number(enabled)); }
  const count = await ctx.env.DB.prepare(`SELECT COUNT(*) n FROM products p WHERE ${where}`).bind(...params).first<Row>();
  const rows = await ctx.env.DB.prepare(`SELECT p.*,COALESCE(c.display_name,c.name) category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE ${where} ORDER BY p.sort_order,p.created_at DESC LIMIT ? OFFSET ?`).bind(...params, p.pageSize, p.offset).all<Row>();
  const items = await Promise.all((rows.results || []).map(r => productMap(ctx, r, admin, admin))); return json(paginated(items, Number(count?.n || 0), p.page, p.pageSize));
}

export async function productDetail(ctx: Context, admin = false) {
  if (admin && ctx.user?.role !== "ADMIN") return fail(10003, "无权访问", 403);
  const row = await ctx.env.DB.prepare("SELECT p.*,COALESCE(c.display_name,c.name) category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=? AND p.is_deleted=0" + (admin ? "" : " AND p.is_enabled=1")).bind(ctx.params.id).first<Row>();
  return row ? json(await productMap(ctx, row, true, admin)) : fail(30001, "商品不存在", 404);
}

export async function siteConfig(ctx: Context) {
  const rows = await ctx.env.DB.prepare("SELECT config_key,config_value FROM site_configs").all<Row>(); const map: Row = {};
  for (const row of rows.results || []) map[row.config_key] = row.config_value;
  const allowedColors = new Set(["orange", "coral", "emerald", "blue", "pink", "purple"]);
  const configuredHours = Number(map.after_sales_hours), afterSalesHours = Number.isInteger(configuredHours) && configuredHours >= 1 && configuredHours <= 168 ? configuredHours : 24;
  return json({ site_name: map.site_name || "Forest", default_color_scheme: allowedColors.has(map.default_color_scheme) ? map.default_color_scheme : "coral", site_slogan: map.site_slogan || "", site_description: map.site_description || "", logo_url: map.logo_url || "", favicon_url: map.favicon_url || "", hero_background_url: map.hero_background_url || "", announcement_enabled: map.announcement_enabled === "true", announcement: map.announcement || "", popup_enabled: map.popup_enabled === "true", popup_title: map.popup_title || "购买前请确认商品说明", popup_content: map.popup_content || "", contact_email: map.contact_email || "", contact_telegram: map.contact_telegram || "", contact_telegram_group: map.contact_telegram_group || "", after_sales_hours: afterSalesHours, points_enabled: map.points_enabled === "true", points_rate: Number(map.points_rate || 0), maintenance_enabled: map.maintenance_enabled === "true", maintenance_message: map.maintenance_message || "", footer_text: map.footer_text || "", github_url: map.github_url || "", custom_css: map.custom_css || "", turnstile_scenes: publicTurnstileScenes(map), turnstile_site_key: map.turnstile_enabled === "true" && ctx.env.TURNSTILE_SECRET ? (ctx.env.TURNSTILE_SITE_KEY || "") : "" });
}

export async function paymentChannels(ctx: Context, admin = false) {
  if (admin && ctx.user?.role !== "ADMIN") return fail(10003, "无权访问", 403);
  const rows = await ctx.env.DB.prepare("SELECT * FROM payment_channels WHERE is_deleted=0" + (admin ? "" : " AND is_enabled=1") + " ORDER BY sort_order").all<Row>();
  return json((rows.results || []).map(r => ({ id: r.id, channel_code: r.channel_code, channel_name: r.channel_name, provider_type: r.provider_type, config_data: admin ? maskConfig(JSON.parse(r.config_data || "{}")) : null, is_enabled: bool(r.is_enabled), sort_order: r.sort_order, created_at: iso(r.created_at) })));
}
export async function currencies() { return json([{ code: "CNY", name: "人民币", symbol: "¥" }, { code: "USDT", name: "USDT", symbol: "₮" }]); }
