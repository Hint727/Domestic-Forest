import type { Context } from "./types";
import { body, fail, id, json, now, sha256 } from "./utils";
import { verifyPassword } from "./auth";
import { verifyUserMfa } from "./admin-security";

// Ordinary administrators manage the catalogue and customer support. Financial,
// configuration, account and raw delivery-secret access belongs to the owner.
export function ownerOnly(path: string, method: string) {
  return /^\/api\/admin\/(payment-channels|site-config|risk-config|administrators|users|txid-reviews)(\/|$)/.test(path)
    || /^\/api\/admin\/security\/purchase(?:\/|$)/.test(path)
    || /^\/api\/admin\/orders\/[^/]+\/mark-paid$/.test(path)
    || /^\/api\/admin\/card-keys\/(list|by-order)(\/|$)/.test(path)
    || (method === "DELETE" && path.startsWith("/api/admin/"));
}

export function sensitiveAction(path: string, method: string) {
  if (path === "/api/admin/security/reauth") return false;
  // Restore the established payment-channel workflow. Owner authentication and
  // same-origin checks still apply; do not require a second per-save credential.
  if (/^\/api\/admin\/payment-channels(?:\/|$)/.test(path)) return false;
  return ownerOnly(path,method) && !["GET","HEAD"].includes(method)
    || /^\/api\/admin\/card-keys\/(list|by-order)(\/|$)/.test(path)
    || /^\/api\/admin\/card-keys\/.*invalidate$/.test(path)
    || /^\/api\/admin\/security\/mfa\/setup$/.test(path);
}

export async function adminActionGuard(ctx: Context) {
  const path=ctx.url.pathname, method=ctx.request.method;
  if(ownerOnly(path,method) && !ctx.user?.is_super_admin)return fail(10003,"此操作仅限超级管理员",403);
  if(!sensitiveAction(path,method))return null;
  const token=ctx.request.headers.get("X-Admin-Action-Token") || "";
  if(!token)return fail(10011,"操作验证未传到服务器，请刷新页面后重新保存",403,{reason:"missing_action_token"});
  const hash=await sha256(token);
  const fingerprint=await sha256(`${method}\n${path}${ctx.url.search}\n${method==='GET'?'':await ctx.request.clone().text()}`);
  const consumed=await ctx.env.DB.prepare("DELETE FROM admin_action_tokens WHERE token_hash=? AND session_id=? AND action=? AND expires_at>? RETURNING token_hash").bind(hash,ctx.user!.session_id,`${method}:${path}:${fingerprint}`,now()).first();
  return consumed ? null : fail(10011,"本次操作验证已失效，请重新保存并确认",403,{reason:"invalid_action_token"});
}

export async function reauthenticateAdmin(ctx: Context) {
  if(ctx.user?.role!=="ADMIN")return fail(10003,"Forbidden",403);
  const data=await body<Record<string,unknown>>(ctx.request);
  const action=String(data.action||"");
  const fingerprint=String(data.fingerprint||"");
  const match=/^(GET|POST|PUT|DELETE):(\/api\/admin\/[A-Za-z0-9/_-]+)$/.exec(action);
  if(!match || !/^[A-Za-z0-9+/]{43}=$/.test(fingerprint) || !sensitiveAction(match[2],match[1]) || (ownerOnly(match[2],match[1]) && !ctx.user.is_super_admin))return fail(10003,"操作不允许",403);
  const limitKey=await sha256(`admin-reauth-failure:${ctx.user.id}`),windowId=Math.floor(now()/900);
  const failures=await ctx.env.DB.prepare("INSERT INTO request_limits(rate_key,window_id,request_count,updated_at) VALUES(?,?,1,?) ON CONFLICT(rate_key,window_id) DO UPDATE SET request_count=request_count+1,updated_at=excluded.updated_at RETURNING request_count").bind(limitKey,windowId,now()).first<Record<string,any>>();
  if(Number(failures?.request_count)>5)return fail(10008,"验证失败次数过多，请 15 分钟后重试",429);
  const user=await ctx.env.DB.prepare("SELECT * FROM users WHERE id=? AND is_deleted=0").bind(ctx.user.id).first<Record<string,any>>();
  if(!user || !(await verifyPassword(String(data.password||""),user.password_salt,user.password_hash,Number(user.password_iterations),ctx.env.JWT_SECRET)))return fail(20007,"身份验证失败",403);
  if(Number(user.totp_enabled)===1 && !(await verifyUserMfa(ctx.env,user,String(data.code||""))))return fail(20007,"两步验证码无效或已使用",403);
  const token=`${id()}${id()}`;
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("INSERT INTO admin_action_tokens(token_hash,session_id,action,expires_at,created_at) VALUES(?,?,?,?,?)").bind(await sha256(token),ctx.user.session_id,`${action}:${fingerprint}`,now()+120,now()),
    ctx.env.DB.prepare("DELETE FROM request_limits WHERE rate_key=? AND window_id=?").bind(limitKey,windowId),
  ]);
  await ctx.env.DB.prepare("INSERT INTO operation_logs(id,user_id,username,action,target_type,target_id,detail,created_at) VALUES(?,?,?,'ADMIN_REAUTH','SECURITY',?,?,?)").bind(id(),ctx.user.id,ctx.user.username,ctx.user.id,JSON.stringify({action}),now()).run();
  return json({token});
}
