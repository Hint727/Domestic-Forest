"use client"

import { useState } from "react"
import { Clock3, Mail, MessageCircle, ShieldCheck, X } from "lucide-react"
import { useLocale, useSiteConfig } from "@/lib/context"

function telegramUrl(value?: string) {
  const raw = value?.trim()
  if (!raw) return ""
  const username = raw.replace(/^@/, "")
  if (/^[A-Za-z0-9_]{5,32}$/.test(username)) return `https://t.me/${username}`
  try {
    const url = new URL(raw)
    if (url.protocol === "https:" && ["t.me", "www.t.me", "telegram.me", "www.telegram.me"].includes(url.hostname.toLowerCase())) return url.toString()
  } catch { /* invalid URL */ }
  return ""
}

function supportEmail(value?: string) {
  const email = value?.trim() || ""
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ""
}

export function SupportWidget() {
  const { locale } = useLocale()
  const { config } = useSiteConfig()
  const [open, setOpen] = useState(false)
  const telegram = telegramUrl(config?.contact_telegram)
  const email = supportEmail(config?.contact_email)
  const hours = Math.min(168, Math.max(1, Number(config?.after_sales_hours || 24)))

  if (!telegram && !email) return null

  const mailSubject = encodeURIComponent(`${config?.site_name || "Forest"} 售后咨询`)
  const mailBody = encodeURIComponent("订单号：\n问题描述：\n请附上必要的错误截图（请勿发送密码或完整卡密）：")

  return (
    <div className="fixed bottom-5 right-4 z-40 flex flex-col items-end sm:right-6">
      {open && (
        <div className="mb-3 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl shadow-black/15">
          <div className="flex items-start justify-between bg-primary/10 px-4 py-3">
            <div>
              <p className="font-semibold text-foreground">{locale === "zh" ? "联系售后" : "Contact support"}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{locale === "zh" ? `商品交付后 ${hours} 小时内受理` : `Support within ${hours} hours after delivery`}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground" aria-label="Close support panel">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-3 p-4">
            <div className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{locale === "zh" ? `如商品无法使用或与描述不符，请在交付后 ${hours} 小时内联系，并提供订单号和问题截图。请勿发送账户密码或完整卡密。` : `If the item is unusable or differs from its description, contact us within ${hours} hours with the order number and a screenshot. Never send passwords or full keys.`}</p>
            </div>
            <div className="grid gap-2">
              {telegram && (
                <a href={telegram} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                  <MessageCircle className="h-4 w-4" />
                  {locale === "zh" ? "Telegram 即时联系" : "Chat on Telegram"}
                </a>
              )}
              {email && (
                <a href={`mailto:${email}?subject=${mailSubject}&body=${mailBody}`} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-background text-sm font-medium text-foreground hover:bg-accent">
                  <Mail className="h-4 w-4" />
                  {locale === "zh" ? "邮件留言" : "Send an email"}
                </a>
              )}
            </div>
            <p className="text-center text-[11px] text-muted-foreground">{locale === "zh" ? "以上方式均不产生额外平台费用" : "These options add no platform cost"}</p>
          </div>
        </div>
      )}
      <button type="button" onClick={() => setOpen(value => !value)} className="scheme-glow inline-flex h-12 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-lg hover:brightness-110" aria-expanded={open}>
        <ShieldCheck className="h-5 w-5" />
        {locale === "zh" ? `${hours}小时售后` : `${hours}h support`}
      </button>
    </div>
  )
}
