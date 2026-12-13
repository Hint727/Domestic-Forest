"use client"

import { useCallback, useState } from "react"
import Link from "next/link"
import { RmbReference } from "@/components/store/rmb-reference"
import { ArrowRight, Package, ShoppingCart, Zap } from "lucide-react"
import { toast } from "sonner"
import { QuickBuyModal } from "@/components/store/quick-buy-modal"
import { useLocale } from "@/lib/context"
import { cn, formatAmount, getCurrencySymbol } from "@/lib/utils"
import { getApiErrorMessage, productApi } from "@/services/api"
import type { ProductCard as ProductCardType, ProductDetail } from "@/types"

interface ProductCardProps { product: ProductCardType }

function descriptionPreview(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim()
}

export function ProductCard({ product }: ProductCardProps) {
  const { t, locale } = useLocale()
  const [detail, setDetail] = useState<ProductDetail | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [loadingAction, setLoadingAction] = useState(false)
  const inStock = product.stock_available > 0
  const soldCount = Math.max(0, Number(product.sales_count) || 0) + Math.max(0, Number(product.initial_sales) || 0)
  const productUrl = `/product/${product.id}`
  const preview = product.description ? descriptionPreview(product.description) : ""

  const loadDetail = useCallback(async () => {
    if (detail) return detail
    const result = await productApi.getDetail(product.id)
    setDetail(result)
    return result
  }, [detail, product.id])

  const openQuickBuy = async () => {
    if (!inStock) return
    setLoadingAction(true)
    try {
      await loadDetail()
      setModalOpen(true)
    } catch (error) {
      toast.error(getApiErrorMessage(error, t))
    } finally { setLoadingAction(false) }
  }

  return <>
    <article aria-label={product.title} className={cn("group/card relative flex min-h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm transition-[transform,border-color,box-shadow] duration-300", inStock && "hover:-translate-y-1 hover:border-primary/35 hover:shadow-xl hover:shadow-black/[0.07]") }>
      <div className="relative block aspect-[4/3.15] overflow-hidden bg-muted">
        {product.cover_url ? <img src={product.cover_url} alt={product.title} className="h-full w-full object-cover transition-transform duration-500 group-hover/card:scale-[1.035]" /> : <div className="flex h-full items-center justify-center"><Package className="h-8 w-8 text-muted-foreground/20" /></div>}
        {!inStock && <div className="absolute inset-0 grid place-items-center bg-background/55 backdrop-blur-[2px]"><span className="rounded-full bg-foreground/85 px-4 py-2 text-sm font-bold text-background">{t("home.soldOut")}</span></div>}
      </div>

      <div className="flex aspect-[1.02] min-h-[260px] flex-col px-3 pb-3 pt-3 sm:px-4 sm:pb-4 sm:pt-3.5">
        {product.category_path && <p className="truncate text-[11px] font-medium text-muted-foreground">{product.category_path}</p>}
        <h3 className="mt-1 truncate text-[15px] font-bold leading-5 tracking-[-0.01em] transition-colors group-hover/card:text-primary">{product.title}</h3>
        <div className="mt-2 flex min-h-5 flex-wrap gap-1.5">
          {product.supplier_delivery_type !== "manual" && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"><Zap className="h-3 w-3" />{t("home.instantDelivery")}</span>}
          {product.supplier_delivery_type==="manual" && <span className="text-xs text-amber-600">人工交付 · 付款后等待</span>}
          {inStock && product.supplier_delivery_type!=="manual" && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">{locale === "zh" ? `库存 ${product.stock_available}` : `${product.stock_available} in stock`}</span>}
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">{locale === "zh" ? "已售" : "Sold"} {soldCount.toLocaleString(locale === "zh" ? "zh-CN" : "en-US")}</span>
        </div>
        {preview && <p className="mt-2 line-clamp-3 min-h-12 text-xs leading-4 text-muted-foreground">{preview}</p>}

        <div className="mt-auto flex items-center justify-between gap-1.5 border-t border-border/60 pt-3 sm:gap-3 sm:pt-3.5">
          <div className="min-w-0 flex-1"><p className="text-[11px] text-muted-foreground">{locale === "zh" ? "价格" : "Price"}</p><div className="mt-0.5 flex min-w-0 items-baseline gap-1"><span className="truncate text-[22px] font-extrabold leading-7 tracking-tight tabular-nums text-foreground transition-colors duration-200 group-hover/card:text-primary sm:text-2xl sm:leading-8">{getCurrencySymbol(product.currency)}{formatAmount(product.base_price, product.currency)}</span>{product.has_specs && <span className="hidden text-[10px] text-muted-foreground sm:inline">{t("home.startFrom")}</span>}</div><RmbReference amount={product.base_price} currency={product.currency} className="mt-1" /></div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button type="button" onClick={openQuickBuy} disabled={!inStock || loadingAction} aria-label={locale === "zh" ? `快速购买 ${product.title}` : `Quick purchase ${product.title}`} className="relative z-20 grid h-9 w-9 place-items-center rounded-[9px] after:absolute after:-inset-1 after:content-[''] sm:after:inset-0 border border-border bg-background text-foreground transition-all hover:border-primary/50 hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45 sm:h-8 sm:w-8">{loadingAction ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <ShoppingCart className="h-[15px] w-[15px]" strokeWidth={1.8} />}</button>
            <span className="hidden h-8 w-8 place-items-center rounded-[9px] text-muted-foreground transition-all group-hover/card:bg-primary/10 group-hover/card:text-primary sm:grid"><ArrowRight className="h-[15px] w-[15px]" strokeWidth={1.8} /></span>
          </div>
        </div>
      </div>
      <Link href={productUrl} aria-label={`${locale === "zh" ? "查看商品详情" : "View product"}：${product.title}`} className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2" />
    </article>
    {detail && <QuickBuyModal product={detail} open={modalOpen} onClose={() => setModalOpen(false)} />}
  </>
}
