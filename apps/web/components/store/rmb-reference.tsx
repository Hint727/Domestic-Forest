"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { referenceRmb, type ReferenceRate } from "@/lib/reference-rate"

const RateContext = createContext<ReferenceRate | null>(null)

export function RmbRateProvider({ children }: { children: ReactNode }) {
  const [quote, setQuote] = useState<ReferenceRate | null>(null)
  useEffect(() => {
    let active = true, pending = false, expiresAt = 0
    const controller = new AbortController()
    async function load() {
      if (pending || expiresAt > Date.now()) return
      pending = true
      setQuote(null)
      try {
        const response = await fetch("/api/reference-rate", { signal: controller.signal })
        const data = await response.json()
        if (!response.ok || !data.available || typeof data.rate !== "number" || !Number.isFinite(data.rate) || data.rate <= 0 || !Number.isFinite(data.expiresAt) || data.expiresAt <= Date.now()) throw new Error("Unavailable")
        if (active) { expiresAt = data.expiresAt; setQuote({ rate: data.rate, updatedAt: data.updatedAt, expiresAt }) }
      } catch { if (active) { expiresAt = 0; setQuote(null) } }
      finally { pending = false }
    }
    void load()
    const timer = setInterval(() => void load(), 60_000)
    const visible = () => { if (document.visibilityState === "visible") void load() }
    document.addEventListener("visibilitychange", visible)
    return () => { active = false; controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", visible) }
  }, [])
  return <RateContext.Provider value={quote}>{children}</RateContext.Provider>
}

export function RmbReference({ amount, currency, className = "" }: { amount: number; currency?: string; className?: string }) {
  const quote = useContext(RateContext)
  const value = referenceRmb(amount, currency, quote)
  if (value === null) return null
  return <span className={cn("block text-xs font-medium leading-4 tabular-nums text-muted-foreground", className)} title="按 1 USDT ≈ 1 USD 和美元兑人民币汇率估算，仅供参考，实际支付金额不变">≈ ￥{value}</span>
}

export function RmbRateAttribution() {
  const quote = useContext(RateContext)
  if (!quote || quote.expiresAt <= Date.now()) return null
  return <p className="text-[11px] leading-5 text-muted-foreground">人民币参考价按 1 USDT ≈ 1 USD 估算，每日更新，仅供参考。<a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Rates By Exchange Rate API</a></p>
}
