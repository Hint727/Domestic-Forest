import type { Context } from "./types";
import { fail, now, sha256 } from "./utils";
import { adminActionGuard } from "./admin-actions";

type Row = Record<string, any>;

async function configs(ctx: Context) {
  const rows = await ctx.env.DB.prepare("SELECT config_key,config_value FROM site_configs WHERE config_key IN ('maintenance_enabled','device_rate_limit_enabled','turnstile_enabled','device_order_limit_per_hour','device_txid_limit_per_hour','device_query_limit_per_hour','device_login_limit_per_hour','device_register_limit_per_hour')").all<Row>();
  return Object.fromEntries((rows.results || []).map(row => [row.config_key, row.config_value])) as Record<string, string>;
}

async function increment(ctx: Context, scope: string, limit: number) {
  const device = ctx.request.headers.get("X-Device-Id")?.trim();
  const ip = ctx.request.headers.get("CF-Connecting-IP")?.trim();
  const identities = Array.from(new Set([
    scope.startsWith("admin-reauth:") ? "account" : "",
    device ? `device:${device}` : "",
    ip ? `ip:${ip}` : "",
  ].filter(Boolean)));
  if (!identities.length) identities.push("unknown");
  const windowId = Math.floor(now() / 3600);
  let allowed = true;
  for (const identity of identities) {
    const key = await sha256(`${scope}:${identity}`);
    const row = await ctx.env.DB.prepare("INSERT INTO request_limits(rate_key,window_id,request_count,updated_at) VALUES(?,?,1,?) ON CONFLICT(rate_key,window_id) DO UPDATE SET request_count=request_count+1,updated_at=excluded.updated_at RETURNING request_count").bind(key, windowId, now()).first<Row>();
    if (Number(row?.request_count || 1) > limit) allowed = false;
  }
  return allowed;
}

async function verifyTurnstile(ctx: Context) {
  if (!ctx.env.TURNSTILE_SECRET) return false;
  const token = ctx.request.headers.get("X-Turnstile-Token");
  if (!token) return false;
  const form = new FormData();
  form.set("secret", ctx.env.TURNSTILE_SECRET);
  form.set("response", token);
  const ip = ctx.request.headers.get("CF-Connecting-IP");
  if (ip) form.set("remoteip", ip);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  if (!response.ok) return false;
  const result = await response.json() as { success?: boolean; hostname?: string };
  let hostname:string;
  try { hostname=new URL(ctx.env.CORS_ALLOWED_ORIGIN).hostname; } catch { return false; }
  return result.success === true && result.hostname === hostname;
}

export async function requestGuard(ctx: Context): Promise<Response | null> {
  if (ctx.user?.role === "ADMIN" && ctx.url.pathname.startsWith("/api/admin/")) {
    if(ctx.url.pathname === "/api/admin/security/reauth") {
      if(!(await increment(ctx,`admin-reauth:${ctx.user.id}`,120)))return fail(10008,"验证尝试过多，请稍后重试",429);
      return null;
    }
    return adminActionGuard(ctx);
  }
  const values = await configs(ctx);
  const path = ctx.url.pathname;

  if (values.maintenance_enabled === "true" && !["/api/site/config", "/api/auth/login", "/api/health"].includes(path)) {
    return fail(10007, "系统维护中，请稍后访问", 503);
  }

  const rules: Array<[RegExp, string, string, number]> = [
    [/^\/api\/auth\/captcha$/, "captcha", "device_captcha_limit_per_hour", 60],
    [/^\/api\/auth\/login$/, "login", "device_login_limit_per_hour", 20],
    [/^\/api\/auth\/register$/, "register", "device_register_limit_per_hour", 10],
    [/^\/api\/orders(?:\/from-cart)?$/, "order", "device_order_limit_per_hour", 20],
    [/^\/api\/orders\/query$/, "order-query", "device_query_limit_per_hour", 60],
    [/^\/api\/orders\/deliver$/, "order-deliver", "device_query_limit_per_hour", 60],
    [/^\/api\/orders\/[^/]+\/refresh$/, "order-refresh", "device_query_limit_per_hour", 60],
    [/^\/api\/orders\/[^/]+\/txid-verify$/, "txid", "device_txid_limit_per_hour", 10],
  ];
  const rule = rules.find(([pattern]) => pattern.test(path));
  if (!rule) return null;

  // A changing guessed query credential must not create a fresh guessing budget.
  if (["order-query","order-deliver"].includes(rule[1])) {
    const payload=await ctx.request.clone().json().catch(()=>({})) as Row;
    const email=String(payload.email || payload.emails?.[0] || "").trim().toLowerCase();
    if(email) {
      const key=await sha256(`guest-query-email:${email}`), windowId=Math.floor(now()/900);
      const row=await ctx.env.DB.prepare("INSERT INTO request_limits(rate_key,window_id,request_count,updated_at) VALUES(?,?,1,?) ON CONFLICT(rate_key,window_id) DO UPDATE SET request_count=request_count+1,updated_at=excluded.updated_at RETURNING request_count").bind(key,windowId,now()).first<Row>();
      if(Number(row?.request_count)>30)return fail(10008,"此查询凭据尝试过多，请 15 分钟后重试",429);
    }
  }

  if (values.device_rate_limit_enabled !== "false") {
    const limit = Math.max(1, Number(values[rule[2]] || rule[3]));
    if (!(await increment(ctx, rule[1], limit))) return fail(10008, "请求过于频繁，请稍后再试", 429);
  }

  // 获取图片验证码本身只做频率限制，否则会形成“先通过验证才能获取验证码”的死循环。
  if (rule[1] !== "captcha" && values.turnstile_enabled === "true" && !(await verifyTurnstile(ctx))) {
    return fail(10009, "人机验证失败或尚未配置", 403);
  }
  return null;
}
