"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Eye, EyeOff, LogIn, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { useLocale, useAuth, useCart } from "@/lib/context"
import { ApiError, setToken, authApi, withMockFallback, getApiErrorMessage, setTurnstileHeaders } from "@/services/api"
import { mockLogin } from "@/lib/mock-data"
import { Turnstile, useTurnstile } from "@/components/shared/turnstile"

export default function LoginPage() {
  const { t, locale } = useLocale()
  const { setUser } = useAuth()
  const { refreshCart } = useCart()
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirectTo = searchParams.get("redirect")

  const [account, setAccount] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [mfaRequired, setMfaRequired] = useState(false)
  const [mfaCode, setMfaCode] = useState("")
  const { turnstileToken, setTurnstileToken, handleTurnstileReset, handleTurnstileError, turnstileVersion } = useTurnstile()

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!account.trim() || !password.trim()) return

    setIsLoading(true)
    try {
      setTurnstileHeaders(turnstileToken,"login")
      const result = await withMockFallback(
        () => authApi.login({ account: account.trim(), password, mfa_code: mfaRequired ? mfaCode.trim() : undefined }),
        () => mockLogin()
      )

      setToken(result.token)
      setUser(result.user)

      if (rememberMe) {
        localStorage.setItem("rememberMe", "true")
      } else {
        localStorage.removeItem("rememberMe")
      }

      // Refresh cart after login (merges session cart)
      await refreshCart()

      toast.success(t("auth.loginSuccess"), { className: "forest-cart-success-toast", closeButton: false, duration: 2200 })
      router.push(redirectTo || "/")
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 20006) {
        setMfaRequired(true)
        toast.info("请输入身份验证器中的 6 位验证码，或使用恢复码")
        return
      }
      toast.error(getApiErrorMessage(err, t))
      handleTurnstileReset()
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="storefront-auth-shell">
      <div className="storefront-auth-card">
          <div className="mb-7 text-center">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ShieldCheck className="h-6 w-6" /></span>
            <h1 className="text-2xl font-bold tracking-tight text-card-foreground">{t("auth.login")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">登录后管理订单、查看购买记录和账户信息</p>
          </div>

          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            {/* Username or Email */}
            <div>
              <label
                htmlFor="account"
                className="mb-1.5 block text-sm font-medium text-foreground"
              >
                {t("auth.usernameOrEmail")}
              </label>
              <input
                id="account"
                type="text"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                autoComplete="username email"
                className="h-12 w-full rounded-xl border border-input bg-background px-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15"
                required
              />
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-sm font-medium text-foreground"
              >
                {t("auth.password")}
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="h-12 w-full rounded-xl border border-input bg-background px-4 pr-11 text-sm text-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {mfaRequired && (
              <div>
                <label htmlFor="mfaCode" className="mb-1.5 block text-sm font-medium text-foreground">两步验证码</label>
                <input id="mfaCode" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} autoComplete="one-time-code" inputMode="numeric" className="h-12 w-full rounded-xl border border-input bg-background px-4 font-mono text-sm tracking-widest text-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15" required />
                <p className="mt-1 text-xs text-muted-foreground">可输入 6 位动态验证码或一次性恢复码</p>
              </div>
            )}

            {/* Remember Me */}
            <div className="flex items-center">
              <input
                id="rememberMe"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring focus:ring-offset-0"
              />
              <label
                htmlFor="rememberMe"
                className="ml-2 text-sm text-muted-foreground cursor-pointer select-none"
              >
                {t("auth.rememberMe")}
              </label>
            </div>

            <Turnstile scene="login" resetKey={turnstileVersion} onSuccess={setTurnstileToken} onError={handleTurnstileError} className="mb-1" />

            {/* Submit */}
            <button
              type="submit"
              disabled={isLoading}
              className="scheme-glow inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
            >
              {isLoading ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
              ) : (
                <LogIn className="h-4 w-4" />
              )}
              {t("auth.login")}
            </button>
          </form>
          <Link href="/" className="mx-auto mt-4 flex min-h-10 w-fit items-center justify-center rounded-md px-4 text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {locale === "zh" ? "游客浏览" : "Browse as guest"}
          </Link>

          <p className="mt-5 border-t border-border/60 pt-5 text-center text-sm text-muted-foreground">
            {t("auth.noAccount")}{" "}
            <Link href="/register" className="font-medium text-primary hover:underline">
              {t("auth.goRegister")}
            </Link>
          </p>
      </div>
    </div>
  )
}
