import type { Context } from "./types";
import { fail } from "./utils";

// Ordinary administrators manage the catalogue and customer support. Financial,
// configuration, account and raw delivery-secret access belongs to the owner.
export function ownerOnly(path: string, method: string) {
  return /^\/api\/admin\/(payment-channels|site-config|risk-config|administrators|users|txid-reviews)(\/|$)/.test(path)
    || /^\/api\/admin\/security\/purchase(?:\/|$)/.test(path)
    || /^\/api\/admin\/orders\/[^/]+\/mark-paid$/.test(path)
    || /^\/api\/admin\/card-keys\/(list|by-order)(\/|$)/.test(path)
    || (method === "DELETE" && path.startsWith("/api/admin/"));
}

// Routine operations use the authenticated administrator session and role.
// Per-operation password prompts have been removed.
export async function adminActionGuard(ctx: Context) {
  if (ctx.user?.role !== "ADMIN") return fail(10003,"请先登录管理员账号",403);
  if (ownerOnly(ctx.url.pathname,ctx.request.method) && !ctx.user.is_super_admin)
    return fail(10003,"此操作仅限超级管理员",403);
  return null;
}
