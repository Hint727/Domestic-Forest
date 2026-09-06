"use client"

import { useEffect, useState, useMemo } from "react"
import {
  Search,
  Zap,
  SquareCheckBig,
  ClipboardList,
  ShieldCheck,
} from "lucide-react"
import { useLocale, useSearch, useSiteConfig } from "@/lib/context"
import { ProductCard } from "@/components/store/product-card"
import { cn, normalizeTelegramUrl } from "@/lib/utils"
import { getApiErrorMessage, productApi, siteApi } from "@/services/api"
import type { ProductCard as ProductCardType, Category } from "@/types"

const ATTRIBUTE_LABELS: Record<string,string> = { region:"地区",account_age:"注册年份/号龄",followers:"粉丝区间",email_type:"邮箱类型",email_access:"邮箱可登录",phone_verified:"手机验证",two_factor:"2FA",login_format:"登录格式",protocol:"代理协议",proxy_type:"代理类型",dedicated:"独享/共享",traffic:"流量",duration:"有效期",subscription_plan:"订阅套餐" }

export function HomeContent() {
  const { t } = useLocale()
  const { config } = useSiteConfig()
  const { searchQuery, setSearchQuery, sortBy, inStockOnly, setInStockOnly, priceMin, setPriceMin, priceMax, setPriceMax } = useSearch()
  const directTelegram = normalizeTelegramUrl(config?.contact_telegram)
  const groupTelegram = normalizeTelegramUrl(config?.contact_telegram_group)
  const homepageTelegram = directTelegram || groupTelegram

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [selectedAttribute, setSelectedAttribute] = useState<{key:string;value:string}|null>(null)
  const [products, setProducts] = useState<ProductCardType[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [siteSlogan, setSiteSlogan] = useState("")
  const [siteDescription, setSiteDescription] = useState("")
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState("")

  useEffect(() => {
    let active = true
    async function loadStorefront() {
      setLoading(true)
      setLoadError("")
      try {
        const [productsData, categoryData, siteConfig] = await Promise.all([
          productApi.getList({ page: 1, page_size: 100 }),
          productApi.getCategories().catch(() => [] as Category[]),
          siteApi.getConfig().catch(() => null),
        ])
        if (!active) return
        setProducts(productsData.list)
        setCategories(categoryData)
        setSiteSlogan(siteConfig?.site_slogan || "")
        setSiteDescription(siteConfig?.site_description || "")
      } catch (error) {
        if (active) setLoadError(getApiErrorMessage(error, t))
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadStorefront()
    return () => { active = false }
  }, [t])

  const trustBadges = [
    { icon: SquareCheckBig, label: t("home.trustAuto"), color: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-100 dark:bg-emerald-900/40" },
    { icon: Zap, label: t("home.trustInstant"), color: "text-amber-600 dark:text-amber-400", bg: "bg-amber-100 dark:bg-amber-900/40" },
    { icon: ClipboardList, label: t("home.trustTrack"), color: "text-blue-600 dark:text-blue-400", bg: "bg-blue-100 dark:bg-blue-900/40" },
    { icon: ShieldCheck, label: t("home.trustSecure"), color: "text-teal-600 dark:text-teal-400", bg: "bg-teal-100 dark:bg-teal-900/40" },
  ]

  const selectedCategoryIds = useMemo(() => {
    if (!selectedCategory) return null
    const descendants = new Set<string>([selectedCategory])
    let changed = true
    while (changed) { changed = false; for (const category of categories) if (category.parent_id && descendants.has(category.parent_id) && !descendants.has(category.id)) { descendants.add(category.id); changed = true } }
    return descendants
  },[categories,selectedCategory])

  const filteredProducts = useMemo(() => {
    let result = [...products]

    if (selectedCategoryIds) result = result.filter((p) => selectedCategoryIds.has(p.category_id))
    if (selectedAttribute) result = result.filter(product => product.attributes?.some(attribute => attribute.key===selectedAttribute.key&&attribute.value===selectedAttribute.value))
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter((p) => p.title.toLowerCase().includes(q))
    }
    if (inStockOnly) {
      result = result.filter((p) => p.stock_available > 0)
    }

    const min = Number.parseFloat(priceMin)
    const max = Number.parseFloat(priceMax)
    if (!Number.isNaN(min)) result = result.filter((p) => p.base_price >= min)
    if (!Number.isNaN(max)) result = result.filter((p) => p.base_price <= max)

    switch (sortBy) {
      case "hot":
        result.sort((a, b) => ((b.sales_count ?? 0) + (b.initial_sales ?? 0)) - ((a.sales_count ?? 0) + (a.initial_sales ?? 0)))
        break
      case "price_low":
        result.sort((a, b) => a.base_price - b.base_price)
        break
      case "price_high":
        result.sort((a, b) => b.base_price - a.base_price)
        break
      case "new":
        result.sort(
          (a, b) =>
            new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
        )
        break
    }

    // 无论使用哪种排序，都将缺货商品放到末尾，避免占据首屏购买位置。
    result.sort((a, b) => Number(b.stock_available > 0) - Number(a.stock_available > 0))

    return result
  }, [products, selectedCategoryIds, selectedAttribute, searchQuery, sortBy, inStockOnly, priceMin, priceMax])

  const categoryRows = useMemo(() => {
    const roots=categories.filter(category=>!category.parent_id), selected=categories.find(category=>category.id===selectedCategory)
    const root=selected ? (selected.level===1?selected:categories.find(category=>category.id===(selected.level===2?selected.parent_id:categories.find(parent=>parent.id===selected.parent_id)?.parent_id))) : null
    const platform=selected?.level===2?selected:selected?.level===3?categories.find(category=>category.id===selected.parent_id):null
    return [roots,root?categories.filter(category=>category.parent_id===root.id):[],platform?categories.filter(category=>category.parent_id===platform.id):[]]
  },[categories,selectedCategory])

  const attributeGroups = useMemo(() => {
    const map=new Map<string,Set<string>>(); for(const product of products){if(selectedCategoryIds&&!selectedCategoryIds.has(product.category_id))continue;for(const attribute of product.attributes||[]){if(!ATTRIBUTE_LABELS[attribute.key])continue;const values=map.get(attribute.key)||new Set<string>();values.add(attribute.value);map.set(attribute.key,values)}}
    return [...map.entries()].map(([key,values])=>({key,values:[...values]})).filter(group=>group.values.length>0)
  },[products,selectedCategoryIds])

  return (
    <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1600px] flex flex-col gap-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-xl border border-border/60 bg-card px-5 py-5 sm:px-8 sm:py-6">
        {/* Subtle radial glow behind text */}
        <div className="scheme-blob pointer-events-none absolute -left-10 -top-10 h-48 w-64 rounded-full blur-3xl" />
        <div className="scheme-blob pointer-events-none absolute -right-16 bottom-0 h-32 w-48 rounded-full blur-3xl opacity-60" />
        <div className="relative">
          <h1 className="text-balance text-2xl font-extrabold tracking-tight sm:text-3xl">
            <span className="scheme-gradient-text">
              {siteSlogan}
            </span>
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            {siteDescription}
          </p>
          {homepageTelegram && (
            <a
              href={homepageTelegram}
              target="_blank"
              rel="noopener noreferrer"
              className="tg-ghost-btn mt-6 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold text-[#2AABEE] transition-all active:scale-[0.97]"
            >
              <img src="/images/telegram.png" alt="" className="h-4 w-4" />
              <span>{directTelegram ? t("order.contactTelegram") : t("home.joinTelegram")}</span>
            </a>
          )}
        </div>
      </section>

      {/* Controls */}
      <div className="flex flex-col gap-5">
        {/* Trust badges */}
        <div className="flex justify-center py-3 sm:block">
          <div className="grid grid-cols-2 gap-x-10 gap-y-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-x-7">
          {trustBadges.map((badge, i) => (
            <div key={badge.label} className="flex items-center gap-1.5">
              <div
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
                  badge.bg
                )}
              >
                <badge.icon className={cn("h-3.5 w-3.5", badge.color)} />
              </div>
              <span className="text-xs font-semibold text-foreground sm:text-sm">
                {badge.label}
              </span>
              {i < trustBadges.length - 1 && (
                <span className="ml-2 hidden text-border sm:inline">|</span>
              )}
            </div>
          ))}
          </div>
        </div>

        {/* Category tabs */}
        <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={selectedCategory === null}
            onClick={() => {setSelectedCategory(null);setSelectedAttribute(null)}}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-all duration-200",
              selectedCategory === null
                ? "bg-primary text-primary-foreground shadow-sm"
                : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            {t("home.allCategories")}
          </button>
          {categoryRows[0].map((cat) => (
            <button
              type="button"
              aria-pressed={selectedCategory === cat.id}
              key={cat.id}
              onClick={() =>
                {setSelectedCategory(cat.id === selectedCategory ? null : cat.id);setSelectedAttribute(null)}
              }
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-all duration-200",
                selectedCategory === cat.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              )}
            >
              {cat.name}
            </button>
          ))}
          </div>
          {categoryRows.slice(1).map((row,index)=>row.length>0&&(
            <div key={index} className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-2">
              <span className="mr-1 text-xs font-medium text-muted-foreground">{index===0?"平台":"账号类型"}</span>
              {row.map(cat=><button type="button" aria-pressed={selectedCategory===cat.id} key={cat.id} onClick={()=>{setSelectedCategory(cat.id);setSelectedAttribute(null)}} className={cn("rounded-md px-3 py-1.5 text-sm transition-colors",selectedCategory===cat.id?"bg-primary text-primary-foreground":"bg-muted text-muted-foreground hover:text-foreground")}>{cat.name}</button>)}
            </div>
          ))}
          {attributeGroups.length>0&&(
            <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-2">
              <span className="mr-1 text-xs font-medium text-muted-foreground">属性筛选</span>
              {attributeGroups.map(group=><select aria-label={ATTRIBUTE_LABELS[group.key]} key={group.key} value={selectedAttribute?.key===group.key?selectedAttribute.value:""} onChange={event=>setSelectedAttribute(event.target.value?{key:group.key,value:event.target.value}:null)} className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"><option value="">{ATTRIBUTE_LABELS[group.key]}</option>{group.values.map(value=><option key={value} value={value}>{value}</option>)}</select>)}
              {selectedAttribute&&<button type="button" className="text-xs text-primary hover:underline" onClick={()=>setSelectedAttribute(null)}>清除属性</button>}
            </div>
          )}
        </div>
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-24 text-sm text-muted-foreground">正在加载商品…</div>
      ) : loadError ? (
        <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
          <p className="text-sm text-destructive">商品加载失败：{loadError}</p>
          <button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={() => window.location.reload()}>重新加载</button>
        </div>
      ) : filteredProducts.length > 0 ? (
        <section aria-label={t("home.title")}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-foreground">{t("home.title")}</h2>
            <p className="text-xs text-muted-foreground">{t("home.productCount").replace("{total}",String(filteredProducts.length)).replace("{stock}",String(filteredProducts.filter(product=>product.stock_available>0).length))}</p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {filteredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      ) : (
        <div className="flex flex-col items-center justify-center py-24 text-muted-foreground">
          <Search className="mb-3 h-10 w-10 opacity-20" />
          <p className="text-sm">{t("home.noProducts")}</p>
          {(selectedCategory||selectedAttribute||searchQuery||inStockOnly||priceMin||priceMax)&&<button type="button" className="mt-4 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent" onClick={()=>{setSelectedCategory(null);setSelectedAttribute(null);setSearchQuery("");setInStockOnly(false);setPriceMin("");setPriceMax("")}}>{t("home.clearFilters")}</button>}
        </div>
      )}
    </div>
  )
}
