import type { Context, Env } from "./types";
import { id, now } from "./utils";

type Config = Record<string, unknown>;
export interface PaymentRate { rate: number; mode: "auto" | "manual"; source: string; updated_at: number | null; fallback: boolean }

export function validPaymentRateConfig(config: Config) {
  return (config.rate_mode === undefined || ["auto", "manual"].includes(String(config.rate_mode)))
    && Number.isFinite(Number(config.cny_per_usdt)) && Number(config.cny_per_usdt) > 0;
}

export function readDailyPaymentRate(value: unknown, time = Date.now()): PaymentRate | null {
  const data = value as Record<string, any> | null;
  const rate = data?.rates?.CNY, updated = Number(data?.time_last_update_unix), next = Number(data?.time_next_update_unix);
  if (data?.result !== "success" || data.base_code !== "USD" || typeof rate !== "number" || !Number.isFinite(rate) || rate < 0.1 || rate > 1000) return null;
  if (!Number.isFinite(updated) || !Number.isFinite(next) || updated * 1000 > time + 300000 || time - updated * 1000 > 172800000 || next * 1000 <= time || next <= updated) return null;
  return { rate, mode: "auto", source: "ExchangeRate-API (USD/CNY; 1 USDT ≈ 1 USD)", updated_at: updated, fallback: false };
}

export async function resolvePaymentRate(env: Env, config: Config): Promise<PaymentRate> {
  const manual = Number(config.cny_per_usdt || env.CNY_PER_USDT || 7.2);
  if (!Number.isFinite(manual) || manual <= 0) throw new Error("支付渠道备用汇率无效，请联系管理员");
  const automatic = config.rate_mode === "auto";
  if (automatic) {
    try {
      // Cache only successful daily FX responses. Never follow redirects.
      const options = { redirect: "manual" as const, signal: AbortSignal.timeout(3500), cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 3600, "300-599": 0 } } };
      const response = await fetch("https://open.er-api.com/v6/latest/USD", options);
      if (response.ok) { const quote = readDailyPaymentRate(await response.json()); if (quote) return quote; }
    } catch { /* Use the explicitly configured backup rate without blocking purchase. */ }
  }
  return { rate: manual, mode: automatic ? "auto" : "manual", source: "channel-config", updated_at: null, fallback: automatic };
}

export function paymentRateRecord(ctx: Context, orderId: string, quote: PaymentRate) {
  return ctx.env.DB.prepare("INSERT INTO operation_logs(id,user_id,username,action,target_type,target_id,detail,created_at) VALUES(?,?,?,'ORDER_EXCHANGE_RATE','ORDER',?,?,?)")
    .bind(id(),ctx.user?.id || null,ctx.user?.username || null,orderId,JSON.stringify(quote),now());
}
