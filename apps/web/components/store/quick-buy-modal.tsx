"use client"
import { RmbReference } from "@/components/store/rmb-reference"

import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { Minus, Package, Plus, ShoppingCart, X, Zap } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { useCart, useLocale } from "@/lib/context"
import { saveBuyNowSelection } from "@/lib/buy-now"
import { cn, formatAmount, getCurrencySymbol } from "@/lib/utils"
import { getApiErrorMessage } from "@/services/api"
import type { ProductDetail, ProductSpec } from "@/types"

interface QuickBuyModalProps {
  product: ProductDetail
  open: boolean
  onClose: () => void
}

export function QuickBuyModal({ product, open, onClose }: QuickBuyModalProps) {
  const { t, locale } = useLocale()
  const { addItem } = useCart()
  const router = useRouter()
  const firstAvailableSpec = useMemo(() => product.specs?.find(spec => spec.stock_available > 0) || product.specs?.[0] || null, [product.specs])
  const [selectedSpec, setSelectedSpec] = useState<ProductSpec | null>(firstAvailableSpec)
  const [quantity, setQuantity] = useState(1)
  const [adding, setAdding] = useState(false)

  const stock = selectedSpec?.stock_available ?? product.stock_available
  const unitPrice = selectedSpec?.price ?? product.base_price
  const soldOut = stock <= 0

  useEffect(() => {
    if (!open) return
    setSelectedSpec(firstAvailableSpec)
    setQuantity(1)
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const closeOnEscape = (event: KeyboardEvent) => event.key === "Escape" && onClose()
    window.addEventListener("keydown", closeOnEscape)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener("keydown", closeOnEscape)
    }
  }, [firstAvailableSpec, onClose, open])

  if (!open) return null

  const addToCart = async () => {
    if (soldOut) return
    setAdding(true)
    try {
      await addItem({ product_id: product.id, spec_id: selectedSpec?.id ?? null, quantity })
      toast.success(locale === "zh" ? "已加入购物车" : "Added to cart", {
        className: "forest-cart-success-toast",
        closeButton: false,
        duration: 2200,
      })
      onClose()
    } catch (error) {
      toast.error(getApiErrorMessage(error, t))
    } finally {
      setAdding(false)
    }
  }

  const buyNow = () => {
    if (soldOut) return
    saveBuyNowSelection({ product, spec_id: selectedSpec?.id ?? null, quantity })
    router.push("/checkout?mode=buy-now")
  }

  return createPortal(<div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[3px]" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section role="dialog" aria-modal="true" aria-label={locale === "zh" ? "快速购买" : "Quick purchase"} className="max-h-[calc(100dvh-2rem)] w-full max-w-[470px] overflow-y-auto overscroll-contain rounded-2xl border border-white/30 bg-background shadow-2xl">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <h2 className="text-base font-bold">{locale === "zh" ? "快速购买" : "Quick purchase"}</h2>
        <button type="button" aria-label={locale === "zh" ? "关闭" : "Close"} onClick={onClose} className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>

      <div className="space-y-4 px-5 pb-5">
        <div className="flex gap-3">
          <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-muted">
            {product.cover_url ? <img src={product.cover_url} alt={product.title} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><Package className="h-7 w-7 text-muted-foreground/30" /></div>}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-sm font-bold leading-5">{product.title}</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{product.delivery_type === "MANUAL" ? t("product.deliveryManual") : t("product.deliveryAuto")}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", soldOut ? "bg-destructive/10 text-destructive" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}>{soldOut ? t("product.outOfStock") : (locale === "zh" ? "有库存" : "In stock")}</span>
            </div>
            <div className="mt-2 flex items-baseline gap-1 text-primary"><span className="text-xl font-extrabold">{getCurrencySymbol(product.currency)}</span><span className="text-[30px] font-extrabold leading-9 tracking-tight tabular-nums">{formatAmount(unitPrice, product.currency)}</span></div>
            <RmbReference amount={unitPrice} currency={product.currency} className="mt-1 text-[13px] leading-5" />
          </div>
        </div>

        {product.description && <p className="line-clamp-3 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">{product.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()}</p>}

        {product.specs?.length > 1 && <div><p className="mb-2 text-xs font-semibold">{t("product.selectSpec")}</p><div className="flex flex-wrap gap-2">{product.specs.map(spec => <button type="button" key={spec.id} disabled={spec.stock_available <= 0} onClick={() => { setSelectedSpec(spec); setQuantity(1) }} className={cn("rounded-lg border px-3 py-2 text-xs font-medium transition-colors", selectedSpec?.id === spec.id ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/50", spec.stock_available <= 0 && "cursor-not-allowed opacity-40")}>{spec.name}</button>)}</div></div>}

        <div className="flex items-center justify-between">
          <div className="text-xs text-muted-foreground">{t("product.stock")}: <span className="font-semibold text-foreground">{product.supplier_delivery_type==="manual"?"可订购 · 等待人工交付":stock}</span></div>
          <div className="flex items-center gap-3"><span className="text-xs text-muted-foreground">{t("product.quantity")}</span><div className="inline-flex overflow-hidden rounded-lg border border-border"><button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))} disabled={quantity <= 1} className="grid h-10 w-10 place-items-center hover:bg-accent disabled:opacity-35"><Minus className="h-3.5 w-3.5" /></button><span className="grid h-10 w-11 place-items-center border-x border-border text-sm font-semibold">{quantity}</span><button type="button" onClick={() => setQuantity(Math.min(stock, quantity + 1))} disabled={quantity >= stock} className="grid h-10 w-10 place-items-center hover:bg-accent disabled:opacity-35"><Plus className="h-3.5 w-3.5" /></button></div></div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-border bg-muted/20 p-5">
        <button type="button" onClick={addToCart} disabled={soldOut || adding} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-muted text-sm font-bold transition-colors hover:bg-accent disabled:opacity-50"><ShoppingCart className="h-4 w-4" />{adding ? (locale === "zh" ? "加入中…" : "Adding…") : t("product.addToCart")}</button>
        <button type="button" onClick={buyNow} disabled={soldOut} className="scheme-glow inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-bold text-primary-foreground transition-all hover:brightness-110 disabled:opacity-50"><Zap className="h-4 w-4" />{t("product.buyNow")}</button>
      </div>
    </section>
  </div>, document.body)
}
