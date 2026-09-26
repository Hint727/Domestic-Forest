"use client"

import { OrderStatusBadge } from "@/components/shared/order-status-badge"
import { useLocale } from "@/lib/context"
import { toast } from "sonner"
import { Clock3, PackageOpen } from "lucide-react"
import type { AdminOrderItem } from "@/types"

export function RecentOrders({ orders }: { orders: AdminOrderItem[] }) {
  const { t } = useLocale()

  const copyToClipboard = (text: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => toast.success(t("order.copied")),
        () => fallbackCopy(text)
      )
    } else {
      fallbackCopy(text)
    }
    function fallbackCopy(val: string) {
      const ta = document.createElement("textarea")
      ta.value = val
      ta.style.position = "fixed"
      ta.style.opacity = "0"
      document.body.appendChild(ta)
      ta.select()
      document.execCommand("copy")
      document.body.removeChild(ta)
      toast.success(t("order.copied"))
    }
  }
  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
      <div className="flex items-center justify-between border-b border-border/60 px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Clock3 className="h-4 w-4" /></span>
          <div>
            <h3 className="font-semibold text-foreground">{t("admin.recentOrders")}</h3>
            <p className="text-xs text-muted-foreground">最近产生的五笔交易</p>
          </div>
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">{orders.length} 条</span>
      </div>
      <div className="overflow-x-auto px-5 pb-2 sm:px-6">
        <table className="w-full text-sm table-fixed">
          <colgroup>
            <col className="w-[18%]" />{/* 订单号 */}
            <col className="w-[24%]" />{/* 商品 */}
            <col className="w-[19%]" />{/* 用户 */}
            <col className="w-[10%]" />{/* 金额 */}
            <col className="w-[10%]" />{/* 状态 */}
            <col className="w-[19%]" />{/* 时间 */}
          </colgroup>
          <thead>
            <tr className="border-b border-border/60 text-left">
              <th className="py-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("admin.orderNo")}</th>
              <th className="py-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("admin.product")}</th>
              <th className="py-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("admin.user")}</th>
              <th className="py-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("admin.amount")}</th>
              <th className="py-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("admin.statusLabel")}</th>
              <th className="py-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("admin.time")}</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id} className="border-b border-border/40 transition-colors hover:bg-muted/30 last:border-0">
                <td className="py-4 font-mono text-sm text-foreground">
                  <span
                    className="cursor-pointer underline-offset-4 transition-colors hover:underline hover:text-primary"
                    title={order.id}
                    onClick={() => copyToClipboard(order.id)}
                  >
                    {order.id.length > 20 ? `${order.id.slice(0, 8)}...${order.id.slice(-8)}` : order.id}
                  </span>
                </td>
                <td className="py-4 text-sm text-foreground">
                  <div className="max-w-[80%] truncate" title={
                    (order.items?.[0]?.product_title || "-") + (order.items?.[0]?.spec_name ? ` - ${order.items[0].spec_name}` : "") + ((order.items?.length ?? 0) > 1 ? ` 等${order.items.length}件` : "")
                  }>
                    {order.items?.[0]?.product_title || "-"}
                    {order.items?.[0]?.spec_name && (
                      <span className="text-muted-foreground"> - {order.items[0].spec_name}</span>
                    )}
                    {(order.items?.length ?? 0) > 1 && (
                      <span className="ml-1 text-xs text-muted-foreground">等{order.items.length}件</span>
                    )}
                  </div>
                </td>
                <td className="truncate py-4 text-foreground" title={order.username || order.email}>{order.username || order.email}</td>
                <td className="py-4 font-semibold text-foreground">¥{order.actual_amount.toFixed(2)}</td>
                <td className="py-4">
                  <OrderStatusBadge status={order.status} />
                </td>
                <td className="py-4 text-muted-foreground">
                  {new Date(order.created_at).toLocaleString()}
                </td>
              </tr>
            ))}
            {orders.length === 0 && (
              <tr>
                <td colSpan={6} className="py-14 text-center text-sm text-muted-foreground">
                  <PackageOpen className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
                  <p className="font-medium text-foreground">暂无最近订单</p>
                  <p className="mt-1">{t("admin.noOrderData")}</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
