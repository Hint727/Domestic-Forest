"use client"

import Link from "next/link"
import { RmbRateAttribution } from "@/components/store/rmb-reference"
import { Copy, Mail, Package, Send } from "lucide-react"
import { toast } from "sonner"
import { useSiteConfig } from "@/lib/context"
import { normalizeTelegramUrl } from "@/lib/utils"

function GithubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
    </svg>
  )
}

export function StoreFooter() {
  const { config } = useSiteConfig()
  const telegramUrl = normalizeTelegramUrl(config?.contact_telegram) || normalizeTelegramUrl(config?.contact_telegram_group)
  const supportEmail = config?.contact_email?.trim() || ""

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(supportEmail)
      toast.success("邮箱已复制")
    } catch {
      toast.error("复制失败，请手动复制")
    }
  }

  return (
    <footer className="storefront-footer mt-10 border-t border-border/70 bg-card/70">
      <div className="mx-auto grid max-w-[1364px] gap-8 px-5 py-10 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr] lg:px-8">
        <div className="max-w-md">
          <Link href="/" className="group mb-4 inline-flex items-center gap-3 text-2xl font-black tracking-tight text-primary">
            {config?.logo_url ? (
              <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-background shadow-sm ring-1 ring-border"><img src={config.logo_url} alt={config?.site_name || "Forest"} className="h-full w-full object-contain" /></span>
            ) : (
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-primary/10 ring-1 ring-primary/15"><Package className="h-6 w-6" /></span>
            )}
            <span>{config?.site_name || "Forest"}</span>
          </Link>
          <p className="text-sm leading-6 text-muted-foreground">{config?.site_description || "安全、便捷的数字商品自助购买平台。"}</p>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-bold">快速入口</h3>
          <nav className="grid gap-2 text-sm text-muted-foreground">
            <Link href="/" className="w-fit hover:text-primary">首页</Link>
            <Link href="/#product-catalog" className="w-fit hover:text-primary">商品中心</Link>
            <Link href="/order/query" className="w-fit hover:text-primary">订单查询</Link>
            <Link href="/cart" className="w-fit hover:text-primary">购物车</Link>
          </nav>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-bold">联系我们</h3>
          <div className="grid gap-2 text-sm text-muted-foreground">
            {telegramUrl && <a href={telegramUrl} target="_blank" rel="noopener noreferrer" className="flex w-fit items-center gap-2 hover:text-primary"><Send className="h-4 w-4" />Telegram</a>}
            {supportEmail && <div className="flex items-center gap-2"><a href={`mailto:${supportEmail}`} className="flex min-h-10 items-center gap-2 hover:text-primary"><Mail className="h-4 w-4"/>邮件联系</a><button type="button" onClick={copyEmail} aria-label="复制客服邮箱" title="复制客服邮箱" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-primary"><Copy className="h-3.5 w-3.5"/></button></div>}
            {config?.github_url && <a href={config.github_url} target="_blank" rel="noopener noreferrer" className="flex w-fit items-center gap-2 hover:text-primary"><GithubIcon className="h-4 w-4" />GitHub</a>}
          </div>
        </div>
      </div>
      <div className="border-t border-border/60">
        <div className="mx-auto flex max-w-[1364px] flex-col gap-2 px-5 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <div><p>{config?.footer_text}</p><RmbRateAttribution /></div>
          <p>数字商品请在购买前确认适用条件与售后规则</p>
        </div>
      </div>
    </footer>
  )
}
