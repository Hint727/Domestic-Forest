"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  LayoutDashboard,
  Package,
  FolderTree,
  KeyRound,
  ShoppingCart,
  Users,
  CreditCard,
  Settings,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  FileSearch,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Menu,
  Sun,
  Moon,
  Globe,
  Palette,
  X,
} from "lucide-react"
import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"
import { useTheme, useLocale, useAuth, useColorScheme, useSiteConfig, COLOR_SCHEMES } from "@/lib/context"
import type { TranslationKey } from "@/lib/i18n"

const navGroups: { titleZh: string; titleEn: string; items: { labelKey: TranslationKey; href: string; icon: typeof LayoutDashboard }[] }[] = [
  { titleZh: "运营", titleEn: "Operations", items: [
    { labelKey: "admin.dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
    { labelKey: "admin.orders", href: "/admin/orders", icon: ShoppingCart },
    { labelKey: "admin.risk", href: "/admin/risk", icon: ShieldAlert },
    { labelKey: "admin.txidReview", href: "/admin/txid-reviews", icon: FileSearch },
  ] },
  { titleZh: "商品", titleEn: "Catalog", items: [
    { labelKey: "admin.categories", href: "/admin/categories", icon: FolderTree },
    { labelKey: "admin.products", href: "/admin/products", icon: Package },
    { labelKey: "admin.cardKeys", href: "/admin/card-keys", icon: KeyRound },
  ] },
  { titleZh: "客户与收款", titleEn: "Customers & Billing", items: [
    { labelKey: "admin.users", href: "/admin/users", icon: Users },
    { labelKey: "admin.payment", href: "/admin/payment-channels", icon: CreditCard },
  ] },
  { titleZh: "系统", titleEn: "System", items: [
    { labelKey: "admin.siteConfig", href: "/admin/site-config", icon: Settings },
    { labelKey: "admin.security", href: "/admin/security", icon: ShieldCheck },
    { labelKey: "admin.logs", href: "/admin/operation-logs", icon: ScrollText },
  ] },
]

interface AdminSidebarProps {
  collapsed: boolean
  onCollapsedChange: (collapsed: boolean) => void
}

export function AdminSidebar({ collapsed, onCollapsedChange }: AdminSidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [colorPickerOpen, setColorPickerOpen] = useState(false)

  const { setTheme, resolvedTheme } = useTheme()
  const { locale, setLocale, t } = useLocale()
  const { logout, user } = useAuth()
  const { colorScheme, setColorScheme } = useColorScheme()
  const { config: siteConfig } = useSiteConfig()

  const toggleTheme = () => setTheme(resolvedTheme === "dark" ? "light" : "dark")
  const toggleLocale = () => setLocale(locale === "zh" ? "en" : "zh")

  const handleLogout = () => {
    logout()
    router.push("/")
  }

  useEffect(() => setMobileOpen(false), [pathname])

  const showLabels = !collapsed || mobileOpen

  return (
    <>
      {/* Mobile overlay */}
      {!mobileOpen && <div className="fixed left-4 top-4 z-50 md:hidden">
        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-md hover:text-foreground"
          onClick={() => setMobileOpen(true)}
          aria-label="Toggle menu"
        >
          <Menu className="h-5 w-5" />
        </button>
      </div>}

      {mobileOpen && <button type="button" className="fixed inset-0 z-40 bg-foreground/25 backdrop-blur-[2px] md:hidden" onClick={() => setMobileOpen(false)} aria-label="Close menu overlay" />}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-[4px_0_24px_rgba(0,0,0,0.03)] transition-all duration-200",
          collapsed ? "md:w-[76px]" : "md:w-[248px]",
          "w-[272px] max-md:-translate-x-full md:translate-x-0",
          mobileOpen && "max-md:translate-x-0 max-md:shadow-2xl"
        )}
      >
        {/* Logo area */}
        <div className="flex h-[68px] items-center justify-between border-b border-sidebar-border px-3.5">
          {showLabels && (
            <a href="/" className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-background/70 px-2 py-1.5 shadow-sm" title={t("admin.backToSite")}>
              {siteConfig?.logo_url ? (
                <img src={siteConfig.logo_url} alt={siteConfig?.site_name || ""} className="h-7 w-7 shrink-0 rounded-lg object-contain" />
              ) : (
                <Package className="h-6 w-6 text-primary" />
              )}
              <span className="truncate text-sm font-black tracking-tight text-foreground">{siteConfig?.site_name}</span>
              <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold text-primary">ADMIN</span>
            </a>
          )}
          <button
            type="button"
            className={cn(
              "hidden rounded-lg p-2 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground md:inline-flex",
              collapsed && "mx-auto"
            )}
            onClick={() => onCollapsedChange(!collapsed)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <ChevronLeft
              className={cn("h-4 w-4 transition-transform", collapsed && "rotate-180")}
            />
          </button>
          <button type="button" onClick={() => setMobileOpen(false)} className="rounded-lg p-2 text-muted-foreground hover:bg-sidebar-accent md:hidden" aria-label="Close menu"><X className="h-4 w-4" /></button>
        </div>

        {/* Nav items */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4">
          <div className="space-y-3.5">
          {navGroups.map(group=>({...group,items:group.items.filter(item=>user?.is_super_admin || !["/admin/users","/admin/payment-channels","/admin/site-config","/admin/txid-reviews","/admin/risk","/admin/card-keys"].includes(item.href))})).filter(group=>group.items.length).map((group) => <section key={group.titleEn}>
            {showLabels ? <div className="mb-1.5 flex items-center gap-2 px-2.5"><p className="shrink-0 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground/65">{locale === "zh" ? group.titleZh : group.titleEn}</p><span className="h-px flex-1 bg-sidebar-border/70" /></div> : <div className="mx-2 mb-2 border-t border-sidebar-border" />}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(item.href + "/")
              const label = t(item.labelKey)
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={cn(
                      "group relative flex min-h-11 items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm transition-all duration-200",
                      isActive
                        ? "bg-primary/[0.09] font-semibold text-primary shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.14),0_4px_12px_hsl(var(--primary)/0.06)]"
                        : "font-medium text-muted-foreground hover:bg-sidebar-accent/80 hover:text-foreground",
                      !showLabels && "justify-center px-2"
                    )}
                    title={collapsed ? label : undefined}
                  >
                    <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-all duration-200", isActive ? "bg-primary text-primary-foreground shadow-sm" : "bg-muted/70 text-muted-foreground group-hover:bg-background group-hover:text-foreground group-hover:shadow-sm")}><item.icon className="h-[17px] w-[17px]" /></span>
                    {showLabels && <><span className="min-w-0 flex-1 truncate">{label}</span><ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-all", isActive ? "translate-x-0 opacity-70" : "-translate-x-1 opacity-0 group-hover:translate-x-0 group-hover:opacity-50")} /></>}
                  </Link>
                </li>
              )
            })}
          </ul></section>)}
          </div>
        </nav>

        {/* Bottom section */}
        <div className="border-t border-border p-2">
          {showLabels && (
            <div className="mb-2 rounded-xl border border-border/70 bg-background/55 p-2">
              <div className="mb-2 flex min-w-0 items-center gap-2 px-1"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-black text-primary">{user?.username?.slice(0, 1).toUpperCase() || "A"}</span><div className="min-w-0"><p className="truncate text-xs font-semibold text-foreground">{user?.username || "Admin"}</p><p className="truncate text-[10px] text-muted-foreground">{user?.email}</p></div></div>
              <div className="flex items-center gap-1 border-t border-border/60 pt-1.5">
              {/* Theme Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                title={resolvedTheme === "dark" ? t("admin.switchToLight") : t("admin.switchToDark")}
              >
                <Sun className="h-4 w-4 dark:hidden" />
                <Moon className="h-4 w-4 hidden dark:block" />
              </button>

              {/* Language Toggle */}
              <button
                type="button"
                onClick={toggleLocale}
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                title={locale === "zh" ? t("admin.switchToEnglish") : t("admin.switchToChinese")}
              >
                <Globe className="h-4 w-4" />
              </button>

              {/* Color Scheme Picker */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setColorPickerOpen(!colorPickerOpen)}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                  title={t("admin.colorTheme")}
                >
                  <Palette className="h-4 w-4" />
                </button>

                {colorPickerOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setColorPickerOpen(false)}
                    />
                    <div className="absolute bottom-full left-0 mb-2 z-20 rounded-lg border border-border bg-popover p-2 shadow-lg">
                      <div className="flex gap-1.5">
                        {COLOR_SCHEMES.map((scheme) => (
                          <button
                            key={scheme.key}
                            type="button"
                            className={cn(
                              "h-7 w-7 rounded-md border-2 transition-all hover:scale-110",
                              colorScheme === scheme.key
                                ? "border-foreground ring-2 ring-ring ring-offset-2 ring-offset-background"
                                : "border-transparent"
                            )}
                            style={{ backgroundColor: scheme.color }}
                            onClick={() => {
                              setColorScheme(scheme.key)
                              setColorPickerOpen(false)
                            }}
                            title={scheme.label}
                          />
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className={cn(
              "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors",
              !showLabels && "justify-center px-2"
            )}
          >
            <LogOut className="h-4.5 w-4.5 shrink-0" />
            {showLabels && <span>{t("admin.logout")}</span>}
          </button>
        </div>
      </aside>
    </>
  )
}
