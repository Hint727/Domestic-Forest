import type { ProductDetail } from "@/types"

export const BUY_NOW_STORAGE_KEY = "forestBuyNow"

export interface BuyNowSelection {
  product: ProductDetail
  spec_id: string | null
  quantity: number
}

export function saveBuyNowSelection(selection: BuyNowSelection) {
  sessionStorage.setItem(BUY_NOW_STORAGE_KEY, JSON.stringify(selection))
}

export function readBuyNowSelection(): BuyNowSelection | null {
  try {
    const raw = sessionStorage.getItem(BUY_NOW_STORAGE_KEY)
    if (!raw) return null
    const selection = JSON.parse(raw) as BuyNowSelection
    if (!selection?.product?.id || !Number.isInteger(selection.quantity) || selection.quantity < 1) return null
    return selection
  } catch {
    return null
  }
}

export function clearBuyNowSelection() {
  sessionStorage.removeItem(BUY_NOW_STORAGE_KEY)
}
