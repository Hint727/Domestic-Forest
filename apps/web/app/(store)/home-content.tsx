"use client"

import { useEffect, useMemo, useState } from "react"
import { ChevronDown, ChevronRight, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react"
import { useLocale, useSearch, useSiteConfig, type SortKey } from "@/lib/context"
import { matchesCatalogSearch } from "@/lib/catalog-search"
import { ProductCard } from "@/components/store/product-card"
import { cn, normalizeTelegramUrl } from "@/lib/utils"
import { getApiErrorMessage, productApi } from "@/services/api"
import type { Category, ProductCard as ProductCardType } from "@/types"

const ATTRIBUTE_LABELS: Record<string,string> = { region:"地区",account_age:"注册年份/号龄",followers:"粉丝区间",email_type:"邮箱类型",email_access:"邮箱可登录",phone_verified:"手机验证",two_factor:"2FA",login_format:"登录格式",protocol:"代理协议",proxy_type:"代理类型",dedicated:"独享/共享",traffic:"流量",duration:"有效期",subscription_plan:"订阅套餐" }

export function HomeContent() {
  const { t, locale } = useLocale()
  const { config } = useSiteConfig()
  const { searchQuery,setSearchQuery,sortBy,setSortBy,inStockOnly,setInStockOnly,priceMin,setPriceMin,priceMax,setPriceMax } = useSearch()
  const [categoryChoice,setSelectedCategory]=useState<string|null|undefined>(undefined)
  const aiCategoryId = "subscription-ai"
  const selectedCategory = categoryChoice === undefined
    ? (searchQuery.trim() ? null : aiCategoryId)
    : categoryChoice
  const [selectedAttributes, setSelectedAttributes] = useState<Record<string, string>>({})
  const [mobileFiltersOpen,setMobileFiltersOpen]=useState(false)
  const [expandedRoots,setExpandedRoots]=useState<Set<string>>(new Set([aiCategoryId]))
  const [products,setProducts]=useState<ProductCardType[]>([])
  const [categories,setCategories]=useState<Category[]>([])
  const [loading,setLoading]=useState(true)
  const [loadError,setLoadError]=useState("")

  useEffect(()=>{let active=true;(async()=>{setLoading(true);setLoadError("");try{const [productData,categoryData]=await Promise.all([productApi.getList({page:1,page_size:100}),productApi.getCategories()])
    const catalog = [...productData.list]
    let page = 1
    while (active && catalog.length < productData.pagination.total && productData.list.length > 0) {
      const next = await productApi.getList({page:++page,page_size:100})
      if (!next.list.length) break
      catalog.push(...next.list)
    }
    if(!active)return
    setProducts(catalog)
    setCategories(categoryData)}catch(error){if(active)setLoadError(getApiErrorMessage(error,t))}finally{if(active)setLoading(false)}})();return()=>{active=false}},[t])

  const byId=useMemo(()=>new Map(categories.map(category=>[category.id,category])),[categories])
  // Promote AI in navigation while preserving the catalog's stored hierarchy.
  const navigationCategories = useMemo(() => categories.map(category =>
    category.id === aiCategoryId ? {...category, parent_id: null} : category
  ), [categories])
  const navigationRoots = navigationCategories.filter(category => !category.parent_id)
    .sort((a, b) => Number(b.id === aiCategoryId) - Number(a.id === aiCategoryId))
  const children = (parentId:string) => navigationCategories.filter(category => category.parent_id === parentId)
  const categoryLabel = (category: Category) => category.id === aiCategoryId
    ? (locale === "zh" ? "AI 订阅" : "AI subscriptions") : category.name
  const activeBranch = new Set<string>()
  let activeCategory = navigationCategories.find(category => category.id === selectedCategory)
  while (activeCategory && !activeBranch.has(activeCategory.id)) {
    activeBranch.add(activeCategory.id)
    activeCategory = navigationCategories.find(category => category.id === activeCategory?.parent_id)
  }
  const categoryPath=(categoryId:string)=>{const path:string[]=[];let current=byId.get(categoryId);while(current&&path.length<3){path.unshift(current.name);current=current.parent_id?byId.get(current.parent_id):undefined}return path.join(" / ")}

  const selectedCategoryIds=useMemo(()=>{if(!selectedCategory)return null;const descendants=new Set<string>([selectedCategory]);let changed=true;while(changed){changed=false;for(const category of categories)if(category.parent_id&&descendants.has(category.parent_id)&&!descendants.has(category.id)){descendants.add(category.id);changed=true}}return descendants},[categories,selectedCategory])
  const attributeGroups=useMemo(()=>{const map=new Map<string,Set<string>>();for(const product of products){if(selectedCategoryIds&&!selectedCategoryIds.has(product.category_id))continue;for(const attribute of product.attributes||[]){if(!ATTRIBUTE_LABELS[attribute.key])continue;const values=map.get(attribute.key)||new Set<string>();values.add(attribute.value);map.set(attribute.key,values)}}return [...map.entries()].map(([key,values])=>({key,values:[...values]}))},[products,selectedCategoryIds])

  const filteredProducts=useMemo(()=>{let result=[...products];if(selectedCategoryIds)result=result.filter(product=>selectedCategoryIds.has(product.category_id));result=result.filter(product=>Object.entries(selectedAttributes).every(([key,value])=>product.attributes?.some(attribute=>attribute.key===key&&attribute.value===value)));if(searchQuery.trim()){const query=searchQuery.trim().toLowerCase();result=result.filter(product=>matchesCatalogSearch(`${product.title} ${product.description||""} ${categoryPath(product.category_id)} ${(product.attributes||[]).map(attribute=>attribute.value).join(" ")}`,query))}if(inStockOnly)result=result.filter(product=>product.stock_available>0);const min=Number.parseFloat(priceMin),max=Number.parseFloat(priceMax);if(!Number.isNaN(min))result=result.filter(product=>product.base_price>=min);if(!Number.isNaN(max))result=result.filter(product=>product.base_price<=max);if(sortBy==="hot")result.sort((a,b)=>((b.sales_count||0)+(b.initial_sales||0))-((a.sales_count||0)+(a.initial_sales||0)));if(sortBy==="price_low")result.sort((a,b)=>a.base_price-b.base_price);if(sortBy==="price_high")result.sort((a,b)=>b.base_price-a.base_price);if(sortBy==="new")result.sort((a,b)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime());result.sort((a,b)=>Number(b.stock_available>0)-Number(a.stock_available>0));return result},[products,selectedCategoryIds,selectedAttributes,searchQuery,sortBy,inStockOnly,priceMin,priceMax])

  const resetFilters=()=>{setSelectedCategory(null);setSelectedAttributes({});setSearchQuery("");setInStockOnly(false);setPriceMin("");setPriceMax("")}
  const hasFilters=Boolean(selectedCategory||Object.keys(selectedAttributes).length>0||searchQuery||inStockOnly||priceMin||priceMax)
  const sortOptions:{key:SortKey;label:string}[]=[{key:"default",label:t("home.sortDefault")},{key:"hot",label:t("home.sortHot")},{key:"price_low",label:t("home.sortPriceLow")},{key:"price_high",label:t("home.sortPriceHigh")},{key:"new",label:t("home.sortNew")}]
  const directTelegram=normalizeTelegramUrl(config?.contact_telegram),groupTelegram=normalizeTelegramUrl(config?.contact_telegram_group),homepageTelegram=directTelegram||groupTelegram
  const selectCategory = (id:string|null) => {
    setSelectedCategory(id)
    setSelectedAttributes({})
    const path = new Set<string>()
    let category = navigationCategories.find(item => item.id === id)
    while (category && !path.has(category.id)) {
      path.add(category.id)
      category = navigationCategories.find(item => item.id === category?.parent_id)
    }
    setExpandedRoots(path)
  }
  const toggleRoot = (id:string) => setExpandedRoots(previous => {
    const next = new Set(previous)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const renderCategory = (category:Category, depth=0):React.ReactNode => {
    const items = children(category.id)
    const expanded = expandedRoots.has(category.id)
    const selected = selectedCategory === category.id
    return <div key={category.id}>
      <div className={cn("flex items-center rounded-lg", selected ? "bg-primary text-primary-foreground" : activeBranch.has(category.id) ? "bg-primary/10 text-primary" : "hover:bg-accent")}>
        <button type="button" aria-current={selected ? "true" : undefined}
          onClick={()=>selectCategory(category.id)}
          className="min-h-11 min-w-0 flex-1 rounded-lg px-3 text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {categoryLabel(category)}
        </button>
        {items.length>0 && <button type="button" aria-label={`${expanded ? (locale==="zh"?"收起":"Collapse") : (locale==="zh"?"展开":"Expand")} ${categoryLabel(category)}`}
          aria-expanded={expanded} onClick={()=>toggleRoot(category.id)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {expanded ? <ChevronDown className="h-4 w-4"/> : <ChevronRight className="h-4 w-4"/>}
        </button>}
      </div>
      {expanded && items.length>0 && <div className={cn("mt-1 space-y-1 border-l border-border pl-2",depth<2&&"ml-3")}>
        {items.map(child=>renderCategory(child,depth+1))}
      </div>}
    </div>
  }

  const renderFilterPanel=(prefix:string)=> <div className="space-y-5">
    <div><label htmlFor={`${prefix}-catalog-search`} className="mb-2 block text-sm font-semibold">{locale==="zh"?"搜索":"Search"}</label><div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/><input id={`${prefix}-catalog-search`} value={searchQuery} onChange={event=>setSearchQuery(event.target.value)} placeholder={t("home.search")} className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-9 text-sm outline-none focus:ring-2 focus:ring-ring"/>{searchQuery&&<button type="button" aria-label={locale==="zh"?"清除搜索":"Clear search"} onClick={()=>setSearchQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent"><X className="h-3.5 w-3.5"/></button>}</div></div>
    <div><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold">{locale==="zh"?"商品分类":"Categories"}</h2>{selectedCategory&&<button type="button" onClick={()=>selectCategory(null)} className="text-xs text-primary hover:underline">{t("home.allCategories")}</button>}</div><nav aria-label={locale==="zh"?"商品分类":"Product categories"} className="space-y-1">{navigationRoots.filter(category=>category.id===aiCategoryId).map(category=>renderCategory(category))}<button type="button" onClick={()=>selectCategory(null)} className={cn("flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm font-medium",!selectedCategory?"bg-primary text-primary-foreground":"hover:bg-accent")}>{t("home.allCategories")}</button>{navigationRoots.filter(category=>category.id!==aiCategoryId).map(category=>renderCategory(category))}</nav></div>
    {attributeGroups.length>0&&<div><h2 className="mb-2 text-sm font-semibold">{locale==="zh"?"属性筛选":"Attributes"}</h2><div className="space-y-2">{attributeGroups.map(group=><select aria-label={ATTRIBUTE_LABELS[group.key]} key={group.key} value={selectedAttributes[group.key] || ""} onChange={event=>setSelectedAttributes(previous=>{const next={...previous};if(event.target.value)next[group.key]=event.target.value;else delete next[group.key];return next})} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="">{ATTRIBUTE_LABELS[group.key]}</option>{group.values.map(value=><option key={value} value={value}>{value}</option>)}</select>)}</div></div>}
    <div className="space-y-3 border-t border-border pt-4"><label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={inStockOnly} onChange={event=>setInStockOnly(event.target.checked)} className="h-4 w-4 rounded border-input accent-primary"/>{t("home.filterInStock")}</label><div><span className="mb-2 block text-xs font-medium text-muted-foreground">{t("home.filterPrice")}</span><div className="flex items-center gap-2"><input type="number" min="0" placeholder="Min" value={priceMin} onChange={event=>setPriceMin(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm"/><span className="text-muted-foreground">–</span><input type="number" min="0" placeholder="Max" value={priceMax} onChange={event=>setPriceMax(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm"/></div></div>{hasFilters&&<button type="button" onClick={resetFilters} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"><RotateCcw className="h-3.5 w-3.5"/>{t("home.filterReset")}</button>}</div>
  </div>

  return <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-7">
    <section className="storefront-hero relative isolate flex min-h-[320px] overflow-hidden rounded-[1.75rem] border border-white/10 bg-cover bg-center px-6 py-10 text-white shadow-2xl shadow-slate-950/10 sm:min-h-[390px] sm:px-10 sm:py-12 lg:min-h-[420px] lg:px-14" style={config?.hero_background_url?{backgroundImage:`url(${JSON.stringify(config.hero_background_url)})`}:undefined}>
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(3,7,18,.94),rgba(8,20,42,.78)_55%,rgba(8,20,42,.38))]"/>
      <div className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full bg-primary/30 blur-3xl"/>
      <div className="relative flex w-full max-w-2xl flex-1 flex-col justify-between">
        <div>
          <h1 className="text-3xl font-black tracking-[-0.035em] text-white sm:text-5xl lg:text-[3.4rem]">{locale==="zh"?"AI 订阅服务":"AI subscriptions"}</h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-white/70 sm:text-base">{locale==="zh"?"按工具浏览订阅套餐，比较价格、有效期和库存。":"Browse plans by AI tool and compare pricing, duration and availability."}</p>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <a onClick={()=>{resetFilters();selectCategory(aiCategoryId)}} href="#product-catalog" className="inline-flex h-11 items-center rounded-xl bg-white px-5 text-sm font-bold text-slate-950 shadow-lg transition-transform hover:-translate-y-0.5">{locale==="zh"?"查看 AI 订阅套餐":"Browse AI plans"}<ChevronRight className="ml-1.5 h-4 w-4"/></a>
          <a href="/order/query" className="inline-flex h-11 items-center rounded-xl border border-white/20 bg-white/10 px-5 text-sm font-bold text-white backdrop-blur transition-colors hover:bg-white/20">{locale==="zh"?"查询订单":"Track order"}</a>
          {homepageTelegram&&<a href={homepageTelegram} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-5 text-sm font-bold text-white backdrop-blur transition-colors hover:bg-white/20"><img src="/images/telegram.png" alt="" className="h-4 w-4"/><span>{directTelegram?t("order.contactTelegram"):t("home.joinTelegram")}</span></a>}
        </div>
      </div>
    </section>
    <div className="grid items-start gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
      <aside className="storefront-filter sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto overscroll-contain hidden rounded-2xl border border-border/60 bg-card p-5 shadow-sm lg:block">{renderFilterPanel("desktop")}</aside>
      <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-2 empty:hidden" aria-label="已选属性">{Object.entries(selectedAttributes).map(([key,value])=><button key={key} type="button" aria-label={`移除${ATTRIBUTE_LABELS[key]}筛选`} className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1.5 text-sm text-primary" onClick={()=>setSelectedAttributes(previous=>{const next={...previous};delete next[key];return next})}>{ATTRIBUTE_LABELS[key]} · {value}<X className="h-3.5 w-3.5"/></button>)}</div>
    <nav aria-label="快捷商品分类" className="flex gap-2 overflow-x-auto pb-2"><button onClick={()=>selectCategory(aiCategoryId)} className={cn("shrink-0 rounded-xl border px-4 py-3 text-sm",selectedCategory===aiCategoryId&&"bg-primary text-primary-foreground")}>{locale==="zh"?"AI 订阅":"AI subscriptions"}</button><button onClick={()=>selectCategory(null)} className={cn("shrink-0 rounded-xl border px-4 py-3 text-sm",!selectedCategory&&"bg-primary text-primary-foreground")}>{locale==="zh"?"全部商品":"All products"}</button>{navigationRoots.filter(root=>root.id!==aiCategoryId).map(root=><button key={root.id} onClick={()=>selectCategory(root.id)} className={cn("shrink-0 rounded-xl border px-4 py-3 text-sm",activeBranch.has(root.id)&&"bg-primary text-primary-foreground")}>{root.name}</button>)}</nav>
    <section id="product-catalog" aria-label={t("home.title")} className="min-w-0 scroll-mt-20">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-black tracking-tight">{selectedCategory===aiCategoryId?(locale==="zh"?"AI 订阅套餐":"AI subscription plans"):(byId.get(selectedCategory||"")?.name||t("home.title"))}</h2><p className="mt-1 text-xs text-muted-foreground">{t("home.productCount").replace("{total}",String(filteredProducts.length)).replace("{stock}",String(filteredProducts.filter(product=>product.stock_available>0).length))}</p></div><div className="flex items-center gap-2"><button type="button" aria-expanded={mobileFiltersOpen} onClick={()=>setMobileFiltersOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-input bg-card px-3 text-sm font-medium shadow-sm lg:hidden"><SlidersHorizontal className="h-4 w-4"/>{t("home.filterTitle")}</button><select aria-label={locale==="zh"?"商品排序":"Sort products"} value={sortBy} onChange={event=>setSortBy(event.target.value as SortKey)} className="h-10 rounded-xl border border-input bg-card px-3 text-sm shadow-sm">{sortOptions.map(option=><option key={option.key} value={option.key}>{option.label}</option>)}</select></div></div>
        {loading?<div className="flex justify-center py-24 text-sm text-muted-foreground">正在加载商品…</div>:loadError?<div className="flex flex-col items-center gap-3 py-24 text-center"><p className="text-sm text-destructive">商品加载失败：{loadError}</p><button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={()=>window.location.reload()}>重新加载</button></div>:filteredProducts.length?<div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">{filteredProducts.map(product=><ProductCard key={product.id} product={{...product,category_path:categoryPath(product.category_id)}}/>)}</div>:<div className="flex flex-col items-center py-24 text-muted-foreground"><Search className="mb-3 h-10 w-10 opacity-20"/><p className="text-sm">{t("home.noProducts")}</p>{hasFilters&&<button type="button" className="mt-4 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent" onClick={resetFilters}>{t("home.clearFilters")}</button>}</div>}
      </section>
      </div>
    </div>
    {mobileFiltersOpen&&<div className="fixed inset-0 z-50 bg-black/45 lg:hidden" onClick={()=>setMobileFiltersOpen(false)}><div role="dialog" aria-modal="true" aria-label={t("home.filterTitle")} className="ml-auto h-full w-[min(88vw,360px)] overflow-y-auto bg-background p-5 shadow-2xl" onClick={event=>event.stopPropagation()}><div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-bold">{t("home.filterTitle")}</h2><button type="button" aria-label={locale==="zh"?"关闭筛选":"Close filters"} onClick={()=>setMobileFiltersOpen(false)} className="rounded-lg p-2 hover:bg-accent"><X className="h-5 w-5"/></button></div>{renderFilterPanel("mobile")}<button type="button" onClick={()=>setMobileFiltersOpen(false)} className="mt-6 h-11 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground">{locale==="zh"?`查看 ${filteredProducts.length} 件商品`:`View ${filteredProducts.length} products`}</button></div></div>}
  </div>
}
