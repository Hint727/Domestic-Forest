"use client"

import { useEffect, useMemo, useState } from "react"
import { Package, ChevronDown, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react"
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
    ? (searchQuery.trim() ? null : "service-chatgpt")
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

  useEffect(() => {
    if (!mobileFiltersOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const close = (event:KeyboardEvent) => {
      if (event.key==="Escape") setMobileFiltersOpen(false)
    }
    window.addEventListener("keydown",close)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener("keydown",close)
    }
  }, [mobileFiltersOpen])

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
  const activeRoot = navigationRoots.find(category => activeBranch.has(category.id))
  const quickCategories = activeRoot ? children(activeRoot.id) : []
  const categoryPath=(categoryId:string)=>{const path:string[]=[];let current=byId.get(categoryId);while(current&&path.length<3){path.unshift(current.name);current=current.parent_id?byId.get(current.parent_id):undefined}return path.join(" / ")}

  const selectedCategoryIds=useMemo(()=>{if(!selectedCategory)return null;const descendants=new Set<string>([selectedCategory]);let changed=true;while(changed){changed=false;for(const category of categories)if(category.parent_id&&descendants.has(category.parent_id)&&!descendants.has(category.id)){descendants.add(category.id);changed=true}}return descendants},[categories,selectedCategory])
  const attributeGroups=useMemo(()=>{const map=new Map<string,Set<string>>();for(const product of products){for(const attribute of product.attributes||[]){if(!ATTRIBUTE_LABELS[attribute.key])continue;const values=map.get(attribute.key)||new Set<string>();values.add(attribute.value);map.set(attribute.key,values)}}return [...map.entries()].map(([key,values])=>({key,values:[...values]}))},[products,selectedCategoryIds])

  const filteredProducts=useMemo(()=>{let result=[...products];result=result.filter(product=>Object.entries(selectedAttributes).every(([key,value])=>product.attributes?.some(attribute=>attribute.key===key&&attribute.value===value)));if(searchQuery.trim()){const query=searchQuery.trim().toLowerCase();result=result.filter(product=>matchesCatalogSearch(`${product.title} ${product.description||""} ${categoryPath(product.category_id)} ${(product.attributes||[]).map(attribute=>attribute.value).join(" ")}`,query))}if(inStockOnly)result=result.filter(product=>product.stock_available>0);if(sortBy==="hot")result.sort((a,b)=>((b.sales_count||0)+(b.initial_sales||0))-((a.sales_count||0)+(a.initial_sales||0)));if(sortBy==="price_low")result.sort((a,b)=>a.base_price-b.base_price);if(sortBy==="price_high")result.sort((a,b)=>b.base_price-a.base_price);if(sortBy==="new")result.sort((a,b)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime());result.sort((a,b)=>Number(b.stock_available>0)-Number(a.stock_available>0));return result},[products,selectedCategoryIds,selectedAttributes,searchQuery,sortBy,inStockOnly,priceMin,priceMax])

  const resetFilters=()=>{setSelectedAttributes({});setSearchQuery("");setInStockOnly(false);setPriceMin("");setPriceMax("")}
  const hasFilters=Boolean(selectedCategory||Object.keys(selectedAttributes).length>0||searchQuery||inStockOnly)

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
  const toggleRoot = (id:string) => {
    if (!expandedRoots.has(id)) {
      selectCategory(id)
      return
    }
    setExpandedRoots(previous => {
      const next = new Set(previous)
      const removeBranch = (categoryId:string) => {
        next.delete(categoryId)
        children(categoryId).forEach(child => removeBranch(child.id))
      }
      removeBranch(id)
      return next
    })
  }
  const sectionDefinitions = [
    {id:"service-chatgpt",name:"ChatGPT",aliases:["chatgpt","openai","gpt"]},
    {id:"service-claude",name:"Claude",aliases:["claude"]},
    {id:"service-gemini",name:"Gemini",aliases:["gemini"]},
    {id:"service-grok",name:"Grok",aliases:["grok"]},
    {id:"service-muse",name:"Muse",aliases:["muse"]},
    {id:"platform-gmail",name:locale==="zh"?"谷歌邮箱":"Gmail",aliases:["gmail","谷歌邮箱","google mail"]},
    {id:"platform-outlook",name:locale==="zh"?"微软邮箱":"Microsoft mail",aliases:["outlook","hotmail","微软邮箱"]},
    {id:"other-email",name:locale==="zh"?"其他邮箱":"Other email",aliases:[]},
    {id:"catalog-social",name:locale==="zh"?"社交媒体账号":"Social media accounts",aliases:[]},
  ]
  const productSection = (product:ProductCardType) => {
    const visited = new Set<string>()
    let category = byId.get(product.category_id)
    let isEmail = false
    while (category && !visited.has(category.id)) {
      visited.add(category.id)
      const name = category.name.toLowerCase()
      const definition = sectionDefinitions.find(section =>
        section.id===category!.id || section.aliases.some(alias=>name.includes(alias))
      )
      if (definition) return definition.id
      if (category.id==="catalog-email") isEmail=true
      category=category.parent_id?byId.get(category.parent_id):undefined
    }
    return isEmail?"other-email":null
  }
  const sectionIconUrl = (sectionId:string) => {
    const definition = sectionDefinitions.find(section=>section.id===sectionId)
    const category = byId.get(sectionId) || categories.find(category=>
      definition?.aliases.some(alias=>category.name.toLowerCase().includes(alias))
    )
    return category?.icon_url?.trim() || ""
  }
  const sections = sectionDefinitions.map(category=>({
    category,
    products:filteredProducts.filter(product=>productSection(product)===category.id)
  })).filter(section=>sectionIconUrl(section.category.id) ||
    products.some(product=>productSection(product)===section.category.id))

  const visibleProducts = sections.flatMap(section=>section.products)

  useEffect(() => {
    let frame = 0
    const updateActiveSection = () => {
      frame = 0
      const elements = [...document.querySelectorAll<HTMLElement>('[id^="catalog-section-"]')]
      if (!elements.length) return
      const current = elements.filter(element=>element.getBoundingClientRect().top<=140).at(-1) || elements[0]
      setSelectedCategory(current.id.replace("catalog-section-",""))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updateActiveSection)
    }
    window.addEventListener("scroll",onScroll,{passive:true})
    window.addEventListener("resize",onScroll)
    onScroll()
    return () => {
      window.removeEventListener("scroll",onScroll)
      window.removeEventListener("resize",onScroll)
      cancelAnimationFrame(frame)
    }
  }, [loading, searchQuery, inStockOnly, products])

  const renderSectionIcon = (sectionId:string) => {
    const cover = sectionIconUrl(sectionId) || products.find(product=>productSection(product)===sectionId && product.cover_url)?.cover_url
    return <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-background">
      {cover ? <img src={cover} alt="" className="h-full w-full object-contain p-1" onError={event=>{event.currentTarget.style.display="none"}}/> : <Package aria-hidden="true" className="h-4 w-4 text-muted-foreground"/>}
    </span>
  }
  const scrollToSection = (id:string) => {
    setSelectedCategory(id)
    document.getElementById(`catalog-section-${id}`)?.scrollIntoView({behavior:"smooth",block:"start"})
    setMobileFiltersOpen(false)
  }

  const renderFilterPanel=(prefix:string)=> <div className="space-y-5">
    <div><label htmlFor={`${prefix}-catalog-search`} className="mb-2 block text-sm font-semibold">{locale==="zh"?"搜索":"Search"}</label><div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/><input id={`${prefix}-catalog-search`} value={searchQuery} onChange={event=>setSearchQuery(event.target.value)} placeholder={t("home.search")} className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-9 text-sm outline-none focus:ring-2 focus:ring-ring"/>{searchQuery&&<button type="button" aria-label={locale==="zh"?"清除搜索":"Clear search"} onClick={()=>setSearchQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent"><X className="h-3.5 w-3.5"/></button>}</div></div>
    <div><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold">{locale==="zh"?"商品分类":"Categories"}</h2></div><nav aria-label={locale==="zh"?"商品分类":"Product categories"} className="max-h-[min(48dvh,28rem)] space-y-1 overflow-y-auto overscroll-contain">
      {sections.map(({category,products:items})=><button type="button" key={category.id}
        onClick={()=>scrollToSection(category.id)}
        aria-current={selectedCategory===category.id?"true":undefined}
        className={cn("flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors",selectedCategory===category.id?"bg-primary text-primary-foreground":"hover:bg-accent")}>
        <span className="flex min-w-0 items-center gap-2.5">{renderSectionIcon(category.id)}<span className="truncate">{category.name}</span></span><span className="rounded-full bg-background/20 px-2 py-0.5 text-xs tabular-nums">{items.length}</span>
      </button>)}
    </nav></div>
    {attributeGroups.length>0&&<div><h2 className="mb-2 text-sm font-semibold">{locale==="zh"?"属性筛选":"Attributes"}</h2><div className="space-y-2">{attributeGroups.map(group=><select aria-label={ATTRIBUTE_LABELS[group.key]} key={group.key} value={selectedAttributes[group.key] || ""} onChange={event=>setSelectedAttributes(previous=>{const next={...previous};if(event.target.value)next[group.key]=event.target.value;else delete next[group.key];return next})} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="">{ATTRIBUTE_LABELS[group.key]}</option>{group.values.map(value=><option key={value} value={value}>{value}</option>)}</select>)}</div></div>}
    <details className="border-t border-border pt-3">
      <summary className="cursor-pointer py-2 text-sm font-medium text-muted-foreground">{locale==="zh"?"库存筛选":"Availability"}{inStockOnly && <span className="ml-2 text-xs text-primary">{locale==="zh"?"已开启":"Active"}</span>}</summary>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={inStockOnly} onChange={event=>setInStockOnly(event.target.checked)} className="h-4 w-4 rounded border-input accent-primary"/>{t("home.filterInStock")}</label>
    </details>
  </div>

  return <div className="mx-auto flex w-full max-w-[1300px] flex-col gap-7">
    <section className="storefront-hero relative isolate flex min-h-[320px] overflow-hidden rounded-[1.75rem] border border-white/10 bg-cover bg-center px-6 py-10 text-white shadow-2xl shadow-slate-950/10 sm:min-h-[340px] sm:px-10 sm:py-10 lg:min-h-[364px] lg:px-12" style={config?.hero_background_url?{backgroundImage:`url(${JSON.stringify(config.hero_background_url)})`}:undefined}>
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(3,7,18,.94),rgba(8,20,42,.78)_55%,rgba(8,20,42,.38))]"/>
      <div className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full bg-primary/30 blur-3xl"/>
      <div className="relative flex w-full max-w-2xl flex-1 flex-col justify-between">
        <div>
          <h1 className="text-[1.875rem] font-bold leading-[1.15] tracking-[-0.03em] text-white sm:text-[2.5rem] lg:text-[3rem]">{config?.site_slogan || ""}</h1>
          <p className="mt-3 max-w-lg text-sm leading-6 text-white/70 sm:text-[15px]">{config?.site_description || ""}</p>
        </div>
        <div className="mt-7 flex flex-wrap gap-2.5">
          <a onClick={()=>resetFilters()} href="#product-catalog" className="inline-flex min-h-11 items-center justify-center lg:min-h-[38px] lg:h-[38px] rounded-[10px] bg-white px-4 py-2.5 text-[13px] font-semibold lg:px-3.5 lg:py-0 lg:text-[13px] text-slate-950 shadow-sm transition-transform hover:-translate-y-0.5">{locale==="zh"?"浏览全部商品":"Browse all products"}<ChevronRight className="ml-1.5 h-4 w-4"/></a>
          <a href="/order/query" className="inline-flex min-h-11 items-center justify-center lg:min-h-[38px] lg:h-[38px] rounded-[10px] border border-white/20 bg-white/10 px-4 py-2.5 text-[13px] font-semibold lg:px-3.5 lg:py-0 lg:text-[13px] text-white backdrop-blur transition-colors hover:bg-white/20">{locale==="zh"?"查询订单":"Track order"}</a>
          {homepageTelegram&&<a href={homepageTelegram} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center lg:min-h-[38px] lg:h-[38px] gap-1.5 rounded-[10px] border border-white/20 bg-white/10 px-4 py-2.5 text-[13px] font-semibold lg:px-3.5 lg:py-0 lg:text-[13px] text-white backdrop-blur transition-colors hover:bg-white/20"><img src="/images/telegram.png" alt="" className="h-4 w-4"/><span>{directTelegram?t("order.contactTelegram"):t("home.joinTelegram")}</span></a>}
        </div>
      </div>
    </section>
    <div className="grid items-start gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
      <aside className="storefront-filter sticky top-24 hidden rounded-2xl border border-border/60 bg-card p-5 shadow-sm lg:block">{renderFilterPanel("desktop")}</aside>
      <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-2 empty:hidden" aria-label="已选属性">{Object.entries(selectedAttributes).map(([key,value])=><button key={key} type="button" aria-label={`移除${ATTRIBUTE_LABELS[key]}筛选`} className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1.5 text-sm text-primary" onClick={()=>setSelectedAttributes(previous=>{const next={...previous};delete next[key];return next})}>{ATTRIBUTE_LABELS[key]} · {value}<X className="h-3.5 w-3.5"/></button>)}</div>
    <section id="product-catalog" aria-label={t("home.title")} className="min-w-0 scroll-mt-20">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-black tracking-tight">{locale==="zh"?"商品目录":"Catalog"}</h2><p className="mt-1 text-xs text-muted-foreground">{t("home.productCount").replace("{total}",String(visibleProducts.length)).replace("{stock}",String(visibleProducts.filter(product=>product.stock_available>0).length))}</p></div><div className="flex items-center gap-2"><button type="button" aria-expanded={mobileFiltersOpen} onClick={()=>setMobileFiltersOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-input bg-card px-3 text-sm font-medium shadow-sm lg:hidden"><SlidersHorizontal className="h-4 w-4"/>{t("home.filterTitle")}</button></div></div>
        {loading?<div className="flex justify-center py-24 text-sm text-muted-foreground">正在加载商品…</div>:loadError?<div className="flex flex-col items-center gap-3 py-24 text-center"><p className="text-sm text-destructive">商品加载失败：{loadError}</p><button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={()=>window.location.reload()}>重新加载</button></div>:sections.length?<div className="space-y-10">{sections.map(({category,products:items})=>
          <section key={category.id} id={`catalog-section-${category.id}`} className="scroll-mt-28">
            <div className="mb-4 flex items-center gap-3 border-b border-border pb-3">
              {renderSectionIcon(category.id)}<h3 className="text-xl font-bold">{category.name}</h3>
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{items.length}</span>
            </div>
            {items.length ? <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4">{items.map(product=><ProductCard key={product.id} product={{...product,category_path:categoryPath(product.category_id)}}/>)}</div> : <p className="py-6 text-sm text-muted-foreground">{t("home.noProducts")}</p>}
          </section>)}</div>:<div className="flex flex-col items-center py-24 text-muted-foreground"><Search className="mb-3 h-10 w-10 opacity-20"/><p className="text-sm">{t("home.noProducts")}</p>{hasFilters&&<button type="button" className="mt-4 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent" onClick={resetFilters}>{t("home.clearFilters")}</button>}</div>}
      </section>
      </div>
    </div>
    {mobileFiltersOpen&&<div className="fixed inset-0 z-50 bg-black/45 lg:hidden" onClick={()=>setMobileFiltersOpen(false)}><div role="dialog" aria-modal="true" aria-label={t("home.filterTitle")} className="ml-auto h-[100dvh] w-[min(92vw,360px)] overflow-y-auto overscroll-contain bg-background p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl" onClick={event=>event.stopPropagation()}><div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-bold">{t("home.filterTitle")}</h2><button type="button" aria-label={locale==="zh"?"关闭筛选":"Close filters"} onClick={()=>setMobileFiltersOpen(false)} className="rounded-lg p-2 hover:bg-accent"><X className="h-5 w-5"/></button></div>{renderFilterPanel("mobile")}<button type="button" onClick={()=>setMobileFiltersOpen(false)} className="mt-6 h-11 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground">{locale==="zh"?`查看 ${visibleProducts.length} 件商品`:`View ${visibleProducts.length} products`}</button></div></div>}
  </div>
}
