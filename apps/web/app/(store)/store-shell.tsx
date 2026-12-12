"use client"

import React, { useState, useEffect, useCallback } from "react"
import { usePathname } from "next/navigation"
import { Wrench, Mail, X, Info, Megaphone } from "lucide-react"
import ReactMarkdown from "react-markdown"
import { TurnstileGate } from "@/components/shared/turnstile-gate"
import { StoreHeader } from "@/components/layout/store-header"
import { RmbRateProvider } from "@/components/store/rmb-reference"
import { StoreFooter } from "@/components/layout/store-footer"
import { VisitTracker } from "@/components/store/visit-tracker"
import { SupportWidget } from "@/components/store/support-widget"
import { Modal } from "@/components/ui/modal"
import { useSiteConfig, useAuth, useLocale } from "@/lib/context"

function AnnouncementBar() {
  const { config } = useSiteConfig()

  if (!config?.announcement_enabled || !config.announcement) return null

  return (
    <div className="storefront-announcement" role="status" aria-label="网站公告">
      <div className="storefront-announcement-track">
        {[0, 1].map(copy => (
          <div key={copy} className="storefront-announcement-item" aria-hidden={copy === 1}>
            <Megaphone className="h-3.5 w-3.5 shrink-0" />
            <span>{config.announcement}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function MaintenancePage() {
  const { t } = useLocale()
  const { config } = useSiteConfig()

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4">
      <div className="flex flex-col items-center text-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-muted">
          <Wrench className="h-10 w-10 text-muted-foreground" />
        </div>
        <h1 className="mb-3 text-2xl font-bold text-foreground">{t("maintenance.title")}</h1>
        <p className="mb-6 max-w-md text-sm text-muted-foreground">
          {config?.maintenance_message || t("maintenance.description")}
        </p>
        {config?.contact_email && (
          <a
            href={`mailto:${config.contact_email}`}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Mail className="h-4 w-4" />
            {t("maintenance.contactSupport")}
          </a>
        )}
      </div>
    </div>
  )
}

function MaintenanceAdminBanner() {
  const { t } = useLocale()

  return (
    <div className="bg-amber-500/10 text-amber-700 dark:text-amber-400">
      <div className="mx-auto max-w-7xl px-4 py-1.5 text-center text-xs font-medium">
        {t("maintenance.adminBanner")}
      </div>
    </div>
  )
}

const POPUP_DISMISSED_TODAY_KEY = "popup_dismissed_today"
const getLocalDateKey = () => {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function PopupAnnouncement() {
  const { config } = useSiteConfig()
  const [open, setOpen] = useState(false)
  const [dismissToday, setDismissToday] = useState(false)
  const popupVersion = `${config?.popup_title || ""}\u0000${config?.popup_content || ""}`
  let popupHash = 0
  for (let index = 0; index < popupVersion.length; index += 1) popupHash = ((popupHash << 5) - popupHash + popupVersion.charCodeAt(index)) | 0
  const dismissalToken = `${getLocalDateKey()}:${popupHash}`

  useEffect(() => {
    if (
      config?.popup_enabled &&
      config.popup_content &&
      localStorage.getItem(POPUP_DISMISSED_TODAY_KEY) !== dismissalToken
    ) {
      setOpen(true)
    } else {
      setOpen(false)
    }
  }, [config?.popup_enabled, config?.popup_content, dismissalToken])

  const handleClose = useCallback(() => {
    setOpen(false)
    if (dismissToday) localStorage.setItem(POPUP_DISMISSED_TODAY_KEY, dismissalToken)
  }, [dismissToday, dismissalToken])

  if (!open) return null

  return (
    <Modal open={open} onClose={handleClose} className="max-w-lg">
      <div className="flex items-center justify-between border-b border-border px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Info className="h-5 w-5" /></span><div><h2 className="text-base font-bold text-foreground">{config?.popup_title||"购买前请确认商品说明"}</h2><p className="text-xs text-muted-foreground">请确认商品适用条件、库存与售后规则</p></div></div>
        <button
          type="button"
          aria-label="关闭购买说明"
          className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          onClick={handleClose}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="px-6 py-4">
        <div className="prose prose-sm max-w-none text-muted-foreground dark:prose-invert">
          <ReactMarkdown>{config!.popup_content!}</ReactMarkdown>
        </div>
      </div>
      <div className="flex flex-col-reverse gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={dismissToday} onChange={event=>setDismissToday(event.target.checked)} className="h-4 w-4 rounded border-input accent-primary"/>今日不再提示</label>
        <button
          type="button"
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          onClick={handleClose}
        >
          关闭
        </button>
      </div>
    </Modal>
  )
}

/** Routes that are always accessible even in maintenance mode */
const MAINTENANCE_EXEMPT_PATHS = ["/login", "/register"]

interface StoreShellProps {
  siteName: string
  children: React.ReactNode
}

export function StoreShell({ siteName, children }: StoreShellProps) {
  const { config, isLoading } = useSiteConfig()
  const { user, isLoggedIn, authLoaded } = useAuth()
  const pathname = usePathname()

  // 维护模式判断需要 config + auth 都就绪才能准确决策
  const configReady = !isLoading && !!config
  const isExempt = MAINTENANCE_EXEMPT_PATHS.includes(pathname)
  const isAdmin = authLoaded && isLoggedIn && user?.role === "ADMIN"
  const isMaintenance = configReady && config?.maintenance_enabled

  // Maintenance mode: block non-admin users on non-exempt pages
  // auth 未就绪时暂不渲染内容，避免管理员被误拦（auth 读 localStorage，通常 <1 帧）
  if (isMaintenance && !isExempt) {
    if (!authLoaded) return null
    if (!isAdmin) return <MaintenancePage />
  }

  return (
    <RmbRateProvider><div className="storefront-shell flex min-h-screen flex-col">
      <TurnstileGate />
      <VisitTracker />
      {isMaintenance && isAdmin && <MaintenanceAdminBanner />}
      <AnnouncementBar />
      <StoreHeader siteName={siteName} />
      <main className="storefront-main mx-auto w-full max-w-[1364px] flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      <StoreFooter />
      {pathname === "/" && <PopupAnnouncement />}
      <SupportWidget />
    </div></RmbRateProvider>
  )
}
