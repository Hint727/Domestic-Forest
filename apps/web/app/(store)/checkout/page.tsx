"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Check, Lock, Mail, Package, ShoppingBag } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { PaymentSelector } from "@/components/shared/payment-selector"
import { clearBuyNowSelection, readBuyNowSelection, type BuyNowSelection } from "@/lib/buy-now"
import { useAuth, useCart, useLocale } from "@/lib/context"
import { detectPaymentDevice, formatAmount, generateIdempotencyKey, getCurrencySymbol, isMobileDevice, validateEmail } from "@/lib/utils"
import { getApiErrorMessage, orderApi, paymentApi, rememberRecentOrder, withMockFallback } from "@/services/api"
import { mockCreateOrder, mockPaymentChannels } from "@/lib/mock-data"
import type { PaymentChannelItem } from "@/types"

export default function CheckoutPage() {
  const { t, locale } = useLocale()
  const router = useRouter()
  const { items, totalAmount, itemCount, refreshCart } = useCart()
  const { isLoggedIn } = useAuth()
  const [checkoutReady, setCheckoutReady] = useState(false)
  const [directSelection, setDirectSelection] = useState<BuyNowSelection | null>(null)
  const [isDirectMode, setIsDirectMode] = useState(false)
  const [email, setEmail] = useState("")
  const [queryName, setQueryName] = useState("")
  const [channels, setChannels] = useState<PaymentChannelItem[]>([])
  const [selectedPayment, setSelectedPayment] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const emailInputRef = useRef<HTMLInputElement>(null)
  const queryNameInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const direct = new URLSearchParams(window.location.search).get("mode") === "buy-now"
    setIsDirectMode(direct)
    if (direct) setDirectSelection(readBuyNowSelection())
    setCheckoutReady(true)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const result = await withMockFallback(() => paymentApi.getChannels(), () => mockPaymentChannels)
        if (cancelled) return
        const enabled = result.filter(channel => channel.is_enabled)
        setChannels(enabled)
        if (enabled.length) setSelectedPayment(enabled[0].channel_code)
      } catch { if (!cancelled) setChannels([]) }
    })()
    return () => { cancelled = true }
  }, [])

  const directSpec = directSelection?.product.specs?.find(spec => spec.id === directSelection.spec_id) || null
  const directUnitPrice = useMemo(() => {
    if (!directSelection) return 0
    const base = directSpec?.price ?? directSelection.product.base_price
    const rule = directSelection.product.wholesale_enabled
      ? [...(directSelection.product.wholesale_rules || [])].sort((a, b) => b.min_quantity - a.min_quantity).find(item => directSelection.quantity >= item.min_quantity)
      : undefined
    return rule?.unit_price ?? base
  }, [directSelection, directSpec])
  const displayTotal = directSelection ? directUnitPrice * directSelection.quantity : totalAmount
  const displayCount = directSelection ? directSelection.quantity : itemCount
  const displayCurrency = directSelection?.product.currency || items[0]?.currency
  const hasOrderItems = directSelection ? directSelection.quantity > 0 : items.length > 0

  const stockUnavailable = directSelection
    ? directSelection.quantity > (directSpec?.stock_available ?? directSelection.product.stock_available)
    : items.some(item => item.stock_available != null && item.quantity > item.stock_available)

  const handleConfirmOrder = async () => {
    if (!email.trim() || !validateEmail(email)) {
      toast.error(!email.trim() ? t("product.emailRequired") : t("product.emailInvalid"))
      emailInputRef.current?.focus(); return
    }
    if (!isLoggedIn && (!/^[\p{L}\p{N}_ .-]{12,32}$/u.test(queryName.trim()) || !/\p{L}/u.test(queryName) || !/\p{N}/u.test(queryName))) {
      toast.error("查询凭据需为12-32位，同时包含文字和数字")
      queryNameInputRef.current?.focus(); return
    }
    if (!selectedPayment) { toast.error(t("product.paymentMethod")); return }
    if (!hasOrderItems || stockUnavailable) return

    setSubmitting(true)
    try {
      const common = { email, query_name: isLoggedIn ? undefined : queryName.trim(), payment_method: selectedPayment, idempotency_key: generateIdempotencyKey(), device: detectPaymentDevice() }
      const result = await withMockFallback(
        () => directSelection
          ? orderApi.create({ ...common, product_id: directSelection.product.id, spec_id: directSelection.spec_id, quantity: directSelection.quantity })
          : orderApi.createFromCart(common),
        () => mockCreateOrder(email, selectedPayment)
      )
      if (directSelection) clearBuyNowSelection(); else await refreshCart()
      rememberRecentOrder(result.payment.order_id)
      toast.success(t("checkout.processingOrder"))
      const payUrlH5 = result.payment.pay_url || ""
      const qr = result.payment.qrcode_url || result.payment.payment_url || ""
      let payUrl = `/pay/${result.payment.order_id}?method=${selectedPayment}`
      if (qr) payUrl += `&qr=${encodeURIComponent(qr)}`
      if (payUrlH5) payUrl += `&payurl=${encodeURIComponent(payUrlH5)}`
      if (result.payment.wallet_address) {
        payUrl += `&wallet=${encodeURIComponent(result.payment.wallet_address)}&crypto_amount=${encodeURIComponent(result.payment.crypto_amount || "")}&chain=${encodeURIComponent(result.payment.chain || "")}`
      }
      const isWechat = ["wechat", "wxpay"].includes(selectedPayment.toLowerCase())
      if (isMobileDevice() && payUrlH5 && !selectedPayment.startsWith("usdt_") && !isWechat) {
        sessionStorage.setItem(`pay_redirected_${result.payment.order_id}`, "1")
        window.location.href = payUrlH5; return
      }
      router.push(payUrl)
    } catch (error) {
      toast.error(getApiErrorMessage(error, t))
    } finally { setSubmitting(false) }
  }

  if (!checkoutReady) return <div className="flex min-h-64 items-center justify-center"><span className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div>
  if (isDirectMode && !directSelection) return <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-10 text-center"><Package className="mx-auto mb-3 h-10 w-10 text-muted-foreground/30" /><p className="text-sm text-muted-foreground">{locale === "zh" ? "购买信息已失效，请重新选择商品。" : "Your purchase selection has expired."}</p><Link href="/" className="mt-5 inline-flex h-10 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">{locale === "zh" ? "返回商品中心" : "Back to products"}</Link></div>

  return <div className="mx-auto w-full max-w-[1300px] pb-10">
    <div className="mb-7 flex items-end justify-between gap-4"><div><h1 className="text-3xl font-black tracking-tight">{locale === "zh" ? "订单结算" : "Checkout"}</h1><p className="mt-1 text-sm text-muted-foreground">{locale === "zh" ? "确认订单信息并提交" : "Review and submit your order"}</p></div><Link href={directSelection ? "/" : "/cart"} className="hidden items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground sm:flex"><ArrowLeft className="h-4 w-4" />{locale === "zh" ? "返回" : "Back"}</Link></div>

    <div className="mb-8 flex items-center rounded-2xl border border-border bg-card px-4 py-4 shadow-sm sm:px-6"><span className="grid h-7 w-7 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">1</span><span className="ml-2 text-sm font-semibold">{locale === "zh" ? "订单结算" : "Checkout"}</span><div className="mx-3 h-px flex-1 bg-border" /><span className="grid h-7 w-7 place-items-center rounded-full border border-border text-xs text-muted-foreground">2</span><span className="ml-2 text-sm text-muted-foreground">{locale === "zh" ? "发起支付" : "Payment"}</span></div>

    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-6">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"><h2 className="mb-4 text-lg font-bold">{locale === "zh" ? "订单商品" : "Order items"}</h2><div className="space-y-3">
          {directSelection ? <OrderItem image={directSelection.product.cover_url} title={directSelection.product.title} spec={directSpec?.name} quantity={directSelection.quantity} price={directUnitPrice * directSelection.quantity} currency={directSelection.product.currency} /> : items.map(item => <OrderItem key={item.id} image={item.cover_url} title={item.product_title} spec={item.spec_name || undefined} quantity={item.quantity} price={item.subtotal} currency={item.currency} />)}
        </div></section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"><div className="mb-5 flex items-center gap-2"><Mail className="h-5 w-5 text-primary" /><h2 className="text-lg font-bold">{locale === "zh" ? "购买信息" : "Purchase information"}</h2></div><div className="grid gap-4 sm:grid-cols-2">
          <div className={isLoggedIn ? "sm:col-span-2" : ""}><label className="mb-1.5 block text-sm font-medium">{t("product.email")}</label><input ref={emailInputRef} type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder={t("product.emailPlaceholder")} className="h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring" /><p className="mt-1.5 text-xs text-muted-foreground">{t("product.emailFullHint")}</p></div>
          {!isLoggedIn && <div><label className="mb-1.5 block text-sm font-medium">查询凭据</label><input ref={queryNameInputRef} value={queryName} maxLength={32} onChange={event => setQueryName(event.target.value)} placeholder="12-32 位，同时包含文字和数字" autoComplete="off" className="h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring" /><button type="button" className="mt-2 text-xs text-primary" onClick={() => setQueryName(`Q7${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`)}>生成随机查询凭据</button><p className="mt-1.5 text-xs text-muted-foreground">请勿使用公开昵称；与邮箱一起用于跨设备查询卡密，请妥善保存。</p></div>}
        </div><div className="mt-5 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-xs leading-5 text-muted-foreground"><p className="mb-1 font-semibold text-emerald-700 dark:text-emerald-400">{locale === "zh" ? "填写说明" : "Notes"}</p><p>• {locale === "zh" ? "请填写可正常接收邮件的邮箱，付款后将用于接收发货通知。" : "Use an email address that can receive delivery notifications."}</p>{!isLoggedIn && <p>• 查询名称和邮箱是游客跨设备读取订单卡密的凭证，请妥善保存。</p>}</div></section>
      </div>

      <aside className="rounded-2xl border border-border bg-card p-5 shadow-sm lg:sticky lg:top-24 sm:p-6"><h2 className="text-lg font-bold">{locale === "zh" ? "提交订单" : "Submit order"}</h2><div className="mt-4 rounded-xl bg-muted/60 px-4 py-3 text-xs text-muted-foreground">{locale === "zh" ? "订单金额以服务端最终计算为准，活动价和阶梯价会自动应用。" : "The server will calculate the final amount and discounts."}</div><dl className="mt-5 space-y-3 text-sm"><div className="flex justify-between"><dt className="text-muted-foreground">{locale === "zh" ? "商品数量" : "Quantity"}</dt><dd>{displayCount}</dd></div><div className="flex justify-between"><dt className="text-muted-foreground">{locale === "zh" ? "订单金额" : "Subtotal"}</dt><dd>{getCurrencySymbol(displayCurrency)}{formatAmount(displayTotal, displayCurrency)}</dd></div><div className="flex items-baseline justify-between border-t border-border pt-4"><dt className="font-bold">{locale === "zh" ? "应付金额（预估）" : "Estimated total"}</dt><dd className="text-xl font-black">{getCurrencySymbol(displayCurrency)}{formatAmount(displayTotal, displayCurrency)}</dd></div></dl>
        <div className="my-5 border-t border-border" /><h3 className="mb-3 text-sm font-bold">{t("product.paymentMethod")}</h3><PaymentSelector channels={channels} selected={selectedPayment} onSelect={setSelectedPayment} />
        <div className="mt-5 flex items-start gap-2 rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground"><Lock className="mt-0.5 h-4 w-4 shrink-0" /><span>{t("checkout.securePaymentDesc")}</span></div>
        {stockUnavailable && <p role="alert"><Link href={directSelection ? `/product/${directSelection.product.id}` : "/cart"}>{locale === "zh" ? "库存不足，请返回调整商品" : "Insufficient stock. Review your selection."}</Link></p>}
        <button type="button" onClick={handleConfirmOrder} disabled={stockUnavailable || submitting || !hasOrderItems || !selectedPayment} className="scheme-glow mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-bold text-primary-foreground hover:brightness-110 disabled:opacity-50">{submitting ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Check className="h-4 w-4" />}{submitting ? t("checkout.processingOrder") : (locale === "zh" ? "提交订单并支付" : "Submit and pay")}</button>
      </aside>
    </div>
  </div>
}

function OrderItem({ image, title, spec, quantity, price, currency }: { image?: string; title: string; spec?: string; quantity: number; price: number; currency?: string }) {
  return <div className="flex items-center gap-4 rounded-xl border border-border bg-muted/30 p-4"><div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-muted">{image ? <img src={image} alt={title} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center"><ShoppingBag className="h-6 w-6 text-muted-foreground/30" /></div>}</div><div className="min-w-0 flex-1"><h3 className="line-clamp-2 text-sm font-bold text-primary">{title}</h3><p className="mt-1 text-xs text-muted-foreground">{spec ? `规格：${spec} · ` : ""}数量：{quantity}</p><p className="mt-2 text-base font-black">{getCurrencySymbol(currency)}{formatAmount(price, currency)}</p></div></div>
}
