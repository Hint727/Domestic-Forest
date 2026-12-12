"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Eye, EyeOff, UserPlus, RefreshCw, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { useLocale } from "@/lib/context"
import { authApi, withMockFallback, getApiErrorMessage, setTurnstileHeaders } from "@/services/api"
import { Turnstile, useTurnstile } from "@/components/shared/turnstile"

export default function RegisterPage() {
  const { t } = useLocale()
  const router = useRouter()

  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    captcha: "",
  })
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [captchaId, setCaptchaId] = useState("")
  const [captchaImage, setCaptchaImage] = useState("")
  const [captchaLoading, setCaptchaLoading] = useState(false)
  const { turnstileToken, setTurnstileToken, handleTurnstileReset, handleTurnstileError, turnstileVersion } = useTurnstile()

  const fetchCaptcha = useCallback(async () => {
    setCaptchaLoading(true)
    try {
      const result = await authApi.getCaptcha()
      setCaptchaId(result.captcha_id)
      setCaptchaImage(result.captcha_image)
      setForm((prev) => ({ ...prev, captcha: "" }))
    } catch (error) {
      setCaptchaId("")
      setCaptchaImage("")
      toast.error(error instanceof Error && error.message ? error.message : "验证码加载失败，请点击重试")
    } finally {
      setCaptchaLoading(false)
    }
  }, [])

  // Fetch captcha on mount
  useEffect(() => {
    fetchCaptcha()
  }, [fetchCaptcha])

  const update = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.username.trim() || !form.email.trim() || !form.password.trim() || !form.captcha.trim()) {
      return
    }

    if (isLoading || captchaLoading) return
    if (!/^[A-Za-z0-9_]{3,32}$/.test(form.username.trim())) {
      toast.error("用户名需为 3–32 位英文字母、数字或下划线")
      return
    }
    if (form.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      toast.error("请输入有效的邮箱地址")
      return
    }
    if (form.password.length < 8 || form.password.length > 128) {
      toast.error("密码长度需为 8–128 位")
      return
    }
    if (!captchaId) {
      toast.error("验证码尚未加载，请刷新后重试")
      return
    }
    setIsLoading(true)
    try {
      setTurnstileHeaders(turnstileToken,"register")
      await withMockFallback(
        () => authApi.register({
          username: form.username.trim(),
          password: form.password,
          email: form.email.trim(),
          captcha_id: captchaId,
          captcha: form.captcha.trim(),
        }),
        () => {
          const { mockRegister } = require("@/lib/mock-data")
          return mockRegister()
        }
      )
      toast.success(t("auth.registerSuccess"))
      router.push("/login")
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, t))
      // Refresh captcha after failed attempt
      fetchCaptcha()
      setForm((prev) => ({ ...prev, captcha: "" }))
      handleTurnstileReset()
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="storefront-auth-shell">
      <div className="storefront-auth-card">
          <div className="mb-7 text-center">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Sparkles className="h-6 w-6" /></span>
            <h1 className="text-2xl font-bold tracking-tight text-card-foreground">{t("auth.register")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">创建账户，获得更完整的购买与订单管理体验</p>
          </div>

          <form onSubmit={handleRegister} className="flex flex-col gap-4">
            {/* Username */}
            <div>
              <label htmlFor="reg-username" className="mb-1.5 block text-sm font-medium text-foreground">
                {t("auth.username")}
              </label>
              <input
                id="reg-username"
                minLength={3}
                maxLength={32}
                pattern="[A-Za-z0-9_]{3,32}"
                title="3–32 位英文字母、数字或下划线"
                type="text"
                value={form.username}
                onChange={(e) => update("username", e.target.value)}
                autoComplete="username"
                className="h-12 w-full rounded-xl border border-input bg-background px-4 text-sm text-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15"
                required
              />
            </div>

            <p className="-mt-2 text-xs text-muted-foreground">用户名为 3–32 位英文字母、数字或下划线</p>

            {/* Email */}
            <div>
              <label htmlFor="reg-email" className="mb-1.5 block text-sm font-medium text-foreground">
                {t("auth.email")}
              </label>
              <input
                id="reg-email"
                maxLength={254}
                type="email"
                value={form.email}
                onChange={(e) => update("email", e.target.value)}
                autoComplete="email"
                className="h-12 w-full rounded-xl border border-input bg-background px-4 text-sm text-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15"
                required
              />
            </div>

            {/* Password */}
            <div>
              <label htmlFor="reg-password" className="mb-1.5 block text-sm font-medium text-foreground">
                {t("auth.password")}
              </label>
              <div className="relative">
                <input
                  id="reg-password"
                  minLength={8}
                  maxLength={128}
                  type={showPassword ? "text" : "password"}
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  autoComplete="new-password"
                  className="h-12 w-full rounded-xl border border-input bg-background px-4 pr-11 text-sm text-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <p className="-mt-2 text-xs text-muted-foreground">密码长度为 8–128 位</p>

            {/* Image Captcha */}
            <div>
              <label htmlFor="reg-captcha" className="mb-1.5 block text-sm font-medium text-foreground">
                {t("auth.imageCode")}
              </label>
              <div className="flex gap-2">
                <input
                  id="reg-captcha"
                  type="text"
                  value={form.captcha}
                  onChange={(e) => update("captcha", e.target.value.toUpperCase())}
                  maxLength={6}
                  placeholder="请输入验证码"
                  className="h-12 min-w-0 flex-1 rounded-xl border border-input bg-background px-4 text-sm uppercase tracking-wider text-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15"
                  required
                />
                <div
                  className="relative flex h-12 w-28 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-border bg-muted"
                  onClick={() => { if (!captchaLoading) void fetchCaptcha() }}
                  title={t("auth.clickToRefresh")}
                >
                  {captchaLoading ? (
                    <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : captchaImage ? (
                    <img src={captchaImage} alt="captcha" className="h-full w-full object-contain" />
                  ) : (
                    <span className="select-none text-lg font-bold tracking-wider text-foreground/60">
                      ----
                    </span>
                  )}
                  <RefreshCw className="absolute right-1 top-1 h-3 w-3 text-muted-foreground" />
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("auth.clickToRefresh")}
              </p>
            </div>

            <Turnstile scene="register" resetKey={turnstileVersion} onSuccess={setTurnstileToken} onError={handleTurnstileError} className="mb-1" />

            {/* Submit */}
            <button
              type="submit"
              disabled={isLoading || captchaLoading || !captchaId}
              className="scheme-glow inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
            >
              {isLoading ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              {t("auth.register")}
            </button>
          </form>

          <p className="mt-5 border-t border-border/60 pt-5 text-center text-sm text-muted-foreground">
            {t("auth.hasAccount")}{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              {t("auth.goLogin")}
            </Link>
          </p>
      </div>
    </div>
  )
}
