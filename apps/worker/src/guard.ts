import { turnstileSceneForRule, turnstileSceneEnabled } from "./turnstile-policy";
import type { Context } from "./types";
import { fail, now, sha256 } from "./utils";
import { adminActionGuard } from "./admin-actions";

type Row = Record<string, any>;

async function configs(ctx: Context) {
  const rows = await ctx.env.DB.prepare("SELECT config_key,config_value FROM site_configs WHERE config_key LIKE 'turnstile_%' OR config_key IN ('maintenance_enabled','device_rate_limit_enabled','turnstile_enabled','device_order_limit_per_hour','device_txid_limit_per_hour','device_query_limit_per_hour','device_login_limit_per_hour','device_register_limit_per_hour')").all<Row>();
  return Object.fromEntries((rows.results || []).map(row => [row.config_key, row.config_value])) as Record<string, string>;
}

async function increment(ctx: Context, scope: string, limit: number) {
  const device = ctx.request.headers.get("X-Device-Id")?.trim();
  const ip = ctx.request.headers.get("CF-Connecting-IP")?.trim();
  const identities = Array.from(new Set([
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

type TurnstileCheck = {ok:boolean;reason?:string;message?:string;retryable?:boolean;expected_hostname?:string;actual_hostname?:string};
async function verifyTurnstile(ctx: Context):Promise<TurnstileCheck> {
  const reject=(reason:string,message:string,retryable=false):TurnstileCheck=>({ok:false,reason,message,retryable});
  const secret=ctx.env.TURNSTILE_SECRET?.trim();
  if(!secret)return reject("missing_secret","人机验证服务端密钥尚未配置，请联系管理员");
  const token=ctx.request.headers.get("X-Turnstile-Token")?.trim();
  if(!token)return reject("missing_token","请先完成人机验证",true);
  if(token.length>2048)return reject("invalid_token","人机验证结果无效，请重新验证",true);
  let expected:string;
  try{expected=new URL(ctx.env.CORS_ALLOWED_ORIGIN.trim()).hostname.toLowerCase().replace(/\.$/,"")}catch{return reject("invalid_origin","网站域名配置无效，请管理员核对 FOREST_WEB_URL 后重新部署 API")}
  const form=new FormData();form.set("secret",secret);form.set("response",token);
  const ip=ctx.request.headers.get("CF-Connecting-IP");if(ip)form.set("remoteip",ip);
  try {
    const response=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:form,signal:AbortSignal.timeout(8000),redirect:"manual"});
    if(!response.ok)return reject("verify_http_error","人机验证服务暂时不可用，请稍后重试");
    const result=await response.json() as {success?:boolean;hostname?:string;"error-codes"?:string[]};
    if(result.success!==true){
      const codes=Array.isArray(result["error-codes"])?result["error-codes"]:[];
      if(codes.some(code=>["invalid-input-secret","missing-input-secret"].includes(code)))return reject("invalid_secret","人机验证服务端密钥无效，请管理员核对 Secret Key，并确认与 Site Key 来自同一组件");
      if(codes.includes("timeout-or-duplicate"))return reject("expired_or_used_token","人机验证结果已过期或已使用，请重新验证",true);
      if(codes.includes("invalid-input-response"))return reject("invalid_response","人机验证结果无效；若重新验证仍失败，请核对 Site Key 和 Secret Key 是否来自同一组件",true);
      if(codes.includes("internal-error"))return reject("verify_service_error","人机验证服务暂时异常，请稍后重试");
      return reject("verification_rejected","人机验证未通过，请重新验证",true);
    }
    const actual=String(result.hostname||"").toLowerCase().replace(/\.$/,"");
    if(actual!==expected)return {...reject("hostname_mismatch","验证成功，但网站域名与服务器配置不一致，请管理员核对 FOREST_WEB_URL"),expected_hostname:expected,actual_hostname:actual};
    return {ok:true};
  } catch {return reject("verify_network_error","人机验证服务连接失败或超时，请稍后重试")}
}

export async function requestGuard(ctx: Context): Promise<Response | null> {
  if (ctx.user?.role === "ADMIN" && ctx.url.pathname.startsWith("/api/admin/")) {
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
  const scene = turnstileSceneForRule(rule[1]);
  if(scene && values.turnstile_enabled === "true" && turnstileSceneEnabled(values,scene)) {
    const check=await verifyTurnstile(ctx);
    if(!check.ok){
      if(check.reason!=="missing_token")console.warn(JSON.stringify({event:"TURNSTILE_REJECTED",reason:check.reason,scene,path,expected_hostname:check.expected_hostname,actual_hostname:check.actual_hostname}));
      return fail(10009,check.message || "人机验证未通过",403,{reason:check.reason,retryable:check.retryable===true,site_key:ctx.env.TURNSTILE_SITE_KEY || "",scene,...(check.reason==="hostname_mismatch"?{expected_hostname:check.expected_hostname,actual_hostname:check.actual_hostname}:{})});
    }
  }
  return null;
}
