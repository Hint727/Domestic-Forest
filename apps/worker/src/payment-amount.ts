import type { Context } from "./types";

type Row = Record<string, any>;

/**
 * 为共享收款地址生成六位小数的订单专属金额。
 * 前三位是向上取整后的商品金额，后三位是订单标识；同时查询 D1 避免有效时间窗内碰撞。
 */
export async function uniqueCryptoAmount(
  ctx: Context,
  rawAmount: number,
  wallet: string,
  orderId: string,
  createdAt: number,
  expiresAt: number,
): Promise<string> {
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) throw new Error("Invalid payment amount");
  await ctx.env.DB.prepare("DELETE FROM payment_amount_leases WHERE expires_at<?").bind(createdAt).run();
  const baseMillis = Math.ceil((rawAmount - Number.EPSILON) * 1000);
  const compactId = orderId.replace(/-/g, "");
  const start = (Number.parseInt(compactId.slice(-8), 16) % 900) + 100;

  for (let offset = 0; offset < 900; offset++) {
    const suffix = 100 + ((start - 100 + offset) % 900);
    const candidate = ((baseMillis * 1000 + suffix) / 1_000_000).toFixed(6);
    const conflict = await ctx.env.DB.prepare(
      "SELECT id FROM orders WHERE id<>? AND lower(wallet_address)=lower(?) AND crypto_amount=? AND status IN('PENDING','EXPIRED') AND created_at<=? AND expires_at>=? LIMIT 1",
    ).bind(orderId, wallet, candidate, expiresAt + 300, createdAt - 120).first<Row>();
    if (!conflict) {
      const lease = await ctx.env.DB.prepare("INSERT OR IGNORE INTO payment_amount_leases(wallet,amount,order_id,expires_at) VALUES(lower(?),?,?,?)").bind(wallet,candidate,orderId,expiresAt+420).run();
      if (Number(lease.meta?.changes)) return candidate;
    }
  }
  throw new Error("当前待支付订单较多，请稍后重新下单");
}
