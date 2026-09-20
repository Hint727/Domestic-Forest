"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Package } from "lucide-react"
import { getApiErrorMessage, productApi } from "@/services/api"
import { useLocale } from "@/lib/context"
import { ProductActions } from "./product-actions"
import { ProductBreadcrumb } from "./product-breadcrumb"
import { ProductDescription } from "./product-description"
import { ScrollToTop } from "./scroll-to-top"
import type { ProductDetail } from "@/types"

export function ProductDetailClient({ productId }: { productId: string }) {
  const { t } = useLocale()
  const [product, setProduct] = useState<ProductDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    async function loadProduct() {
      setLoading(true)
      setError("")
      try {
        const productData = await productApi.getDetail(productId)
        if (!active) return
        setProduct(productData)
      } catch (loadError) {
        if (active) setError(getApiErrorMessage(loadError, t))
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadProduct()
    return () => { active = false }
  }, [productId, t])

  if (loading) return <div className="py-24 text-center text-sm text-muted-foreground">正在加载商品详情…</div>

  if (!product || error) {
    return (
      <div className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-sm text-destructive">商品详情加载失败：{error || "商品不存在或已下架"}</p>
        <button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={() => window.location.reload()}>重新加载</button>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 pb-10">
      <ProductBreadcrumb title={product.title} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <div className="rounded-2xl border border-border bg-card p-3 shadow-sm lg:sticky lg:top-24">
          <div className="relative aspect-square overflow-hidden rounded-xl bg-muted">
            {product.cover_url ? (
              <img src={product.cover_url} alt={product.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Package className="h-20 w-20 text-muted-foreground/20" />
              </div>
            )}
          </div>
        </div>
        <div><ProductActions product={product} /></div>
      </div>
      <ProductDescription product={product} />
      <div className="flex justify-center py-5 sm:py-8">
        <Link href="/#product-catalog" className="inline-flex items-center gap-2 border-b border-foreground pb-1 text-sm font-medium text-foreground transition-colors hover:border-primary hover:text-primary">
          <ArrowLeft className="h-4 w-4" />
          返回商品列表
        </Link>
      </div>
      <ScrollToTop />
    </div>
  )
}
