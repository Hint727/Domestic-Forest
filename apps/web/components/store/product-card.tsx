"use client"

import { useCallback, useState } from "react"
import Link from "next/link"
import { ArrowRight, Package, ShoppingCart, Zap } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { QuickBuyModal } from "@/components/store/quick-buy-modal"
import { saveBuyNowSelection } from "@/lib/buy-now"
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
  const router = useRouter()
  const [detail, setDetail] = useState<ProductDetail | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [loadingAction, setLoadingAction] = useState<"modal" | "buy" | null>(null)
  const inStock = product.stock_available > 0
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
    setLoadingAction("modal")
    try {
      await loadDetail()
      setModalOpen(true)
    } catch (error) {
      toast.error(getApiErrorMessage(error, t))
    } finally { setLoadingAction(null) }
  }

  const directBuy = async () => {
    if (!inStock) return
    setLoadingAction("buy")
    try {
      const fullProduct = await loadDetail()
      const firstSpec = fullProduct.specs?.find(spec => spec.stock_available > 0) || fullProduct.specs?.[0] || null
      if (fullProduct.specs?.length && (!firstSpec || firstSpec.stock_available <= 0)) {
        toast.error(t("product.outOfStock"))
        return
      }
      saveBuyNowSelection({ product: fullProduct, spec_id: firstSpec?.id ?? null, quantity: 1 })
      router.push("/checkout?mode=buy-now")
    } catch (error) {
      toast.error(getApiErrorMessage(error, t))
    } finally { setLoadingAction(null) }
  }

  return <>
    <article aria-label={product.title} className={cn("group/card flex min-h-full flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm transition-[transform,border-color,box-shadow] duration-300", inStock && "hover:-translate-y-1 hover:border-primary/35 hover:shadow-xl hover:shadow-black/[0.07]") }>
      <Link href={productUrl} className="relative block aspect-[4/3.15] overflow-hidden bg-muted">
        {product.cover_url ? <img src={product.cover_url} alt={product.title} className="h-full w-full object-cover transition-transform duration-500 group-hover/card:scale-[1.035]" /> : <div className="flex h-full items-center justify-center"><Package className="h-8 w-8 text-muted-foreground/20" /></div>}
        {!inStock && <div className="absolute inset-0 grid place-items-center bg-background/55 backdrop-blur-[2px]"><span className="rounded-full bg-foreground/85 px-4 py-2 text-sm font-bold text-background">{t("home.soldOut")}</span></div>}
      </Link>

      <div className="flex min-h-[240px] flex-1 flex-col px-4 pb-4 pt-3.5 sm:min-h-[250px]">
        {product.category_path && <p className="truncate text-[11px] font-medium text-muted-foreground">{product.category_path}</p>}
        <Link href={productUrl} className="mt-1"><h3 className="line-clamp-2 min-h-10 text-[15px] font-bold leading-5 tracking-[-0.01em] transition-colors group-hover/card:text-primary">{product.title}</h3></Link>
        <div className="mt-2 flex min-h-5 flex-wrap gap-1.5">
          {product.delivery_type !== "MANUAL" && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"><Zap className="h-3 w-3" />{t("home.instantDelivery")}</span>}
          {inStock && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">{locale === "zh" ? `库存 ${product.stock_available}` : `${product.stock_available} in stock`}</span>}
        </div>
        {preview && <p className="mt-2 line-clamp-3 min-h-12 text-xs leading-4 text-muted-foreground">{preview}</p>}

        <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/60 pt-3.5">
          <div className="min-w-0"><p className="text-[11px] text-muted-foreground">{locale === "zh" ? "价格" : "Price"}</p><div className="mt-0.5 flex items-baseline gap-1"><span className="text-lg font-black tracking-tight">{getCurrencySymbol(product.currency)}{formatAmount(product.base_price, product.currency)}</span>{product.has_specs && <span className="text-[10px] text-muted-foreground">{t("home.startFrom")}</span>}</div></div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={openQuickBuy} disabled={!inStock || loadingAction !== null} aria-label={locale === "zh" ? `快速购买 ${product.title}` : `Quick purchase ${product.title}`} className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-background text-foreground transition-all hover:border-primary/50 hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45">{loadingAction === "modal" ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <ShoppingCart className="h-[18px] w-[18px]" />}</button>
            <button type="button" onClick={directBuy} disabled={!inStock || loadingAction !== null} aria-label={`${t("product.buyNow")} ${product.title}`} className="grid h-10 w-10 place-items-center rounded-xl text-muted-foreground transition-all hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45">{loadingAction === "buy" ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <ArrowRight className="h-[18px] w-[18px]" />}</button>
          </div>
        </div>
      </div>
    </article>
    {detail && <QuickBuyModal product={detail} open={modalOpen} onClose={() => setModalOpen(false)} />}
  </>
}
