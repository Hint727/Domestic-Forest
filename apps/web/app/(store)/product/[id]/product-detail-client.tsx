"use client"

import { useEffect, useState } from "react"
import { Package } from "lucide-react"
import { getApiErrorMessage, paymentApi, productApi } from "@/services/api"
import { useLocale } from "@/lib/context"
import { ProductActions } from "./product-actions"
import { ProductBreadcrumb } from "./product-breadcrumb"
import { ProductDescription } from "./product-description"
import { ScrollToTop } from "./scroll-to-top"
import type { PaymentChannelItem, ProductDetail } from "@/types"

export function ProductDetailClient({ productId }: { productId: string }) {
  const { t } = useLocale()
  const [product, setProduct] = useState<ProductDetail | null>(null)
  const [channels, setChannels] = useState<PaymentChannelItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    async function loadProduct() {
      setLoading(true)
      setError("")
      try {
        const [productData, channelData] = await Promise.all([
          productApi.getDetail(productId),
          paymentApi.getChannels().catch(() => [] as PaymentChannelItem[]),
        ])
        if (!active) return
        setProduct(productData)
        setChannels(channelData)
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
    <div className="flex flex-col gap-4">
      <ProductBreadcrumb title={product.title} />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <div className="relative aspect-square overflow-hidden rounded-lg border border-border bg-muted">
            {product.cover_url ? (
              <img src={product.cover_url} alt={product.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Package className="h-20 w-20 text-muted-foreground/20" />
              </div>
            )}
          </div>
        </div>
        <div className="lg:col-span-3"><ProductActions product={product} channels={channels} /></div>
      </div>
      <ProductDescription product={product} />
      <ScrollToTop />
    </div>
  )
}
