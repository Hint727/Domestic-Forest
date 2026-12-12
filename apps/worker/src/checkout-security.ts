import type { Context } from "./types";
import { now, hmac } from "./utils";

export async function checkoutIp(ctx: Context) {
  return hmac(ctx.env.JWT_SECRET,`checkout-ip:${ctx.request.headers.get("CF-Connecting-IP") || "unknown"}`);
}

export function strongGuestCredential(value: string) {
  return /^[\p{L}\p{N}_ .-]{12,32}$/u.test(value) && /\p{L}/u.test(value) && /\p{N}/u.test(value);
}

export async function expirePendingOrders(ctx: Context) {
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("UPDATE orders SET status='EXPIRED',updated_at=? WHERE status='PENDING' AND expires_at<=?").bind(now(),now()),
    ctx.env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE status='RESERVED' AND EXISTS(SELECT 1 FROM orders o WHERE o.id=inventory.order_id AND o.status='EXPIRED')"),
  ]);
}

export function checkoutError(error: unknown): string | null {
  return String(error).includes("PENDING_ORDER_LIMIT") ? "待付款订单已达上限（账号或游客凭据 3 个、同一 IP 10 个），请先支付或等待订单过期" : null;
}
