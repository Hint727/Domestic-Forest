"use client"

import Link from "next/link"
import { Zap, Package, AlertTriangle, ShieldCheck } from "lucide-react"
import type { ProductCard as ProductCardType } from "@/types"
import { useLocale } from "@/lib/context"
import { cn, formatAmount, getCurrencySymbol } from "@/lib/utils"

interface ProductCardProps {
  product: ProductCardType
}

function getDescriptionPreview(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
}

export function ProductCard({ product }: ProductCardProps) {
  const { t } = useLocale()

  const inStock = product.stock_available > 0
  const lowStock = product.stock_available > 0 && product.stock_available <= 10

  const stockBarColor = !inStock
    ? "bg-destructive/70"
    : lowStock
      ? "bg-amber-500"
      : "bg-emerald-500"

  const productUrl = `/product/${product.id}`
  const descriptionPreview = product.description
    ? getDescriptionPreview(product.description)
    : ""

  return (
    <article aria-label={`${product.title}，${inStock ? `${t("home.stock")} ${product.stock_available}` : t("home.soldOut")}`} className={cn("storefront-product-card group/card relative flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card transition-[transform,border-color,box-shadow] duration-300 hover:border-primary/25",inStock&&"hover:-translate-y-1 hover:shadow-xl hover:shadow-black/[0.07]")}>
      {/* Image */}
      <Link
        href={productUrl}
        className="relative block aspect-[4/3.25] cursor-pointer overflow-hidden bg-muted"
      >
        {product.cover_url ? (
          <img
            src={product.cover_url || "/placeholder.svg"}
            alt={product.title}
            className="h-full w-full object-cover transition-transform duration-500 will-change-transform group-hover/card:scale-[1.035]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-muted to-muted/50">
            <Package className="h-8 w-8 text-muted-foreground/20" />
          </div>
        )}
        {!inStock&&<div className="absolute inset-0 flex items-center justify-center bg-background/45 backdrop-blur-[1px]"><span className="rounded-full bg-foreground/85 px-4 py-2 text-sm font-bold text-background">{t("home.soldOut")}</span></div>}
      </Link>

      {/* Content */}
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        {product.category_path && <p className="truncate text-[11px] font-medium text-muted-foreground">{product.category_path}</p>}
        {/* Title */}
        <Link href={productUrl}>
          <h3 className="line-clamp-2 cursor-pointer text-[15px] font-bold leading-snug tracking-[-0.01em] text-card-foreground transition-colors group-hover/card:text-primary">
            {product.title}
          </h3>
        </Link>

        {descriptionPreview && <p className="line-clamp-2 min-h-8 text-xs leading-4 text-muted-foreground">{descriptionPreview}</p>}

        {/* Tags row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {product.delivery_type !== "MANUAL" && (
              <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                <Zap className="h-3 w-3" />
                {t("home.instantDelivery")}
              </span>
            )}
            <span className="hidden items-center gap-0.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 sm:inline-flex">
              <ShieldCheck className="h-2.5 w-2.5" />24h
            </span>
            {lowStock && (
              <span className="inline-flex items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-600 dark:bg-red-900/40 dark:text-red-300">
                <AlertTriangle className="h-2.5 w-2.5" />
                {t("home.stock")} {product.stock_available}
              </span>
            )}
            {!inStock && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                {t("home.stock")} 0
              </span>
            )}
          </div>
          {((product.sales_count ?? 0) + (product.initial_sales ?? 0)) > 0 && (
            <span className="text-xs font-semibold text-muted-foreground dark:text-zinc-400">
              {(product.sales_count ?? 0) + (product.initial_sales ?? 0)}+ {t("home.sales")}
            </span>
          )}
        </div>

        {/* Price + Buy Now */}
        <div className="mt-auto flex items-end justify-between border-t border-border/40 pt-3">
          <div className="flex min-w-0 items-baseline gap-0.5">
            <span className="text-xs font-bold text-muted-foreground">
              {getCurrencySymbol(product.currency)}
            </span>
            <span className="text-xl font-black tracking-tight text-foreground">
              {formatAmount(product.base_price, product.currency)}
            </span>
            {product.has_specs && (
              <span className="ml-0.5 text-xs text-muted-foreground">
                {t("home.startFrom")}
              </span>
            )}
          </div>
          {inStock ? <Link
              href={productUrl}
              aria-label={`${t("product.buyNow")}：${product.title}`}
              className="scheme-glow inline-flex min-h-10 cursor-pointer items-center rounded-lg bg-primary px-3.5 py-2 text-sm font-bold text-primary-foreground transition-all hover:brightness-110"
            >{t("product.buyNow")}</Link>
            : <button type="button" disabled className="inline-flex min-h-10 cursor-not-allowed items-center rounded-lg bg-muted px-3.5 py-2 text-sm font-bold text-muted-foreground">{t("home.soldOut")}</button>}
        </div>
      </div>

      {/* Stock bar */}
      <div className="h-1 w-full overflow-hidden bg-muted/50">
        <div
          className={cn("h-full transition-all", stockBarColor)}
          style={{
            width: !inStock
              ? "0%"
              : `${Math.min(Math.round((product.stock_available / 50) * 100), 100)}%`,
          }}
        />
      </div>
    </article>
  )
}
