"use client"
import { RmbReference } from "@/components/store/rmb-reference"

import { useMemo, useState } from "react"
import { BadgePercent, Minus, Package, Plus, ShieldCheck, ShoppingCart, TrendingUp, Zap } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { saveBuyNowSelection } from "@/lib/buy-now"
import { useCart, useLocale, useSiteConfig } from "@/lib/context"
import { cn, formatAmount, getCurrencySymbol } from "@/lib/utils"
import { getApiErrorMessage } from "@/services/api"
import type { ProductDetail, ProductSpec } from "@/types"

const ATTRIBUTE_LABELS: Record<string,string> = { region:"地区",account_age:"注册年份/号龄",followers:"粉丝区间",email_type:"邮箱类型",email_access:"邮箱可登录",phone_verified:"手机验证",two_factor:"2FA",login_format:"登录格式",protocol:"代理协议",proxy_type:"代理类型",dedicated:"独享/共享",traffic:"流量",duration:"有效期",subscription_plan:"订阅套餐" }

export function ProductActions({ product }: { product: ProductDetail }) {
  const { t, locale } = useLocale()
  const { addItem } = useCart()
  const { config } = useSiteConfig()
  const router = useRouter()
  const firstAvailable = product.specs?.find(spec => spec.stock_available > 0) || product.specs?.[0] || null
  const [selectedSpec, setSelectedSpec] = useState<ProductSpec | null>(firstAvailable)
  const [quantity, setQuantity] = useState(1)
  const [adding, setAdding] = useState(false)

  const baseUnitPrice = selectedSpec?.price ?? product.base_price
  const wholesaleRules = useMemo(() => product.wholesale_enabled ? [...(product.wholesale_rules || [])].sort((a,b) => a.min_quantity-b.min_quantity) : [], [product.wholesale_enabled, product.wholesale_rules])
  const activeRule = [...wholesaleRules].reverse().find(rule => quantity >= rule.min_quantity)
  const unitPrice = activeRule?.unit_price ?? baseUnitPrice
  const stock = selectedSpec?.stock_available ?? product.stock_available
  const soldOut = stock <= 0

  const addToCart = async () => {
    if (soldOut) return
    setAdding(true)
    try {
      await addItem({ product_id: product.id, spec_id: selectedSpec?.id ?? null, quantity })
      toast.success(locale === "zh" ? "已加入购物车" : "Added to cart", { className: "forest-cart-success-toast", closeButton: false, duration: 2200 })
    } catch (error) { toast.error(getApiErrorMessage(error, t)) } finally { setAdding(false) }
  }
  const buyNow = () => {
    if (soldOut) return
    saveBuyNowSelection({ product, spec_id: selectedSpec?.id ?? null, quantity })
    router.push("/checkout?mode=buy-now")
  }

  return <div className="flex flex-col gap-4">
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      <p className="mb-2 text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">{product.category_path || "FOREST DIGITAL PRODUCT"}</p>
      <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">{product.title}</h1>
      <div className="mt-4 flex flex-wrap gap-2"><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{locale === "zh" ? "游客可购" : "Guest checkout"}</span><span className="rounded-full bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-blue-600">{product.supplier_delivery_type === "manual" ? t("product.deliveryManual") : t("product.deliveryAuto")}</span><span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", soldOut ? "bg-destructive/10 text-destructive" : "bg-emerald-500/10 text-emerald-600")}>{soldOut ? t("product.outOfStock") : (locale === "zh" ? "有库存" : "In stock")}</span></div>
      <div className="mt-5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-primary"><span className="text-2xl font-extrabold leading-none sm:text-[28px]">{getCurrencySymbol(product.currency)}</span><span className="text-[38px] font-extrabold leading-[1.1] tracking-tight tabular-nums sm:text-[44px]">{formatAmount(unitPrice, product.currency)}</span><RmbReference amount={unitPrice} currency={product.currency} className="ml-1 translate-y-0.5 whitespace-nowrap text-sm leading-5" />{activeRule && <span className="ml-2 text-sm text-muted-foreground line-through">{getCurrencySymbol(product.currency)}{formatAmount(baseUnitPrice, product.currency)}</span>}</div>
    </section>

    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      {product.specs?.length > 0 && <div><h2 className="text-base font-bold">{t("product.selectSpec")}</h2><div className="mt-3 grid gap-2 sm:grid-cols-2">{product.specs.map(spec => <button type="button" key={spec.id} disabled={spec.stock_available <= 0} onClick={() => { setSelectedSpec(spec); setQuantity(1) }} className={cn("flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition-colors", selectedSpec?.id === spec.id ? "border-primary bg-primary/5 text-primary" : "border-border hover:border-primary/40", spec.stock_available <= 0 && "cursor-not-allowed opacity-45")}><span className="font-semibold">{spec.name}</span><span className="text-xs">{spec.stock_available > 0 ? (locale === "zh" ? "有货" : "Available") : t("product.outOfStock")}</span></button>)}</div></div>}

      {product.description && <div className={cn(product.specs?.length > 0 && "mt-5 border-t border-border pt-5")}><h2 className="text-base font-bold">{t("product.description")}</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted-foreground">{product.description.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim()}</p></div>}

      {wholesaleRules.length > 0 && <div className="mt-5 border-t border-border pt-5"><h2 className="flex items-center gap-2 text-base font-bold"><BadgePercent className="h-4 w-4 text-primary" />量大从优</h2><div className="mt-3 grid gap-2 sm:grid-cols-3">{wholesaleRules.map(rule => <button type="button" key={rule.min_quantity} disabled={rule.min_quantity > stock} onClick={() => setQuantity(rule.min_quantity)} className={cn("rounded-xl border px-3 py-2.5 text-center", activeRule?.min_quantity === rule.min_quantity ? "border-primary bg-primary/10 text-primary" : "border-border", rule.min_quantity > stock && "opacity-40")}><span className="block font-bold">{getCurrencySymbol(product.currency)}{formatAmount(rule.unit_price, product.currency)}</span><span className="text-xs text-muted-foreground">{rule.min_quantity} 件起</span></button>)}</div></div>}

      {(product.attributes?.length ?? 0) > 0 && <div className="mt-5 grid grid-cols-2 gap-2 border-t border-border pt-5 sm:grid-cols-3">{product.attributes!.map(attribute => <div key={attribute.key} className="rounded-xl bg-muted/55 px-3 py-2.5"><p className="text-[11px] text-muted-foreground">{ATTRIBUTE_LABELS[attribute.key] || attribute.key}</p><p className="mt-1 truncate text-xs font-semibold" title={attribute.value}>{attribute.value}</p></div>)}</div>}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5"><div><h2 className="text-base font-bold">{t("product.quantity")}</h2><div className="mt-2 inline-flex overflow-hidden rounded-xl border border-border"><button type="button" onClick={() => setQuantity(Math.max(1,quantity-1))} disabled={quantity <= 1} className="grid h-11 w-11 place-items-center hover:bg-accent disabled:opacity-35"><Minus className="h-4 w-4" /></button><input aria-label={t("product.quantity")} type="number" min={1} max={stock || 1} value={quantity} onChange={event => setQuantity(Math.min(stock || 1, Math.max(1,Number.parseInt(event.target.value)||1)))} className="h-11 w-14 border-x border-border bg-background text-center text-sm font-bold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none" /><button type="button" onClick={() => setQuantity(Math.min(stock,quantity+1))} disabled={quantity >= stock} className="grid h-11 w-11 place-items-center hover:bg-accent disabled:opacity-35"><Plus className="h-4 w-4" /></button></div></div><div className="text-right"><p className="text-xs text-muted-foreground">{t("product.totalPrice")}</p><p className="mt-1 text-[28px] font-extrabold leading-8 tracking-tight tabular-nums text-primary sm:text-[30px]">{getCurrencySymbol(product.currency)}{formatAmount(unitPrice*quantity,product.currency)}</p><RmbReference amount={unitPrice*quantity} currency={product.currency} className="mt-1.5 text-[13px] leading-5" /></div></div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2"><button type="button" onClick={addToCart} disabled={soldOut || adding} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-muted text-sm font-bold hover:bg-accent disabled:opacity-50"><ShoppingCart className="h-4 w-4" />{adding ? "加入中…" : t("product.addToCart")}</button><button type="button" onClick={buyNow} disabled={soldOut} className="scheme-glow inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-bold text-primary-foreground hover:brightness-110 disabled:opacity-50"><Zap className="h-4 w-4" />{soldOut ? t("product.outOfStock") : t("product.buyNow")}</button></div>
    </section>

    <div className="flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><div><p className="text-sm font-semibold">{config?.after_sales_hours || 24} 小时售后保障</p><p className="mt-1 text-xs leading-5 text-muted-foreground">商品无法使用或与描述不符，请在交付后及时联系并提供订单号和问题截图。</p></div></div>
    <div className="flex gap-4 px-1 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Package className="h-3.5 w-3.5" />库存 {product.supplier_delivery_type==="manual"?"可订购，付款后等待人工交付":stock}</span><span className="inline-flex items-center gap-1"><TrendingUp className="h-3.5 w-3.5" />已售 {(product.sales_count||0)+(product.initial_sales||0)}</span></div>
  </div>
}
