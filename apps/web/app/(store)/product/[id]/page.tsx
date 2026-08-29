import type { Metadata } from "next"
import { ProductDetailClient } from "./product-detail-client"

export const metadata: Metadata = { title: "商品详情" }

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <ProductDetailClient productId={id} />
}
