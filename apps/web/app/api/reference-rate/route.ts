import { NextResponse } from "next/server"
import { readReferenceRate } from "@/lib/reference-rate"

export async function GET() {
  try {
    const response = await fetch("https://open.er-api.com/v6/latest/USD", {
      next: { revalidate: 3600 }, signal: AbortSignal.timeout(3500), redirect: "manual",
    })
    if (!response.ok || response.status >= 300) throw new Error("Reference rate unavailable")
    const quote = readReferenceRate(await response.json())
    if (!quote) throw new Error("Invalid reference rate")
    const ttl = Math.max(0, Math.min(3600, Math.floor((quote.expiresAt - Date.now()) / 1000)))
    return NextResponse.json({ available: true, ...quote }, { headers: { "cache-control": `public, max-age=${ttl}, s-maxage=${ttl}` } })
  } catch {
    // Optional display only. Do not throw, change prices, or block checkout.
    return NextResponse.json({ available: false }, { headers: { "cache-control": "no-store" } })
  }
}
