export interface ReferenceRate { rate: number; updatedAt: number; expiresAt: number }

// A USD reference for USDT, not a USDT/CNY trading or settlement quote.
export function readReferenceRate(value: unknown, time = Date.now()): ReferenceRate | null {
  const data = value as { result?: string; base_code?: string; rates?: { CNY?: number }; time_last_update_unix?: number; time_next_update_unix?: number } | null
  if (!data || data.result !== "success" || data.base_code !== "USD") return null
  const rate = data.rates?.CNY, updatedAt = Number(data.time_last_update_unix) * 1000, next = Number(data.time_next_update_unix) * 1000
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0.1 || rate > 1000 || !Number.isFinite(updatedAt) || !Number.isFinite(next)) return null
  if (updatedAt > time + 300_000 || time - updatedAt > 172_800_000 || next <= time || next <= updatedAt) return null
  return { rate, updatedAt, expiresAt: Math.min(next, updatedAt + 172_800_000, time + 86_400_000) }
}

export function referenceRmb(amount: number, currency: string | undefined, quote: ReferenceRate | null, time = Date.now()): string | null {
  if (!quote || !["USDT", "USD"].includes(String(currency).toUpperCase()) || quote.expiresAt <= time) return null
  const value = Number(amount) * quote.rate
  if (!Number.isFinite(value) || value < 0 || !Number.isFinite(quote.rate) || quote.rate <= 0) return null
  return value.toFixed(2)
}
