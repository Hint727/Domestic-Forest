"use client"

import { useCallback, useRef, useState, useEffect } from "react"
import { usePathname } from "next/navigation"
import Link from "next/link"
import { ShoppingCart, User, LogIn, Menu, X, Globe, Moon, Sun, Package, Search, Settings, ChevronDown, SlidersHorizontal, LogOut, Palette, House, LayoutGrid, ClipboardList } from "lucide-react"
import { useAuth, useLocale, useTheme, useColorScheme, useSearch, useCart, useSiteConfig, COLOR_SCHEMES, type SortKey } from "@/lib/context"
import { cn } from "@/lib/utils"

interface StoreHeaderProps {
  siteName?: string
}

export function StoreHeader({ siteName }: StoreHeaderProps) {
  const { t, locale, setLocale } = useLocale()
  const { setTheme, resolvedTheme } = useTheme()
  const { isLoggedIn, user, logout, authLoaded } = useAuth()
  const { colorScheme, setColorScheme } = useColorScheme()
  const { itemCount: cartItemCount } = useCart()
  const { config: siteConfig } = useSiteConfig()
  const {
    searchQuery, setSearchQuery,
    searchOpen, setSearchOpen,
    sortBy, setSortBy,
    filterOpen, setFilterOpen,
    inStockOnly, setInStockOnly,
    priceMin, setPriceMin,
    priceMax, setPriceMax,
  } = useSearch()
  const pathname = usePathname()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [displaySettingsOpen, setDisplaySettingsOpen] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [activeHomeSection, setActiveHomeSection] = useState<"home" | "products">("home")
  const searchInputRef = useRef<HTMLInputElement>(null)
  const sortRef = useRef<HTMLDivElement>(null)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const displaySettingsRef = useRef<HTMLDivElement>(null)

  const openSearch = useCallback(() => {
    setSearchOpen(true)
    setTimeout(() => searchInputRef.current?.focus(), 80)
  }, [setSearchOpen])

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
  }, [setSearchOpen])

  // Escape closes any header overlay.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return
      if (searchOpen) closeSearch()
      setMobileMenuOpen(false)
      setUserMenuOpen(false)
      setDisplaySettingsOpen(false)
      setSortOpen(false)
    }
    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [searchOpen, closeSearch])

  // Close all desktop dropdowns when clicking anywhere outside them.
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as Node
      if (sortRef.current && !sortRef.current.contains(target)) {
        setSortOpen(false)
      }
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false)
      }
      if (displaySettingsRef.current && !displaySettingsRef.current.contains(target)) {
        setDisplaySettingsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClick)
    return () => document.removeEventListener("mousedown", handleClick)
  }, [])

  // 首页与商品中心属于同一页面，用实际滚动位置保持唯一激活状态。
  useEffect(() => {
    if (pathname !== "/") {
      setActiveHomeSection("home")
      return
    }

    let frame = 0
    const syncActiveSection = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const catalog = document.getElementById("product-catalog")
        setActiveHomeSection(catalog && catalog.getBoundingClientRect().top <= 120 ? "products" : "home")
      })
    }

    syncActiveSection()
    window.addEventListener("scroll", syncActiveSection, { passive: true })
    window.addEventListener("hashchange", syncActiveSection)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", syncActiveSection)
      window.removeEventListener("hashchange", syncActiveSection)
    }
  }, [pathname])

  const primaryLinks = [
    { href: "/", label: t("nav.home"), icon: House },
    { href: "/#product-catalog", label: t("nav.products"), icon: LayoutGrid },
  ]

  const transactionLinks = [
    { href: "/cart", label: t("nav.cart"), icon: ShoppingCart },
    { href: "/order/query", label: t("nav.orders"), icon: ClipboardList },
  ]

  const isPrimaryActive = (href: string) => pathname === "/" && (
    href === "/" ? activeHomeSection === "home" : activeHomeSection === "products"
  )

  const toggleTheme = () => setTheme(resolvedTheme === "dark" ? "light" : "dark")
  const toggleLocale = () => setLocale(locale === "zh" ? "en" : "zh")

  const sortOptions: { key: SortKey; label: string }[] = [
    { key: "default", label: t("home.sortDefault") },
    { key: "hot", label: t("home.sortHot") },
    { key: "price_low", label: t("home.sortPriceLow") },
    { key: "price_high", label: t("home.sortPriceHigh") },
    { key: "new", label: t("home.sortNew") },
  ]

  const activeFilterCount =
    (inStockOnly ? 1 : 0) + (priceMin ? 1 : 0) + (priceMax ? 1 : 0)

  const resetFilters = () => {
    setInStockOnly(false)
    setPriceMin("")
    setPriceMax("")
  }

  return (
    <header className="storefront-header sticky top-0 z-50 border-b border-border/60 bg-background/85 shadow-[0_1px_0_rgba(255,255,255,0.5),0_8px_30px_rgba(15,23,42,0.045)] backdrop-blur-xl supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-16 max-w-[1500px] items-center px-4 lg:px-8">
        {/* Logo -- fixed width to balance right actions */}
        <div className="flex min-w-0 flex-1 items-center">
          <Link href="/" className="group flex h-10 shrink-0 items-center gap-2 rounded-full border border-border bg-card/85 px-2.5 pr-3.5 text-foreground shadow-sm transition-all hover:border-primary/35 hover:shadow-md">
            {siteConfig?.logo_url ? (
              <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-lg bg-background ring-1 ring-border/70"><img src={siteConfig.logo_url} alt={siteName || siteConfig?.site_name || ""} className="h-full w-full object-contain" /></span>
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 ring-1 ring-primary/15 transition-transform group-hover:scale-105"><Package className="h-4 w-4 text-primary" /></span>
            )}
            <span className="hidden text-base font-black tracking-tight text-primary sm:inline">{siteName || siteConfig?.site_name}</span>
          </Link>
        </div>

        {/* Full navigation starts at desktop width; tablets use the drawer. */}
        <nav className="hidden items-center gap-1 lg:flex" aria-label={locale === "zh" ? "主导航" : "Main navigation"}>
          {primaryLinks.map((link) => {
            const isActive = isPrimaryActive(link.href)
            const Icon = link.icon
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "relative rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all duration-200",
                  isActive
                    ? "bg-primary/10 text-primary shadow-sm ring-1 ring-primary/20"
                    : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                )}
                aria-current={isActive ? "location" : undefined}
              >
                <span className="flex items-center gap-1.5"><Icon className="h-3.5 w-3.5" />{link.label}</span>
              </Link>
            )
          })}
        </nav>

        {/* Right Actions -- flex-1 to match logo side */}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-1.5">
          {/* Search Toggle -- prominent icon button */}
          <button
            onClick={searchOpen ? closeSearch : openSearch}
            className={cn(
              "inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors",
              searchOpen
                ? "bg-primary/15 text-primary shadow-sm ring-1 ring-primary/40"
                : "text-muted-foreground hover:bg-background hover:text-foreground hover:shadow-sm hover:ring-1 hover:ring-border"
            )}
            aria-label={locale === "zh" ? "搜索商品" : "Search products"}
            aria-expanded={searchOpen}
          >
            {searchOpen ? <X className="h-[18px] w-[18px]" /> : <Search className="h-[18px] w-[18px]" />}
            {!searchOpen && (
              <span className="hidden text-xs font-semibold xl:inline">
                {t("home.searchButton")}
              </span>
            )}
          </button>

          {/* Transaction shortcuts stay grouped on the right. */}
          <div className="hidden items-center gap-0.5 lg:flex">
            {transactionLinks.map((link) => {
              const Icon = link.icon
              const isCart = link.href === "/cart"
              const isActive = pathname === link.href
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "relative inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors xl:px-3",
                    isActive ? "bg-primary/15 text-primary shadow-sm ring-1 ring-primary/40" : "text-muted-foreground hover:bg-background hover:text-foreground hover:shadow-sm hover:ring-1 hover:ring-border"
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden xl:inline">{link.label}</span>
                  {isCart && cartItemCount > 0 && (
                    <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground">
                      {cartItemCount > 99 ? "99+" : cartItemCount}
                    </span>
                  )}
                </Link>
              )
            })}
          </div>

          {/* Desktop display settings groups color, theme and language. */}
          <div ref={displaySettingsRef} className="relative hidden lg:block">
            <button
              onClick={() => setDisplaySettingsOpen(!displaySettingsOpen)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-background hover:text-foreground hover:shadow-sm hover:ring-1 hover:ring-border"
              aria-label={locale === "zh" ? "显示设置" : "Display settings"}
              aria-expanded={displaySettingsOpen}
            >
              <Palette className="h-[18px] w-[18px]" />
            </button>
            {displaySettingsOpen && (
                <div className="absolute right-0 z-50 mt-1 w-64 rounded-xl border border-border bg-popover p-3 shadow-xl">
                  <p className="mb-2 text-xs font-semibold text-muted-foreground">{locale === "zh" ? "主题色" : "Accent color"}</p>
                  <div className="mb-3 flex gap-2">
                    {COLOR_SCHEMES.map((scheme) => (
                    <button
                      key={scheme.key}
                      onClick={() => {
                        setColorScheme(scheme.key)
                      }}
                      style={{ backgroundColor: scheme.color }}
                      className={cn(
                        "h-7 w-7 rounded-full transition-all",
                        colorScheme === scheme.key
                          ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                          : "hover:scale-110"
                      )}
                      aria-label={scheme.label}
                      title={scheme.label}
                    />
                    ))}
                  </div>
                  <button onClick={toggleTheme} className="flex min-h-10 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-popover-foreground hover:bg-accent">
                    {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    {resolvedTheme === "dark" ? (locale === "zh" ? "切换到浅色" : "Use light theme") : (locale === "zh" ? "切换到深色" : "Use dark theme")}
                  </button>
                  <button onClick={toggleLocale} className="flex min-h-10 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-popover-foreground hover:bg-accent">
                    <Globe className="h-4 w-4" />
                    {locale === "zh" ? "English" : "简体中文"}
                  </button>
                </div>
            )}
          </div>

          {/* Cart remains directly accessible on mobile and tablet. */}
          <Link
            href="/cart"
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground lg:hidden"
            aria-label={t("nav.cart")}
          >
            <ShoppingCart className="h-4 w-4" />
            {cartItemCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {cartItemCount > 99 ? "99+" : cartItemCount}
              </span>
            )}
          </Link>

          {/* User / Auth — auth 未就绪时显示占位，避免登录按钮闪烁 */}
          <div className="hidden sm:block">
          {!authLoaded ? (
            <div className="h-10 w-10 animate-pulse rounded-md bg-muted" />
          ) : isLoggedIn ? (
            <div ref={userMenuRef} className="relative">
              <button
                onClick={() => setUserMenuOpen(!userMenuOpen)}
                className="inline-flex h-10 max-w-40 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                aria-expanded={userMenuOpen}
              >
                <User className="h-4 w-4" />
                <span className="max-w-28 truncate">{user?.username}</span>
              </button>
              {userMenuOpen && (
                  <div className="absolute right-0 z-50 mt-1 w-48 rounded-md border border-border bg-popover p-1 shadow-lg">
                    <Link href="/profile" onClick={() => setUserMenuOpen(false)} className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-popover-foreground hover:bg-accent">
                      <User className="h-4 w-4" />{t("nav.profile")}
                    </Link>
                    <Link href="/my/orders" onClick={() => setUserMenuOpen(false)} className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-popover-foreground hover:bg-accent">
                      <Search className="h-4 w-4" />{t("nav.myOrders")}
                    </Link>
                    {user?.role === "ADMIN" && (
                      <Link href="/admin/dashboard" onClick={() => setUserMenuOpen(false)} className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-popover-foreground hover:bg-accent">
                        <Settings className="h-4 w-4" />{t("nav.admin")}
                      </Link>
                    )}
                    <hr className="my-1 border-border" />
                    <button onClick={() => { logout(); setUserMenuOpen(false) }} className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-destructive hover:bg-accent">
                      <LogOut className="h-4 w-4" />{t("nav.logout")}
                    </button>
                  </div>
              )}
            </div>
          ) : (
            <Link href="/login" className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90">
              <span>{t("nav.login")}</span>
            </Link>
          )}
          </div>

          {/* Mobile Menu Toggle */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground lg:hidden"
            aria-label={locale === "zh" ? "打开菜单" : "Open menu"}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Expanded Search Bar + Sort/Filter */}
      {searchOpen && (
        <div className="border-t border-border bg-background/95 backdrop-blur">
          <div className="mx-auto max-w-[1500px] px-4 py-3 lg:px-6">
            <div className="flex items-center gap-2">
              {/* Search Input */}
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={t("home.search")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Sort dropdown */}
              <div ref={sortRef} className="relative">
                <button
                  onClick={() => setSortOpen(!sortOpen)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-input bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                >
                  <span className="hidden sm:inline">
                    {sortOptions.find((s) => s.key === sortBy)?.label}
                  </span>
                  <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", sortOpen && "rotate-180")} />
                </button>
                {sortOpen && (
                  <div className="absolute right-0 z-30 mt-1 w-40 overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
                    {sortOptions.map((opt) => (
                      <button
                        key={opt.key}
                        onClick={() => { setSortBy(opt.key); setSortOpen(false) }}
                        className={cn(
                          "flex w-full items-center px-3 py-2 text-sm transition-colors hover:bg-accent",
                          sortBy === opt.key ? "bg-accent/50 font-medium text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Filter toggle */}
              <button
                onClick={() => setFilterOpen(!filterOpen)}
                className={cn(
                  "relative inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors",
                  filterOpen || activeFilterCount > 0
                    ? "border-foreground/20 bg-foreground/5 text-foreground"
                    : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("home.filterTitle")}</span>
                {activeFilterCount > 0 && (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-foreground text-[10px] font-bold text-background">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Filter panel */}
            {filterOpen && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">{t("home.filterPrice")}:</span>
                  <input type="number" placeholder="Min" value={priceMin} onChange={(e) => setPriceMin(e.target.value)} className="h-8 w-20 rounded-md border border-input bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring" />
                  <span className="text-xs text-muted-foreground">-</span>
                  <input type="number" placeholder="Max" value={priceMax} onChange={(e) => setPriceMax(e.target.value)} className="h-8 w-20 rounded-md border border-input bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring" />
                </div>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} className="h-3.5 w-3.5 rounded border-input accent-foreground" />
                  <span className="text-xs font-medium text-muted-foreground">{t("home.filterInStock")}</span>
                </label>
                {activeFilterCount > 0 && (
                  <button onClick={resetFilters} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
                    <X className="h-3 w-3" />{t("home.filterReset")}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile and tablet drawer navigation */}
      {mobileMenuOpen && (
        <div className="absolute inset-x-0 top-full z-50 h-[calc(100vh-3.5rem)] bg-foreground/20 backdrop-blur-[2px] lg:hidden" onClick={() => setMobileMenuOpen(false)}>
        <nav className="ml-auto h-full w-full max-w-sm overflow-y-auto border-l border-border bg-background px-4 py-5 shadow-2xl" aria-label={locale === "zh" ? "移动导航" : "Mobile navigation"} onClick={(event) => event.stopPropagation()}>
          <div className="flex flex-col gap-1.5">
            {[...primaryLinks, ...transactionLinks].map((link) => {
              const isCart = link.href === "/cart"
              const Icon = link.icon
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
                    (primaryLinks.includes(link) ? isPrimaryActive(link.href) : pathname === link.href)
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {link.label}
                  {isCart && cartItemCount > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                      {cartItemCount > 99 ? "99+" : cartItemCount}
                    </span>
                  )}
                </Link>
              )
            })}
            <hr className="my-3 border-border" />
            <p className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{locale === "zh" ? "显示设置" : "Display settings"}</p>
            <div className="px-3 py-2">
              <span className="mb-2 block text-sm text-muted-foreground">{locale === "zh" ? "主题色" : "Accent color"}</span>
              <div className="flex gap-2">
                {COLOR_SCHEMES.map((scheme) => (
                  <button
                    key={scheme.key}
                    onClick={() => setColorScheme(scheme.key)}
                    style={{ backgroundColor: scheme.color }}
                    className={cn(
                      "h-7 w-7 rounded-full transition-all",
                      colorScheme === scheme.key
                        ? "ring-2 ring-foreground ring-offset-1 ring-offset-background"
                        : ""
                    )}
                    aria-label={scheme.label}
                  />
                ))}
              </div>
            </div>
            <button onClick={toggleTheme} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground">
              {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {resolvedTheme === "dark" ? (locale === "zh" ? "浅色模式" : "Light mode") : (locale === "zh" ? "深色模式" : "Dark mode")}
            </button>
            <button onClick={toggleLocale} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground">
              <Globe className="h-4 w-4" />{locale === "zh" ? "English" : "简体中文"}
            </button>

            {/* Mobile auth lives in the drawer; tablets keep the account control in the header. */}
            <div className="sm:hidden">
              <hr className="my-3 border-border" />
              {!authLoaded ? (
                <div className="h-11 animate-pulse rounded-lg bg-muted" />
              ) : isLoggedIn ? (
                <div className="flex flex-col gap-1">
                  <Link href="/profile" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent"><User className="h-4 w-4" />{t("nav.profile")}</Link>
                  <Link href="/my/orders" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent"><Search className="h-4 w-4" />{t("nav.myOrders")}</Link>
                  {user?.role === "ADMIN" && <Link href="/admin/dashboard" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent"><Settings className="h-4 w-4" />{t("nav.admin")}</Link>}
                  <button onClick={() => { logout(); setMobileMenuOpen(false) }} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-destructive hover:bg-accent"><LogOut className="h-4 w-4" />{t("nav.logout")}</button>
                </div>
              ) : (
                <Link href="/login" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"><LogIn className="h-4 w-4" />{t("nav.login")}</Link>
              )}
            </div>
          </div>
        </nav>
        </div>
      )}
    </header>
  )
}
