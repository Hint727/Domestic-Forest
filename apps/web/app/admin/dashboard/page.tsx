"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { AlertTriangle, CircleDollarSign, FileSearch, RefreshCw } from "lucide-react"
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
  const operationalLinks: Array<[string, number, string, LucideIcon]> = stats?.operational_todos ? [
    ["已付款待发货",stats.operational_todos.paid_pending_delivery,"/admin/orders?status=PAID",CircleDollarSign],
    ["风险订单",stats.operational_todos.risk_orders,"/admin/risk",AlertTriangle],
    ["待审 TXID",stats.operational_todos.txid_pending,"/admin/txid-reviews",FileSearch],
    ["货源同步异常",stats.operational_todos.supplier_issues,"/admin/products",RefreshCw],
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
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t("admin.dashboard")}</h1>
          <p className="text-sm text-muted-foreground">{t("admin.welcome")}</p>
        </div>
        <div className="flex items-center justify-center py-24">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">仪表盘</h1>
        <p className="text-sm text-muted-foreground">欢迎回来，管理员</p>
      </div>

      {loadError && <div role="alert" className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><span>部分运营数据加载失败，请检查 API 状态。</span><button onClick={()=>setReloadKey(value=>value+1)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-destructive/30 px-3"><RefreshCw className="h-4 w-4"/>重试</button></div>}

      {operationalLinks.length>0 && <section><h2 className="mb-3 text-lg font-semibold">运营待办</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{operationalLinks.map(([label,count,href,Icon])=><Link key={label} href={href} className="flex items-center justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40"><div><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-bold">{count}</p></div><Icon className="h-5 w-5 text-primary"/></Link>)}</div></section>}

      {/* Stats Cards */}
      {stats && <DashboardStats stats={stats} />}

      {/* Charts and Alerts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <SalesChart trends={trends} />
        </div>
        <LowStockAlert products={stats?.low_stock_products ?? []} />
      </div>

      {/* Recent Orders */}
      <RecentOrders orders={recentOrders} />
    </div>
  )
}
