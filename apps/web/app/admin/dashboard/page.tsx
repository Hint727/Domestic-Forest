"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CircleDollarSign,
  FileSearch,
  RefreshCw,
  Sparkles,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useLocale } from "@/lib/context"
import { DashboardStats, LowStockAlert } from "@/components/admin/dashboard-stats"
import { SalesChart } from "@/components/admin/sales-chart"
import { RecentOrders } from "@/components/admin/recent-orders"
import { adminDashboardApi, adminOrderApi, withMockFallback } from "@/services/api"
import { mockDashboardStats, mockSalesTrend, mockAdminOrderList } from "@/lib/mock-data"
import type { DashboardStats as DashboardStatsType, SalesTrend, AdminOrderItem } from "@/types"

export default function AdminDashboardPage() {
  const { t } = useLocale()
  const [stats, setStats] = useState<DashboardStatsType | null>(null)
  const [trends, setTrends] = useState<SalesTrend[]>([])
  const [recentOrders, setRecentOrders] = useState<AdminOrderItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const operationalLinks: Array<[string, string, number, string, LucideIcon, string]> = stats?.operational_todos ? [
    ["已付款待发货", "及时处理并完成交付", stats.operational_todos.paid_pending_delivery, "/admin/orders?status=PAID", CircleDollarSign, "bg-blue-500/10 text-blue-600 dark:text-blue-400"],
    ["风险订单", "检查并处置异常订单", stats.operational_todos.risk_orders, "/admin/risk", AlertTriangle, "bg-rose-500/10 text-rose-600 dark:text-rose-400"],
    ["待审 TXID", "核验链上支付凭证", stats.operational_todos.txid_pending, "/admin/txid-reviews", FileSearch, "bg-amber-500/10 text-amber-600 dark:text-amber-400"],
    ["货源同步异常", "检查库存与供应状态", stats.operational_todos.supplier_issues, "/admin/products", RefreshCw, "bg-violet-500/10 text-violet-600 dark:text-violet-400"],
  ] : []

  useEffect(() => {
    let cancelled = false
    async function fetchAll() {
      try {
        setLoadError(false)
        const [statsData, trendData, orderData] = await Promise.all([
          withMockFallback(
            () => adminDashboardApi.getStats(),
            () => mockDashboardStats
          ),
          withMockFallback(
            () => adminDashboardApi.getSalesTrend({}),
            () => mockSalesTrend
          ),
          withMockFallback(
            () => adminOrderApi.getList({ page: 1, page_size: 5 }),
            () => mockAdminOrderList({ page: 1, page_size: 5 })
          ),
        ])
        if (!cancelled) {
          setStats(statsData)
          setTrends(trendData)
          setRecentOrders(orderData.list)
        }
      } catch {
        if (!cancelled) setLoadError(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchAll()
    return () => { cancelled = true }
  }, [reloadKey])

  if (loading) {
    return (
      <div className="flex animate-pulse flex-col gap-6">
        <div className="h-48 rounded-3xl border border-border/70 bg-card" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-32 rounded-2xl border border-border/70 bg-card" />
          ))}
        </div>
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="h-80 rounded-2xl border border-border/70 bg-card xl:col-span-2" />
          <div className="h-80 rounded-2xl border border-border/70 bg-card" />
        </div>
        <span className="sr-only">{t("common.loading")}</span>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="relative overflow-hidden rounded-3xl border border-border/70 bg-card p-6 shadow-sm sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-sky-500/5 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary">
              <Sparkles className="h-3.5 w-3.5" />
              实时运营概览
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">欢迎回来，管理员</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
              这里汇总了店铺的关键数据与待处理事项，优先完成高风险任务，让日常运营更高效。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-11 items-center gap-2 rounded-xl border border-border/70 bg-background/70 px-4 text-sm text-muted-foreground backdrop-blur-sm">
              <CalendarDays className="h-4 w-4 text-primary" />
              {new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(new Date())}
            </div>
            <button
              type="button"
              onClick={() => setReloadKey((value) => value + 1)}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90"
            >
              <RefreshCw className="h-4 w-4" />
              刷新数据
            </button>
          </div>
        </div>
      </section>

      {loadError && (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />部分运营数据加载失败，请检查 API 状态。</span>
          <button onClick={() => setReloadKey((value) => value + 1)} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-destructive/30 px-3 transition hover:bg-destructive/10"><RefreshCw className="h-4 w-4" />重试</button>
        </div>
      )}

      {operationalLinks.length > 0 && (
        <section>
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary"><Activity className="h-4 w-4" />Action center</div>
              <h2 className="mt-1 text-xl font-bold tracking-tight">运营待办</h2>
              <p className="mt-1 text-sm text-muted-foreground">需要你优先关注的业务事项</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {operationalLinks.map(([label, description, count, href, Icon, tone]) => (
              <Link key={label} href={href} className="group rounded-2xl border border-border/70 bg-card p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
                <div className="flex items-start justify-between gap-4">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
                <div className="mt-5 flex items-end justify-between gap-3">
                  <div>
                    <p className="font-medium text-foreground">{label}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{description}</p>
                  </div>
                  <span className="text-3xl font-bold tracking-tight text-foreground">{count}</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {stats && (
        <section>
          <div className="mb-4">
            <h2 className="text-xl font-bold tracking-tight">核心数据</h2>
            <p className="mt-1 text-sm text-muted-foreground">快速了解店铺当前经营表现</p>
          </div>
          <DashboardStats stats={stats} />
        </section>
      )}

      <section>
        <div className="mb-4">
          <h2 className="text-xl font-bold tracking-tight">经营趋势</h2>
          <p className="mt-1 text-sm text-muted-foreground">销售走势与库存预警一目了然</p>
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2"><SalesChart trends={trends} /></div>
          <LowStockAlert products={stats?.low_stock_products ?? []} />
        </div>
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-xl font-bold tracking-tight">最近订单</h2>
          <p className="mt-1 text-sm text-muted-foreground">追踪最新交易与交付状态</p>
        </div>
        <RecentOrders orders={recentOrders} />
      </section>
    </div>
  )
}
