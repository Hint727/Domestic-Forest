"use client"

import React, { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ExternalLink, ShieldCheck } from "lucide-react"
import { AdminSidebar } from "@/components/layout/admin-sidebar"
import { useRequireAdmin } from "@/lib/hooks"
import { useLocale, useSiteConfig } from "@/lib/context"
import { cn } from "@/lib/utils"
import { AdminActionConfirm } from "@/components/admin-action-confirm"
import { PurchaseSafetyBanner } from "@/components/admin/purchase-safety"

const pageNames: Record<string, [string, string]> = {
  "/admin/dashboard": ["仪表盘", "Dashboard"],
  "/admin/orders": ["订单管理", "Orders"],
  "/admin/risk": ["风控管理", "Risk control"],
  "/admin/txid-reviews": ["TXID 审核", "TXID reviews"],
  "/admin/categories": ["分类管理", "Categories"],
  "/admin/products": ["商品管理", "Products"],
  "/admin/card-keys": ["卡密管理", "Card keys"],
  "/admin/users": ["用户管理", "Users"],
  "/admin/payment-channels": ["支付渠道", "Payment channels"],
  "/admin/site-config": ["网站设置", "Site settings"],
  "/admin/security": ["安全中心", "Security"],
  "/admin/operation-logs": ["操作日志", "Operation logs"],
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = useRequireAdmin()
  const pathname = usePathname()
  const { locale } = useLocale()
  const { config } = useSiteConfig()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  if (!user) return null
  const matchedPath = Object.keys(pageNames).find(path => pathname === path || pathname.startsWith(`${path}/`))
  const pageName = matchedPath ? pageNames[matchedPath][locale === "zh" ? 0 : 1] : (locale === "zh" ? "管理后台" : "Admin")

  return (
    <div className="admin-shell min-h-screen">
      <AdminActionConfirm />
      <AdminSidebar collapsed={sidebarCollapsed} onCollapsedChange={setSidebarCollapsed} />
      <main className={cn("min-h-screen min-w-0 transition-[margin] duration-200", sidebarCollapsed ? "md:ml-[76px]" : "md:ml-[248px]")}>
        <header className="admin-topbar sticky top-0 z-30 border-b border-border/70 bg-background/80 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1372px] items-center justify-between gap-4 pl-16 pr-4 sm:px-6 md:px-7 lg:px-9">
            <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">{locale === "zh" ? "管理控制台" : "Admin console"}</p><p className="truncate text-sm font-semibold text-foreground">{pageName}</p></div>
            <div className="flex items-center gap-2">
              <Link href="/" className="hidden h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-muted-foreground shadow-sm transition-colors hover:border-primary/30 hover:text-primary sm:inline-flex"><ExternalLink className="h-3.5 w-3.5" />{locale === "zh" ? "查看前台" : "View store"}</Link>
              <div className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-2.5 shadow-sm"><span className="grid h-6 w-6 place-items-center rounded-lg bg-primary/10 text-primary"><ShieldCheck className="h-3.5 w-3.5" /></span><div className="hidden min-w-0 sm:block"><p className="max-w-28 truncate text-xs font-semibold leading-none">{user.username}</p><p className="mt-1 text-[10px] leading-none text-muted-foreground">{config?.site_name || "Forest"}</p></div></div>
            </div>
          </div>
        </header>
        <div className="admin-content mx-auto min-w-0 w-full max-w-[1372px] p-4 sm:p-6 md:p-7 lg:p-9"><PurchaseSafetyBanner />{children}</div>
      </main>
    </div>
  )
}
