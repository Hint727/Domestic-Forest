"use client"

import React from "react"
import { Activity, AlertTriangle, CheckCircle2, DollarSign, Eye, ShoppingCart, TrendingUp } from "lucide-react"
import { cn } from "@/lib/utils"
import { useLocale } from "@/lib/context"
import type { DashboardStats as DashboardStatsType, LowStockProduct } from "@/types"

interface StatCardProps {
  title: string
  value: string
  icon: React.ElementType
  iconBg: string
  accent: string
  caption: string
}

function StatCard({ title, value, icon: Icon, iconBg, accent, caption }: StatCardProps) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-card p-5 shadow-sm transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md">
      <span className={cn("absolute inset-x-0 top-0 h-0.5", accent)} />
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <span className="text-sm font-medium text-muted-foreground">{title}</span>
          <span className="mt-2 block truncate text-3xl font-bold tracking-tight text-foreground">{value}</span>
        </div>
        <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ring-current/5 transition-transform group-hover:scale-105", iconBg)}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
      <div className="mt-5 flex items-center gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
        <Activity className="h-3.5 w-3.5 text-primary" />
        {caption}
      </div>
    </div>
  )
}

export function DashboardStats({ stats }: { stats: DashboardStatsType }) {
  const { t } = useLocale()
  const statCards: StatCardProps[] = [
    {
      title: t("admin.todaySales"),
      value: `¥${stats.today_sales.toLocaleString()}`,
      icon: DollarSign,
      iconBg: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
      accent: "bg-blue-500",
      caption: "今日实时成交金额",
    },
    {
      title: t("admin.todayOrders"),
      value: String(stats.today_orders),
      icon: ShoppingCart,
      iconBg: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      accent: "bg-emerald-500",
      caption: "今日累计订单数量",
    },
    {
      title: stats.order_payment_rate != null ? "累计订单付款率" : t("admin.conversionRate"),
      value: `${Number((stats.order_payment_rate ?? stats.conversion_rate ?? 0).toFixed(2))}%`,
      icon: TrendingUp,
      iconBg: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      accent: "bg-amber-500",
      caption: stats.order_payment_rate != null ? "累计付款订单占全部订单比例" : "访问到下单转化表现",
    },
    {
      title: t("admin.todayPvUv"),
      value: stats.today_pv == null || stats.today_uv == null ? "暂无统计" : `${stats.today_pv.toLocaleString()} / ${stats.today_uv.toLocaleString()}`,
      icon: Eye,
      iconBg: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
      accent: "bg-violet-500",
      caption: "今日页面浏览与访客",
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {statCards.map((stat) => (
        <StatCard key={stat.title} {...stat} />
      ))}
    </div>
  )
}

export function LowStockAlert({ products }: { products: LowStockProduct[] }) {
  const { t } = useLocale()

  return (
    <div className="flex h-full min-h-[360px] flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
      <div className="flex items-center justify-between border-b border-border/60 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <div>
            <h3 className="font-semibold text-foreground">{t("admin.lowStockWarning")}</h3>
            <p className="text-xs text-muted-foreground">库存低于预警线的商品</p>
          </div>
        </div>
        <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-600 dark:text-amber-400">{products.length}</span>
      </div>
      {products.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-7 w-7" />
          </span>
          <p className="font-medium text-foreground">库存状态良好</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("admin.noLowStock")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2 p-4">
          {products.map((item) => (
            <div key={item.product_id} className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/10 bg-amber-500/5 px-3 py-3">
              <span className="min-w-0 truncate text-sm font-medium text-foreground">{item.title}</span>
              <span className="shrink-0 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                {t("admin.remaining")} {item.available_stock}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
