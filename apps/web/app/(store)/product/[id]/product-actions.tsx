"use client"

import { useState, useMemo, useRef } from "react"
import { useRouter } from "next/navigation"
import { Zap, Minus, Plus, ShoppingCart, Package, TrendingUp, ShieldCheck, BadgePercent } from "lucide-react"
import { toast } from "sonner"
import { useLocale, useAuth, useCart, useSiteConfig } from "@/lib/context"
import { orderApi, withMockFallback, getApiErrorMessage, setTurnstileHeaders, rememberRecentOrder } from "@/services/api"
import { mockCreateOrder } from "@/lib/mock-data"
import { Turnstile, useTurnstile } from "@/components/shared/turnstile"
import { cn, validateEmail, generateIdempotencyKey, formatAmount, getCurrencySymbol, detectPaymentDevice, isMobileDevice } from "@/lib/utils"
import { PaymentSelector } from "@/components/shared/payment-selector"
import type { ProductDetail, ProductSpec, PaymentChannelItem } from "@/types"

interface ProductActionsProps {
  product: ProductDetail
  channels: PaymentChannelItem[]
}
const ATTRIBUTE_LABELS: Record<string,string> = { region:"地区",account_age:"注册年份/号龄",followers:"粉丝区间",email_type:"邮箱类型",email_access:"邮箱可登录",phone_verified:"手机验证",two_factor:"2FA",login_format:"登录格式",protocol:"代理协议",proxy_type:"代理类型",dedicated:"独享/共享",traffic:"流量",duration:"有效期",subscription_plan:"订阅套餐" }

export function ProductActions({ product, channels }: ProductActionsProps) {
  const { t } = useLocale()
  const { isLoggedIn } = useAuth()
  const { addItem } = useCart()
  const { config } = useSiteConfig()
  const router = useRouter()
  const emailInputRef = useRef<HTMLInputElement>(null)
  const queryNameInputRef = useRef<HTMLInputElement>(null)

  const enabledChannels = useMemo(() => channels.filter(c => c.is_enabled), [channels])

  const [selectedSpec, setSelectedSpec] = useState<ProductSpec | null>(
    product.specs?.[0] || null
  )
  const [quantity, setQuantity] = useState(1)
  const [email, setEmail] = useState("")
  const [queryName, setQueryName] = useState("")
  const [emailError, setEmailError] = useState("")
  const [selectedPayment, setSelectedPayment] = useState(
    enabledChannels.length > 0 ? enabledChannels[0].channel_code : ""
  )
  const [submitting, setSubmitting] = useState(false)
  const { turnstileToken, setTurnstileToken, handleTurnstileReset } = useTurnstile()

  const baseUnitPrice = selectedSpec ? selectedSpec.price : product.base_price
  const wholesaleRules = useMemo(
    () => product.wholesale_enabled ? [...(product.wholesale_rules || [])].sort((a, b) => a.min_quantity - b.min_quantity) : [],
    [product.wholesale_enabled, product.wholesale_rules]
  )
  const activeWholesaleRule = [...wholesaleRules].reverse().find(rule => quantity >= rule.min_quantity)
  const effectiveUnitPrice = activeWholesaleRule?.unit_price ?? baseUnitPrice
  const totalPrice = effectiveUnitPrice * quantity
  const currentStock = selectedSpec?.stock_available ?? product.stock_available ?? 0
  const isOutOfStock = currentStock === 0
  const deliveryType = product.delivery_type === "MANUAL" ? "manual" : "auto"

  const handleEmailChange = (value: string) => {
    setEmail(value)
    if (value && !validateEmail(value)) {
      setEmailError(t("product.emailInvalid"))
    } else {
      setEmailError("")
    }
  }

  const handleBuyNow = async () => {
    if (!email.trim()) {
      toast.error(t("product.emailRequired"))
      emailInputRef.current?.focus()
      emailInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
      return
    }
    if (!validateEmail(email)) {
      toast.error(t("product.emailInvalid"))
      emailInputRef.current?.focus()
      return
    }
    if (!isLoggedIn && !/^[\p{L}\p{N}_ .-]{4,32}$/u.test(queryName.trim())) {
      toast.error("请输入 4-32 位查询名称")
      queryNameInputRef.current?.focus()
      return
    }
    if (!selectedPayment) {
      toast.error(t("product.paymentMethod"))
      return
    }
    if (product.specs.length > 0 && !selectedSpec) return
    if (isOutOfStock) {
      toast.error(t("product.outOfStock"))
      return
    }

    setSubmitting(true)
    try {
      setTurnstileHeaders(turnstileToken)
      const device = detectPaymentDevice()
      const result = await withMockFallback(
        () => orderApi.create({
          product_id: product.id,
          spec_id: selectedSpec?.id ?? null,
          quantity,
          email,
          query_name: isLoggedIn ? undefined : queryName.trim(),
          payment_method: selectedPayment,
          idempotency_key: generateIdempotencyKey(),
          device,
        }),
        () => mockCreateOrder(email, selectedPayment)
      )
      toast.success(t("checkout.processingOrder"))
      rememberRecentOrder(result.payment.order_id)
      const payUrlH5 = result.payment.pay_url || ""
      const qr = result.payment.qrcode_url || result.payment.payment_url || ""
      let payUrl = `/pay/${result.payment.order_id}?method=${selectedPayment}`
      if (qr) payUrl += `&qr=${encodeURIComponent(qr)}`
      if (payUrlH5) payUrl += `&payurl=${encodeURIComponent(payUrlH5)}`
      // USDT 支付额外参数
      if (result.payment.wallet_address) {
        payUrl += `&wallet=${encodeURIComponent(result.payment.wallet_address)}`
        payUrl += `&crypto_amount=${encodeURIComponent(result.payment.crypto_amount || "")}`
        payUrl += `&chain=${encodeURIComponent(result.payment.chain || "")}`
      }
      // 移动端非 USDT 非微信：直接跳转网关支付页，避免中间经过 pay 页面的延迟
      // 导致支付宝 H5 session token 过期（"会话超时"）
      // 微信支付的 jspay 走 JSAPI（需微信浏览器），普通浏览器不能跳转，只能到 pay 页展示二维码
      const isWechat = ["wechat", "wxpay"].includes(selectedPayment.toLowerCase())
      if (isMobileDevice() && payUrlH5 && !selectedPayment.startsWith("usdt_") && !isWechat) {
        sessionStorage.setItem(`pay_redirected_${result.payment.order_id}`, "1")
        window.location.href = payUrlH5
        return
      }
      router.push(payUrl)
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t))
      handleTurnstileReset()
    } finally {
      setSubmitting(false)
    }
  }

  const handleAddToCart = async () => {
    if (product.specs.length > 0 && !selectedSpec) return
    if (isOutOfStock) {
      toast.error(t("product.outOfStock"))
      return
    }
    try {
      await addItem({
        product_id: product.id,
        spec_id: selectedSpec?.id ?? null,
        quantity,
      })
      toast.success(t("product.addToCart"), {
        className: "forest-cart-success-toast",
        closeButton: false,
        duration: 2200,
      })
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t))
    }
  }

  return (
    <div className="lg:sticky lg:top-4 flex flex-col gap-4">
      {/* Title */}
      <div>
        <h1 className="text-xl font-bold text-foreground">
          {product.title}
        </h1>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div>
          <p className="text-sm font-semibold text-foreground">{config?.after_sales_hours || 24} 小时售后保障</p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">商品无法使用或与描述不符，请在交付后及时联系并提供订单号和问题截图。</p>
        </div>
      </div>

      {/* Price + Specs + Stock */}
      <div className="rounded-lg border border-border p-4 space-y-4">
        {/* Price row + delivery status */}
        <div className="flex flex-wrap items-baseline justify-between gap-y-2">
          <div className="flex items-baseline gap-3">
            <div className="flex items-baseline gap-0.5">
              <span className="text-lg font-extrabold text-primary">{getCurrencySymbol(product.currency)}</span>
              <span className="text-2xl font-extrabold text-primary">
                {formatAmount(effectiveUnitPrice, product.currency)}
              </span>
              {activeWholesaleRule && (
                <span className="ml-2 text-sm font-medium text-muted-foreground line-through">
                  {getCurrencySymbol(product.currency)}{formatAmount(baseUnitPrice, product.currency)}
                </span>
              )}
            </div>
          </div>

          {/* Delivery status indicator */}
          <div className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1",
            deliveryType === "auto"
              ? "border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-900/20"
              : "border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20"
          )}>
            <span className={cn(
              "relative inline-flex h-2 w-2 rounded-full",
              deliveryType === "auto" ? "bg-emerald-500" : "bg-amber-400"
            )}>
              {deliveryType === "auto" && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              )}
            </span>
            <span className={cn(
              "text-xs font-semibold",
              deliveryType === "auto"
                ? "text-emerald-700 dark:text-emerald-300"
                : "text-amber-600 dark:text-amber-300"
            )}>
              {deliveryType === "auto" ? t("product.deliveryAuto") : t("product.deliveryManual")}
            </span>
          </div>
        </div>

        {/* Stock + Sales */}
        <div className="flex items-center gap-4 text-sm">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Package className="h-3.5 w-3.5" />
            {t("product.stock")} {selectedSpec?.stock_available ?? product.stock_available}
          </span>
          {((product.sales_count ?? 0) + (product.initial_sales ?? 0)) > 0 && (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <TrendingUp className="h-3.5 w-3.5" />
              {t("product.sold")} {(product.sales_count ?? 0) + (product.initial_sales ?? 0)}
            </span>
          )}
        </div>

        {wholesaleRules.length > 0 && (
          <div className="border-t border-border/60 pt-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><BadgePercent className="h-4 w-4 text-primary" />量大从优</span>
              {activeWholesaleRule && <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">已享受 {activeWholesaleRule.min_quantity} 件档优惠</span>}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {wholesaleRules.map(rule => {
                const active = activeWholesaleRule?.min_quantity === rule.min_quantity
                const reachable = rule.min_quantity <= currentStock
                return (
                  <button
                    type="button"
                    key={rule.min_quantity}
                    disabled={!reachable}
                    title={reachable ? `点击将数量设为 ${rule.min_quantity} 件` : "当前库存不足以达到此优惠"}
                    onClick={() => setQuantity(rule.min_quantity)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-center transition-colors",
                      active ? "border-primary bg-primary/10 text-primary" : "border-border bg-background hover:border-primary/40",
                      !reachable && "cursor-not-allowed opacity-45"
                    )}
                  >
                    <span className="block text-base font-bold">{getCurrencySymbol(product.currency)}{formatAmount(rule.unit_price, product.currency)}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">从 {rule.min_quantity} 件起</span>
                  </button>
                )
              })}
            </div>
            {(() => {
              const nextRule = wholesaleRules.find(rule => rule.min_quantity > quantity && rule.min_quantity <= currentStock)
              return nextRule ? <p className="mt-2 text-xs text-muted-foreground">再买 {nextRule.min_quantity - quantity} 件，单价降至 {getCurrencySymbol(product.currency)}{formatAmount(nextRule.unit_price, product.currency)}</p> : null
            })()}
          </div>
        )}

        {product.attributes && product.attributes.length > 0 && (
          <div className="grid grid-cols-2 gap-2 border-t border-border/60 pt-3 sm:grid-cols-3">
            {product.attributes.map(attribute => (
              <div key={attribute.key} className="rounded-md bg-muted/50 px-2.5 py-2">
                <p className="text-[11px] text-muted-foreground">{ATTRIBUTE_LABELS[attribute.key] || attribute.key}</p>
                <p className="mt-0.5 truncate text-xs font-medium text-foreground" title={attribute.value}>{attribute.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Spec selection */}
        {product.specs && product.specs.length > 1 && (
          <div>
            <label className="mb-2 block text-sm font-medium text-foreground">
              {t("product.selectSpec")}
            </label>
            <div className="flex flex-wrap gap-2">
              {product.specs.map((spec) => (
                <button
                  key={spec.id}
                  onClick={() => {
                    setSelectedSpec(spec)
                    setQuantity(1)
                  }}
                  className={cn(
                    "rounded-md border px-3 py-1.5 text-sm font-medium transition-colors",
                    selectedSpec?.id === spec.id
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-foreground hover:border-primary/30"
                  )}
                  disabled={spec.stock_available === 0}
                >
                  {spec.name}
                  {spec.stock_available === 0 && (
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({t("product.outOfStock")})
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Action area */}
      <div className="rounded-lg border border-border p-4 space-y-4">
        {/* Quantity */}
        <div>
          <label className="mb-2 block text-sm font-medium text-foreground">
            {t("product.quantity")}
          </label>
          <div className="inline-flex items-center rounded-md border border-border">
            <button
              onClick={() => setQuantity(Math.max(1, quantity - 1))}
              className="inline-flex h-9 w-9 items-center justify-center text-muted-foreground transition-colors hover:bg-accent"
              disabled={quantity <= 1}
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              type="number"
              min={1}
              max={currentStock || 1}
              value={quantity}
              onChange={(e) => {
                const v = parseInt(e.target.value) || 1
                setQuantity(Math.min(v, currentStock || 1))
              }}
              className="h-9 w-16 border-x border-border bg-background text-center text-sm text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <button
              onClick={() => setQuantity(Math.min(quantity + 1, currentStock || 1))}
              className="inline-flex h-9 w-9 items-center justify-center text-muted-foreground transition-colors hover:bg-accent"
              disabled={quantity >= currentStock}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Email input */}
        <div>
          <label className="mb-1.5 block text-sm font-medium text-foreground">
            {t("product.email")}
          </label>
          <input
            ref={emailInputRef}
            type="email"
            placeholder={t("product.emailPlaceholder")}
            value={email}
            onChange={(e) => handleEmailChange(e.target.value)}
            className={cn(
              "h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring",
              emailError ? "border-destructive" : "border-input"
            )}
          />
          <div className="mt-1.5">
            <p className="text-xs text-muted-foreground">
              {t("product.emailFullHint")}
            </p>
            {emailError && (
              <p className="mt-1 text-xs text-destructive">{emailError}</p>
            )}
          </div>
        </div>

        {!isLoggedIn && <div>
          <label className="mb-1.5 block text-sm font-medium text-foreground">查询名称</label>
          <input
            ref={queryNameInputRef}
            type="text"
            maxLength={32}
            placeholder="例如：我的 Twitter 订单"
            value={queryName}
            onChange={(e) => setQueryName(e.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <p className="mt-1.5 text-xs text-muted-foreground">请妥善保管查询名称；它将与邮箱一起用于跨设备读取订单卡密。</p>
        </div>}

        {/* Payment method */}
        <div>
          <label className="mb-2 block text-sm font-medium text-foreground">
            {t("product.paymentMethod")}
          </label>
          <PaymentSelector
            channels={enabledChannels}
            selected={selectedPayment}
            onSelect={setSelectedPayment}
          />
        </div>

        {/* Total */}
        <div className="flex items-baseline justify-between border-t border-border pt-4">
          <span className="text-sm text-muted-foreground">{t("product.totalPrice")}</span>
          <div className="flex items-baseline gap-0.5">
            <span className="text-lg font-bold text-primary">{getCurrencySymbol(product.currency)}</span>
            <span className="text-2xl font-bold text-primary">
              {formatAmount(totalPrice, product.currency)}
            </span>
          </div>
        </div>

        <Turnstile onSuccess={setTurnstileToken} onError={handleTurnstileReset} className="mb-3" />

        {/* Action Buttons */}
        <div className="flex gap-3">
          <button
            onClick={handleBuyNow}
            disabled={submitting || isOutOfStock}
            className="scheme-glow inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground transition-all hover:brightness-110 disabled:pointer-events-none disabled:opacity-50"
          >
            {submitting ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
            ) : (
              <Zap className="h-4 w-4" />
            )}
            {isOutOfStock ? t("product.outOfStock") : t("product.buyNow")}
          </button>
          <button
            onClick={handleAddToCart}
            disabled={isOutOfStock}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-border bg-transparent px-5 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
          >
            <ShoppingCart className="h-4 w-4" />
            {t("product.addToCart")}
          </button>
        </div>
      </div>
    </div>
  )
}
