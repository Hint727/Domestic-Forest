"use client"

import { useMemo } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowRight, Minus, Package, Plus, ShoppingCart, Trash2, Zap } from "lucide-react"
import { toast } from "sonner"
import { useCart, useLocale } from "@/lib/context"
import { formatAmount, getCurrencySymbol } from "@/lib/utils"
import { getApiErrorMessage } from "@/services/api"

export default function CartPage() {
  const { t, locale } = useLocale()
  const router = useRouter()
  const { items, totalAmount, isLoading, updateItem, removeItem } = useCart()
  const totalQty = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items])
  const hasStockIssue = useMemo(() => items.some(item => item.stock_available != null && (item.stock_available <= 0 || item.quantity > item.stock_available)), [items])

  const updateQuantity = async (itemId: string, quantity: number) => {
    try { await updateItem(itemId, quantity) } catch (error) { toast.error(getApiErrorMessage(error, t)) }
  }
  const remove = async (itemId: string) => {
    try {
      await removeItem(itemId)
      toast.success(locale === "zh" ? "商品已移除" : "Item removed", {
        className: "forest-cart-success-toast",
        closeButton: false,
        duration: 2200,
      })
    } catch (error) { toast.error(getApiErrorMessage(error, t)) }
  }

  if (isLoading) return <div className="flex min-h-64 items-center justify-center"><span className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div>

  return <div className="mx-auto w-full max-w-[1500px] pb-10">
    <div className="mb-7"><h1 className="text-3xl font-black tracking-tight">{t("cart.title")}</h1><p className="mt-1 text-sm text-muted-foreground">{locale === "zh" ? "确认商品后进入结算" : "Review your items before checkout"}</p></div>
    <div className="mb-8 flex items-center rounded-2xl border border-border bg-card px-4 py-4 shadow-sm sm:px-6"><Step active number="1" label={locale === "zh" ? "购物车" : "Cart"} /><Line /><Step number="2" label={locale === "zh" ? "订单结算" : "Checkout"} /><Line /><Step number="3" label={locale === "zh" ? "发起支付" : "Payment"} /></div>

    {items.length === 0 ? <section className="flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-border bg-card p-10 text-center shadow-sm"><ShoppingCart className="mb-4 h-14 w-14 text-muted-foreground/20" /><h2 className="text-lg font-bold">{t("cart.empty")}</h2><p className="mt-2 text-sm text-muted-foreground">{locale === "zh" ? "商品中心还有更多数字商品等待选择" : "Discover more digital products in our catalog"}</p><Link href="/" className="mt-6 inline-flex h-11 items-center rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground">{t("cart.goShopping")}</Link></section> : <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_390px]">
      <section className="space-y-3">
        {items.map(item => <article key={item.id} className="relative flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:p-5">
          <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-muted sm:h-28 sm:w-28">{item.cover_url ? <img src={item.cover_url} alt={item.product_title} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center"><Package className="h-7 w-7 text-muted-foreground/25" /></div>}</div>
          <div className="min-w-0 flex-1 pr-8"><Link href={`/product/${item.product_id}`} className="line-clamp-2 text-sm font-bold leading-5 text-primary underline-offset-4 hover:underline sm:text-base">{item.product_title}</Link><p className="mt-2 text-xs text-muted-foreground">{locale === "zh" ? "价格" : "Price"}：{getCurrencySymbol(item.currency)}{formatAmount(item.unit_price, item.currency)}</p>{item.spec_name && <p className="mt-1 text-xs text-muted-foreground">{locale === "zh" ? "规格" : "Option"}：{item.spec_name}</p>}<div className="mt-2 flex flex-wrap gap-1.5"><span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"><Zap className="h-3 w-3" />{t("home.instantDelivery")}</span>{item.stock_available != null && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">{locale === "zh" ? `库存 ${item.stock_available}` : `${item.stock_available} in stock`}</span>}</div></div>
          <div className="flex items-end justify-between gap-4 sm:min-w-[180px] sm:flex-col sm:items-end"><button type="button" onClick={() => remove(item.id)} aria-label={t("cart.remove")} className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" /></button><div className="inline-flex overflow-hidden rounded-xl border border-border"><button type="button" onClick={() => updateQuantity(item.id, Math.max(1, item.quantity - 1))} disabled={item.quantity <= 1} className="grid h-10 w-10 place-items-center hover:bg-accent disabled:opacity-35"><Minus className="h-3.5 w-3.5" /></button><span className="grid h-10 w-11 place-items-center border-x border-border text-sm font-semibold">{item.quantity}</span><button type="button" onClick={() => updateQuantity(item.id, item.quantity + 1)} disabled={item.stock_available != null && item.quantity >= item.stock_available} className="grid h-10 w-10 place-items-center hover:bg-accent disabled:opacity-35"><Plus className="h-3.5 w-3.5" /></button></div><div className="text-right"><p className="text-[11px] text-muted-foreground">{locale === "zh" ? "小计" : "Subtotal"}</p><p className="text-lg font-black">{getCurrencySymbol(item.currency)}{formatAmount(item.subtotal, item.currency)}</p></div></div>
          {item.stock_available != null && item.quantity > item.stock_available && <p className="absolute bottom-2 right-4 text-xs text-destructive">{t("product.stockInsufficient")}</p>}
        </article>)}
      </section>

      <aside className="rounded-2xl border border-border bg-card p-5 shadow-sm lg:sticky lg:top-24 sm:p-6"><h2 className="text-lg font-bold">{locale === "zh" ? "结算信息" : "Order summary"}</h2><dl className="mt-5 space-y-4 text-sm"><div className="flex justify-between"><dt className="text-muted-foreground">{locale === "zh" ? "商品数量" : "Items"}</dt><dd className="font-semibold">{totalQty}</dd></div><div className="flex items-baseline justify-between border-t border-border pt-4"><dt className="font-bold">{t("cart.total")}</dt><dd className="text-2xl font-black">{getCurrencySymbol(items[0]?.currency)}{formatAmount(totalAmount, items[0]?.currency)}</dd></div></dl><p className="mt-3 rounded-xl bg-muted/60 px-3 py-2.5 text-xs leading-5 text-muted-foreground">{locale === "zh" ? "实际金额以结算页为准，阶梯价格和活动价格由服务端计算。" : "The final amount and discounts are calculated at checkout."}</p><button type="button" onClick={() => !hasStockIssue && router.push("/checkout")} disabled={hasStockIssue} className="scheme-glow mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-bold text-primary-foreground hover:brightness-110 disabled:opacity-50">{hasStockIssue ? t("product.outOfStock") : t("cart.checkout")}<ArrowRight className="h-4 w-4" /></button><Link href="/" className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-xl text-sm font-semibold text-muted-foreground hover:bg-accent hover:text-foreground">{locale === "zh" ? "继续购物" : "Continue shopping"}</Link></aside>
    </div>}
  </div>
}

function Step({ number, label, active = false }: { number: string; label: string; active?: boolean }) { return <div className="flex shrink-0 items-center gap-2"><span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-bold ${active ? "bg-primary text-primary-foreground" : "border border-border text-muted-foreground"}`}>{number}</span><span className={`hidden text-sm sm:block ${active ? "font-semibold" : "text-muted-foreground"}`}>{label}</span></div> }
function Line() { return <div className="mx-3 h-px flex-1 bg-border" /> }
