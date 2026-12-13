"use client"

import { EllaixCatalog } from "@/components/admin/ellaix-catalog"
import { RmbRateProvider, RmbReference } from "@/components/store/rmb-reference"



import { useState, useEffect, useCallback, useRef, type RefObject } from "react"
import { Plus, Search, Edit, Trash2, Upload, X, AlertCircle, ChevronDown, EyeOff, Eye, KeyRound, Loader2, ImagePlus, BadgePercent, Boxes, CircleCheckBig, PackageOpen, RotateCcw, ShoppingBag, FileText, PackagePlus, Save, Settings2, Tags, Truck } from "lucide-react"
import { toast } from "sonner"
import Link from "next/link"
import { cn, getCurrencySymbol } from "@/lib/utils"
import { matchesCatalogSearch } from "@/lib/catalog-search"
import { Modal } from "@/components/ui/modal"
import { useLocale } from "@/lib/context"
import { adminProductApi, adminCategoryApi, adminCardKeyApi, currencyApi, withMockFallback } from "@/services/api"
import { mockCategories } from "@/lib/mock-data"
import type { ProductDetail, Category, CurrencyItem, SupplierSource } from "@/types"

const validPriceInput = (value: string) => /^\d*(?:\.\d{0,6})?$/.test(value)

const ATTRIBUTE_OPTIONS = [
  ["region","国家/地区"],["account_age","注册年份/号龄"],["followers","粉丝区间"],["email_type","邮箱类型"],
  ["email_access","邮箱可登录"],["phone_verified","手机验证"],["two_factor","2FA"],["login_format","登录格式"],
  ["protocol","代理协议"],["proxy_type","代理类型"],["dedicated","独享/共享"],["traffic","流量"],["duration","有效期"],["subscription_plan","订阅套餐"],
] as const

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"]
const ALLOWED_IMAGE_ACCEPT = ".jpg,.jpeg,.png,.gif,.webp"

function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return "不支持的图片格式，仅支持 JPG/PNG/GIF/WebP"
  }
  if (file.size > 5 * 1024 * 1024) {
    return "图片大小不能超过 5MB"
  }
  return null
}

export default function AdminProductsPage() {
  const { t } = useLocale()
  const [products, setProducts] = useState<ProductDetail[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [categorySearch, setCategorySearch] = useState("")
  const [categoryFilter, setCategoryFilter] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("")
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const pageSize = 20

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const category = params.get("category")
    if (category) {
      setCategoryFilter(category)
      if (params.get("create") === "1") {
        setFormData(previous => ({ ...previous, category_id: category }))
        setShowModal(true)
      }
    }
  }, [])

  // Modal states
  const [showModal, setShowModal] = useState(false)
  const [editingProduct, setEditingProduct] = useState<ProductDetail | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null)
  const [showImportModal, setShowImportModal] = useState<ProductDetail | null>(null)
  const [continueCreating, setContinueCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [detailUploading, setDetailUploading] = useState(false)
  const [supplierChecking, setSupplierChecking] = useState(false)
  const [hstoraProduct, setHstoraProduct] = useState<Awaited<ReturnType<typeof adminProductApi.checkHstoraProduct>> | null>(null)
  const [supplierSources, setSupplierSources] = useState<SupplierSource[]>([])
  const [specsEnabled, setSpecsEnabled] = useState(false)
  const detailTextareaRef = useRef<HTMLTextAreaElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const categoryRef = useRef<HTMLSelectElement>(null)
  const basePriceRef = useRef<HTMLInputElement>(null)
  const [formErrors, setFormErrors] = useState<Record<string, boolean>>({})

  // Form state
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    detail_md: "",
    category_id: "",
    base_price: "",
    currency: "USDT",
    cover_url: "",
    low_stock_threshold: "10",
    wholesale_enabled: false,
    is_enabled: true,
    initial_sales: "",
    sort_order: "",
    delivery_type: "LOCAL",
    split_purchase_enabled: false,
    supplier_code: "hstora",
    external_product_id: "",
  })
  const [formSpecs, setFormSpecs] = useState<{ id?: string; name: string; price: string; card_key_count?: number }[]>([])
  const [formWholesaleRules, setFormWholesaleRules] = useState<Array<{ min_quantity: string; unit_price: string }>>([])
  const [formAttributes, setFormAttributes] = useState<Array<{ key: string; value: string }>>([])
  const [specDeleteConfirm, setSpecDeleteConfirm] = useState<{ idx: number; name: string; count: number } | null>(null)

  // Import modal state
  const [importSpecId, setImportSpecId] = useState("")
  const [importContent, setImportContent] = useState("")
  const [importing, setImporting] = useState(false)

  const fetchProducts = useCallback(async () => {
    setLoading(true)
    try {
      const data = await withMockFallback(
        () => adminProductApi.getList({
          page,
          page_size: pageSize,
          category_id: categoryFilter || undefined,
          is_enabled: statusFilter ? (statusFilter === "enabled" ? 1 : 0) : undefined,
          keyword: search || undefined,
        }),
        () => {
          // Mock fallback: build PaginatedData<ProductDetail> from mock
          const { mockProducts } = require("@/lib/mock-data")
          const { mockProductDetail } = require("@/lib/mock-data")
          let list = mockProducts.map((p: any) => mockProductDetail(p.id)).filter(Boolean)
          if (categoryFilter) list = list.filter((p: ProductDetail) => p.category_id === categoryFilter)
          if (statusFilter === "enabled") list = list.filter((p: ProductDetail) => p.is_enabled !== false)
          if (statusFilter === "disabled") list = list.filter((p: ProductDetail) => p.is_enabled === false)
          if (search) {
            const kw = search.toLowerCase()
            list = list.filter((p: ProductDetail) => p.title.toLowerCase().includes(kw))
          }
          return { list: list.slice((page - 1) * pageSize, page * pageSize), pagination: { page, page_size: pageSize, total: list.length } }
        }
      )
      setProducts(data.list)
      setTotal(data.pagination.total)
    } catch {
      setProducts([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, categoryFilter, statusFilter, search])

  useEffect(() => {
    async function fetchInitData() {
      try {
        const [cats, curs] = await Promise.all([
          withMockFallback(
            () => adminCategoryApi.getList(),
            () => [...mockCategories]
          ),
          withMockFallback(
            () => currencyApi.getList(),
            () => [
              { code: "CNY", name: "人民币", symbol: "¥" },
              { code: "USD", name: "美元", symbol: "$" },
              { code: "USDT", name: "USDT (TRC-20)", symbol: "$" },
            ] as CurrencyItem[]
          ),
        ])
        setCategories(cats)
        setCurrencies(curs)
      } catch {
        setCategories([])
        setCurrencies([])
      }
    }
    fetchInitData()
  }, [])

  useEffect(() => { fetchProducts() }, [fetchProducts])

  const primarySource = supplierSources[0]
  const checkedPrice = hstoraProduct?.id === formData.external_product_id ? hstoraProduct : null
  const cachedPrice = primarySource?.supplier_code === formData.supplier_code && primarySource.external_product_id === formData.external_product_id && !primarySource.last_error && Number(primarySource.last_checked_at || 0) >= Date.now() / 1000 - 900 ? primarySource : null
  const supplierPrice = checkedPrice ? { amount: checkedPrice.price, currency: checkedPrice.currency } : cachedPrice ? { amount: Number(cachedPrice.cached_price), currency: cachedPrice.currency } : null

  const getCategoryName = (id: string) => { const category=categories.find(c => c.id === id); return category?.path?.join(" / ") || category?.name || "-" }

  const handleEdit = (product: ProductDetail) => {
    setHstoraProduct(null)
    setEditingProduct(product)
    setFormData({
      title: product.title,
      description: product.description || "",
      detail_md: product.detail_md || "",
      category_id: product.category_id,
      base_price: String(product.base_price),
      currency: product.currency || "CNY",
      cover_url: product.cover_url || "",
      low_stock_threshold: String(product.low_stock_threshold ?? 10),
      wholesale_enabled: product.wholesale_enabled === true,
      is_enabled: product.is_enabled !== false,
      initial_sales: String(product.initial_sales ?? ""),
      sort_order: String(product.sort_order ?? ""),
      delivery_type: product.delivery_type || "LOCAL",
      split_purchase_enabled: product.split_purchase_enabled === true,
      supplier_code: product.supplier_code || "generic",
      external_product_id: product.external_product_id || "",
    })
    setSupplierSources(product.supplier_sources?.length ? product.supplier_sources.map(source => ({ ...source, is_enabled: Boolean(source.is_enabled), equivalence_confirmed: Boolean(source.equivalence_confirmed) })) : (product.delivery_type === "API" && product.external_product_id ? [{ supplier_code: product.supplier_code || "hstora", external_product_id: product.external_product_id, display_name: "主货源", priority: 10, is_enabled: true, equivalence_confirmed: true }] : []))
    const specs = product.specs.map(s => ({
      id: s.id,
      name: s.name,
      price: String(s.price),
      card_key_count: s.card_key_count,
    }))
    setFormSpecs(specs)
    setFormWholesaleRules((product.wholesale_rules || []).map(rule => ({ min_quantity: String(rule.min_quantity), unit_price: String(rule.unit_price) })))
    setFormAttributes(product.attributes?.map(attribute => ({ ...attribute })) || [])
    setSpecsEnabled(product.spec_enabled === true)
    setShowModal(true)
  }

  const handleDelete = async (id: string) => {
    try {
      await withMockFallback(
        () => adminProductApi.delete(id),
        () => null
      )
      toast.success("删除成功")
      setShowDeleteConfirm(null)
      await fetchProducts()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "删除失败")
    }
  }

  const handleToggleStatus = async (product: ProductDetail) => {
    try {
      await withMockFallback(
        () => adminProductApi.update(product.id, { is_enabled: product.is_enabled === false }),
        () => null
      )
      toast.success(product.is_enabled === false ? "已上架" : "已下架")
      await fetchProducts()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "操作失败")
    }
  }

  const focusFirstError = (errors: Record<string, boolean>, refMap: Record<string, RefObject<HTMLElement | null>>) => {
    for (const key of Object.keys(errors)) {
      if (errors[key] && refMap[key]?.current) {
        refMap[key].current!.focus()
        refMap[key].current!.scrollIntoView({ behavior: "smooth", block: "center" })
        break
      }
    }
  }

  const categoryPath = categories.find(category => category.id === formData.category_id)?.path?.join(" / ") || ""
  const templateKeys = categoryPath.includes("邮箱") ? ["region","account_age","phone_verified","email_access"]
    : categoryPath.includes("社交") ? ["region","account_age","followers","two_factor","phone_verified"]
    : categoryPath.includes("代理") ? ["region","protocol","proxy_type","dedicated","traffic","duration"]
    : categoryPath.includes("订阅") ? ["region","subscription_plan","duration"]
    : ["region","duration"]
  const visibleAttributeOptions = ATTRIBUTE_OPTIONS.filter(([key]) => templateKeys.includes(key) || formAttributes.some(attribute => attribute.key === key))

  const handleSave = async () => {
    const manualConfirmed = supplierSources.some(source=>source.is_enabled!==false && String(source.delivery_type).toLowerCase()==="manual")
    if (formData.delivery_type==="API" && formData.is_enabled && manualConfirmed &&
      !window.confirm("此商品由供应商人工交付，顾客付款后需要等待，无法即时发货。确认上架？取消可关闭上架开关后保存。")) return

    const errors: Record<string, boolean> = {}
    if (!formData.title.trim()) errors.title = true
    if (!formData.category_id) errors.category_id = true
    if (!specsEnabled && (!formData.base_price || parseFloat(formData.base_price) <= 0)) errors.base_price = true
    if (formData.delivery_type === "API" && (!formData.supplier_code.trim() || !formData.external_product_id.trim())) {
      toast.error("API 发货商品必须填写供应商代码和供应商商品 ID")
      return
    }
    if (formData.delivery_type === "API" && formData.supplier_code === "hstora" && !/^\d+$/.test(formData.external_product_id.trim())) {
      toast.error("请先检测并选择有效的供应商商品")
      return
    }
    if (formData.delivery_type === "API" && supplierSources.length === 0) { toast.error("请至少检测并添加一个供应货源"); return }
    if (formData.delivery_type === "API" && supplierSources.some((source,index) => index > 0 && !Boolean(source.equivalence_confirmed))) { toast.error("请确认所有备用货源与主货源的交付内容完全一致"); return }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      const messages: string[] = []
      if (errors.title) messages.push("商品名称")
      if (errors.category_id) messages.push("商品分类")
      if (errors.base_price) messages.push("基础售价")
      toast.error(`请填写：${messages.join("、")}`)
      focusFirstError(errors, { title: titleRef, category_id: categoryRef, base_price: basePriceRef })
      return
    }
    setFormErrors({})

    if (specsEnabled) {
      const specNames = new Set<string>()
      for (const spec of formSpecs) {
        if (!spec.name.trim()) { toast.error("规格名称不能为空"); return }
        if (!spec.price || parseFloat(spec.price) <= 0) { toast.error(`规格「${spec.name || "未命名"}」价格无效`); return }
        const normalizedName = spec.name.trim()
        if (specNames.has(normalizedName)) { toast.error(`规格名称「${normalizedName}」重复`); return }
        specNames.add(normalizedName)
      }
    }

    const normalizedWholesaleRules = formWholesaleRules
      .map(rule => ({ min_quantity: Number(rule.min_quantity), unit_price: Number(rule.unit_price) }))
      .sort((a, b) => a.min_quantity - b.min_quantity)
    if (formData.wholesale_enabled) {
      if (normalizedWholesaleRules.length === 0) { toast.error("启用量大优惠后，请至少添加一个价格阶梯"); return }
      if (normalizedWholesaleRules.length > 10) { toast.error("每个商品最多设置 10 个价格阶梯"); return }
      const baselinePrices = specsEnabled
        ? formSpecs.map(spec => Number(spec.price)).filter(price => price > 0)
        : [Number(formData.base_price)]
      const baselinePrice = Math.min(...baselinePrices)
      let previousQuantity = 1
      let previousPrice = baselinePrice
      for (const rule of normalizedWholesaleRules) {
        if (!Number.isInteger(rule.min_quantity) || rule.min_quantity < 2) { toast.error("优惠起购数量必须是大于等于 2 的整数"); return }
        if (rule.min_quantity <= previousQuantity) { toast.error("优惠起购数量不能重复"); return }
        if (!(rule.unit_price > 0) || rule.unit_price >= previousPrice) { toast.error("阶梯单价必须逐级降低，并低于上一档价格"); return }
        previousQuantity = rule.min_quantity
        previousPrice = rule.unit_price
      }
    }
    setSaving(true)
    try {
      // Auto-sync base_price = min(spec prices) when specs enabled
      let basePrice = parseFloat(formData.base_price) || 0
      if (specsEnabled && formSpecs.length > 0) {
        const specPrices = formSpecs.map(s => parseFloat(s.price)).filter(p => p > 0)
        if (specPrices.length > 0) {
          basePrice = Math.min(...specPrices)
        }
      }

      const payload = {
        title: formData.title,
        description: formData.description || undefined,
        detail_md: formData.detail_md || undefined,
        category_id: formData.category_id,
        base_price: basePrice,
        currency: formData.currency,
        cover_url: formData.cover_url || undefined,
        low_stock_threshold: parseInt(formData.low_stock_threshold) || 10,
        wholesale_enabled: formData.wholesale_enabled,
        spec_enabled: specsEnabled,
        is_enabled: formData.is_enabled,
        initial_sales: parseInt(formData.initial_sales) || 0,
        sort_order: parseInt(formData.sort_order) || undefined,
        manual_delivery_confirmed: manualConfirmed,
        delivery_type: formData.delivery_type,
        supplier_code: formData.delivery_type === "API" ? formData.supplier_code : undefined,
        external_product_id: formData.delivery_type === "API" ? formData.external_product_id : undefined,
        supplier_sources: formData.delivery_type === "API" ? supplierSources.map((source,index) => ({ ...source, priority: Number(source.priority || (index + 1) * 10), is_enabled: Boolean(source.is_enabled), equivalence_confirmed: index === 0 || Boolean(source.equivalence_confirmed), split_purchase_enabled: formData.split_purchase_enabled })) : undefined,
        attributes: formAttributes.filter(attribute => attribute.key && attribute.value.trim()).map(attribute => ({ key: attribute.key, value: attribute.value.trim() })),
      }

      let productId: string
      if (editingProduct) {
        await withMockFallback(
          () => adminProductApi.update(editingProduct.id, payload),
          () => null
        )
        productId = editingProduct.id
      } else {
        const created = await withMockFallback(
          () => adminProductApi.create(payload),
          () => ({ id: "mock-id" } as ProductDetail)
        )
        productId = created.id
      }

      // Sync specs：仅在多规格启用时执行增删改，停用时仅通过 spec_enabled=false 控制显示，不删除规格
      if (productId && productId !== "mock-id" && specsEnabled) {
        const existingSpecs = editingProduct?.specs || []
        const existingIds = new Set(existingSpecs.map(s => s.id))
        const keepIds = new Set(formSpecs.filter(s => s.id).map(s => s.id!))

        // Delete removed specs (backend will reject if spec has card keys)
        for (const oldSpec of existingSpecs) {
          if (!keepIds.has(oldSpec.id)) {
            try {
              await adminProductApi.deleteSpec(productId, oldSpec.id)
            } catch (err: unknown) {
              // 后端拒绝删除（有卡密）：提示用户但不中断保存流程
              if (err instanceof Error) toast.error(err.message)
            }
          }
        }
        // Update existing + add new specs
        for (const spec of formSpecs) {
          if (spec.id && existingIds.has(spec.id)) {
            const old = existingSpecs.find(s => s.id === spec.id)
            if (old && (old.name !== spec.name || String(old.price) !== spec.price)) {
              try { await adminProductApi.updateSpec(productId, spec.id, { name: spec.name, price: parseFloat(spec.price) }) } catch { /* ignore */ }
            }
          } else {
            try { await adminProductApi.addSpec(productId, { name: spec.name, price: parseFloat(spec.price) }) } catch { /* ignore */ }
          }
        }
      }

      if (productId && productId !== "mock-id") {
        await adminProductApi.setWholesaleRules(productId, {
          rules: formData.wholesale_enabled ? normalizedWholesaleRules : [],
        })
      }

      toast.success("保存成功")
      const keepCreating = continueCreating && !editingProduct
      const category = formData.category_id
      const currency = formData.currency
      handleCloseModal()
      if (keepCreating) {
        setFormData(previous => ({ ...previous, category_id: category, currency }))
        setFormAttributes(templateKeys.map(key => ({ key, value: "" })))
        setShowModal(true)
      }
      await fetchProducts()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  const handleCloseModal = () => {
    setShowModal(false)
    setEditingProduct(null)
    setFormData({ title: "", description: "", detail_md: "", category_id: "", base_price: "", currency: "USDT", cover_url: "", low_stock_threshold: "10", wholesale_enabled: false, is_enabled: true, initial_sales: "", sort_order: "", delivery_type: "LOCAL", split_purchase_enabled: false, supplier_code: "hstora", external_product_id: "" })
    setFormSpecs([])
    setFormWholesaleRules([])
    setFormAttributes([])
    setSpecsEnabled(false)
    setSpecDeleteConfirm(null)
    setFormErrors({})
    setHstoraProduct(null)
    setSupplierSources([])
  }

  const handleCheckHstoraProduct = async (value?: unknown) => {
    const productRef = typeof value === "string" ? value : formData.external_product_id.trim()
    if (!productRef) { toast.error("请输入供应商商品编码或 HStora 商品链接"); return }
    setSupplierChecking(true)
    setHstoraProduct(null)
    try {
      const platform=formData.supplier_code
      const product = await (platform === "ellaix" ? adminProductApi.checkEllaixProduct(productRef) : adminProductApi.checkHstoraProduct(productRef))
      setHstoraProduct(product)
      setSupplierSources(current => {
        const existing = current.findIndex(source => source.external_product_id === product.id && source.supplier_code === platform)
        const next: SupplierSource = { supplier_code: platform, external_product_id: product.id, display_name: product.name, priority: existing >= 0 ? Number(current[existing].priority) : (current.length + 1) * 10, is_enabled: true, equivalence_confirmed: existing === 0 || current.length === 0, cached_stock: product.stock_available ?? 0, cached_price: product.price, currency: product.currency, delivery_type: product.delivery_type, last_checked_at: Math.floor(Date.now() / 1000), last_error: product.integration_warning || null }
        if (existing >= 0) return current.map((source,index) => index === existing ? { ...source, ...next, equivalence_confirmed: source.equivalence_confirmed } : source)
        return [...current,next]
      })
      setFormData(current => ({
        ...current,
        supplier_code: platform,
        external_product_id: supplierSources.length ? current.external_product_id : product.id,
        title: current.title.trim() ? current.title : product.name,
        description: current.description.trim() ? current.description : (product.short_description || product.description),
        detail_md: current.detail_md.trim() ? current.detail_md : (product.description || product.short_description),
      }))
      toast.success("供应商商品检测成功，已填充空白的商品资料")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "供应商商品检测失败")
    } finally {
      setSupplierChecking(false)
    }
  }

  const handleSyncHstoraContent = () => {
    if (!hstoraProduct) return
    setFormData(current => ({
      ...current,
      title: hstoraProduct.name || current.title,
      description: hstoraProduct.short_description || hstoraProduct.description || current.description,
      detail_md: hstoraProduct.description || hstoraProduct.short_description || current.detail_md,
    }))
    setFormErrors(previous => ({ ...previous, title: false }))
    toast.success("已重新同步供应商标题、简介和详情；售价与图片未修改")
  }

  const handleImport = async () => {
    if (!showImportModal || !importContent.trim()) {
      toast.error("请输入卡密内容")
      return
    }
    setImporting(true)
    try {
      const result = await withMockFallback(
        () => adminCardKeyApi.import({
          product_id: showImportModal.id,
          spec_id: importSpecId || null,
          content: importContent,
        }),
        () => {
          const lines = importContent.trim().split("\n").filter(Boolean)
          return { id: "mock", product_id: showImportModal.id, spec_id: importSpecId || null, imported_by: "admin", total_count: lines.length, success_count: lines.length, fail_count: 0, fail_detail: null, created_at: new Date().toISOString() }
        }
      )
      toast.success(`导入成功: ${result.success_count} 条${result.fail_count > 0 ? `，失败 ${result.fail_count} 条` : ""}`)
      setShowImportModal(null)
      setImportContent("")
      setImportSpecId("")
      await fetchProducts()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "导入失败")
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="flex flex-col gap-7">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary"><ShoppingBag className="h-3.5 w-3.5" />商品工作区</div>
          <h1 className="text-2xl font-bold text-foreground">{t("admin.products")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">统一管理商品信息、库存、交付方式与上下架状态</p>
        </div>
        <button
          type="button"
          className="scheme-glow flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          onClick={() => setShowModal(true)}
        >
          <Plus className="h-4 w-4" />
          {t("admin.addProduct")}
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "商品总数", value: total, note: "当前商品目录", icon: Boxes, tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
          { label: "已上架", value: products.filter(item => item.is_enabled !== false).length, note: "本页正常销售", icon: CircleCheckBig, tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
          { label: "库存预警", value: products.filter(item => item.stock_available <= (item.low_stock_threshold ?? 10)).length, note: "缺货或低于阈值", icon: AlertCircle, tone: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
          { label: "累计已售", value: products.reduce((sum, item) => sum + (item.sales_count ?? 0), 0), note: "本页商品销量", icon: ShoppingBag, tone: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
        ].map(({ label, value, note, icon: Icon, tone }) => (
          <div key={label} className="group rounded-2xl border border-border/70 bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-md">
            <div className="flex items-start justify-between gap-4"><div><p className="text-sm font-medium text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-bold tracking-tight">{value.toLocaleString()}</p></div><span className={cn("flex h-11 w-11 items-center justify-center rounded-xl", tone)}><Icon className="h-5 w-5" /></span></div>
            <p className="mt-4 border-t border-border/60 pt-3 text-xs text-muted-foreground">{note}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="font-semibold">筛选与搜索</h2><p className="mt-0.5 text-xs text-muted-foreground">快速定位需要维护的商品</p></div>{(search || categoryFilter || statusFilter) && <button type="button" onClick={() => { setSearch(""); setCategoryFilter(""); setStatusFilter(""); setPage(1) }} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground"><RotateCcw className="h-3.5 w-3.5" />重置筛选</button>}</div>
        <div className="grid gap-3 md:grid-cols-[minmax(260px,1.5fr)_minmax(200px,1fr)_180px]">
        <div className="relative min-w-0">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder={t("admin.searchProduct")}
            className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          />
        </div>
        <div className="relative min-w-0">
          <select
            className="h-11 w-full appearance-none rounded-xl border border-input bg-background pl-3 pr-9 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            value={categoryFilter}
            onChange={(e) => { setCategoryFilter(e.target.value); setPage(1) }}
          >
            <option value="">{t("admin.allCategoriesFilter")}</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.path?.join(" / ") || c.name}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        </div>
        <div className="relative">
          <select
            className="h-11 w-full appearance-none rounded-xl border border-input bg-background pl-3 pr-9 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }}
          >
            <option value="">{t("admin.allStatus")}</option>
            <option value="enabled">{t("admin.active")}</option>
            <option value="disabled">{t("admin.inactive")}</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        </div></div>
      </section>

      <p className="text-xs text-muted-foreground xl:hidden">列表可左右滑动查看价格、库存和操作。长分类名称悬停可查看完整路径。</p>

      {/* Table */}
      {loading ? (
        <div className="flex items-center justify-center py-24">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <div className="flex items-center justify-between gap-4 border-b border-border/60 px-5 py-4"><div><h2 className="font-semibold">商品列表</h2><p className="mt-0.5 text-xs text-muted-foreground">共 {total} 件商品，当前显示 {products.length} 件</p></div><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">第 {page} 页</span></div>
          <div className="overflow-x-auto overscroll-x-contain" role="region" aria-label="商品管理列表，可横向滚动" tabIndex={0}>
            <table className="w-full min-w-[1100px] table-fixed text-sm">
              <colgroup><col className="w-[34%]"/><col className="w-[18%]"/><col className="w-[9%]"/><col className="w-[8%]"/><col className="w-[6%]"/><col className="w-[9%]"/><col className="w-[176px]"/></colgroup>
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.product")}</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.category")}</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.basePrice")}</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.stockLabel")}</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.sold")}</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.statusLabel")}</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">{t("admin.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.id} className="border-b border-border/50 last:border-0 hover:bg-primary/[0.035] transition-colors">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <Link href={`/product/${product.id}`} className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-muted hover:opacity-80 transition-opacity">
                          {product.cover_url ? (
                            <img src={product.cover_url} alt={product.title} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">N/A</div>
                          )}
                        </Link>
                        <div className="flex min-w-0 flex-col">
                          <Link href={`/product/${product.id}`} className="block max-w-full truncate font-semibold text-foreground hover:text-primary hover:underline transition-colors" title={product.title}>
                            {product.title}
                          </Link>
                          {product.stock_available <= (product.low_stock_threshold ?? 10) && product.stock_available > 0 && (
                            <span className="text-xs text-amber-500 flex items-center gap-1">
                              <AlertCircle className="h-3 w-3" />
                              {t("admin.lowStock")}
                            </span>
                          )}
                          {product.delivery_type === "API" && <span className={cn("text-xs",product.supplier_sources?.some(source=>source.last_error)?"text-destructive":"text-muted-foreground")}>{product.supplier_sources?.some(source=>source.last_error)?"货源同步异常":`API 货源 · ${product.supplier_sources?.length||1} 个`}</span>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className="inline-block max-w-full truncate rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground" title={getCategoryName(product.category_id)}>
                        {getCategoryName(product.category_id)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 font-semibold tabular-nums text-foreground">{getCurrencySymbol(product.currency)}{product.base_price}</td>
                    <td className="px-4 py-4">
                      <span className={cn("font-medium", product.stock_available === 0 ? "text-red-500" : product.stock_available <= (product.low_stock_threshold ?? 10) ? "text-amber-500" : "text-foreground")}>
                        {product.supplier_delivery_type==="manual" ? (product.orderable?"可订购":"待确认") : product.stock_available}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-foreground">{product.sales_count ?? 0}</td>
                    <td className="px-4 py-4">
                      <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", product.is_enabled !== false ? "bg-emerald-500/10 text-emerald-600" : "bg-muted text-muted-foreground")}>
                        {product.is_enabled !== false ? t("admin.active") : t("admin.inactive")}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-nowrap items-center justify-end gap-1.5 [&>button]:shrink-0">
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-xl border border-border/70 text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/10 hover:text-primary" title="编辑" aria-label={`编辑 ${product.title}`} onClick={() => handleEdit(product)}>
                          <Edit className="h-4 w-4" />
                        </button>
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-xl border border-border/70 text-muted-foreground transition-colors hover:border-violet-500/30 hover:bg-violet-500/10 hover:text-violet-600" title="导入卡密" aria-label={`为 ${product.title} 导入卡密`} onClick={() => { setShowImportModal(product); setImportSpecId("") }}>
                          <KeyRound className="h-4 w-4" />
                        </button>
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-xl border border-border/70 text-muted-foreground transition-colors hover:border-amber-500/30 hover:bg-amber-500/10 hover:text-amber-600" title={product.is_enabled !== false ? "下架" : "上架"} aria-label={`${product.is_enabled !== false ? "下架" : "上架"} ${product.title}`} onClick={() => handleToggleStatus(product)}>
                          {product.is_enabled !== false ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-xl border border-border/70 text-muted-foreground transition-colors hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive" title="删除" aria-label={`删除 ${product.title}`} onClick={() => setShowDeleteConfirm(product.id)}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {products.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-sm text-muted-foreground"><PackageOpen className="mx-auto mb-3 h-9 w-9 text-muted-foreground/40" /><p className="font-medium text-foreground">暂无匹配商品</p><p className="mt-1">{t("admin.noProductData")}</p></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {total > pageSize && (
            <div className="flex items-center justify-between border-t border-border px-4 py-3">
              <span className="text-sm text-muted-foreground">共 {total} 件商品</span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground disabled:opacity-50">{t("admin.prevPage")}</button>
                <span className="text-sm text-muted-foreground">{page} / {Math.ceil(total / pageSize)}</span>
                <button type="button" disabled={page >= Math.ceil(total / pageSize)} onClick={() => setPage(p => p + 1)} className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground disabled:opacity-50">{t("admin.nextPage")}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {showModal && <RmbRateProvider><Modal open={showModal} onClose={handleCloseModal} className="flex max-h-[92vh] w-[min(1040px,calc(100vw-24px))] max-w-5xl flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between border-b border-border/70 bg-card px-5 py-4 sm:px-6">
              <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><PackagePlus className="h-5 w-5" /></span><div><h2 className="text-lg font-semibold text-foreground">
                {editingProduct ? t("admin.editProduct") : t("admin.addProduct")}
              </h2><p className="text-xs text-muted-foreground">{editingProduct ? "更新商品资料、销售规则与交付配置" : "创建商品并设置价格、库存与交付方式"}</p></div></div>
              <button type="button" aria-label="关闭商品表单" onClick={handleCloseModal} className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-1 flex-col gap-5 overflow-y-auto bg-muted/20 p-4 sm:p-6">
              <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
                <div className="mb-4 flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600"><FileText className="h-4 w-4" /></span><div><h3 className="font-semibold">基础信息</h3><p className="text-xs text-muted-foreground">设置商品名称、简介和所属分类</p></div></div>
                <div className="grid gap-4 lg:grid-cols-2">
              {/* 商品名称 */}
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">{t("admin.productNameReq")}</label>
                <input ref={titleRef} type="text" className={cn("h-10 rounded-lg border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2", formErrors.title ? "border-destructive ring-destructive/20" : "border-input focus:ring-ring")} placeholder="请输入商品名称" value={formData.title} onChange={(e) => { setFormData({ ...formData, title: e.target.value }); setFormErrors(prev => ({ ...prev, title: false })) }} />
              </div>
              {/* 商品简介 */}
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">{t("admin.productBrief")}</label>
                <input type="text" className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" placeholder="简短描述商品特点" value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} />
              </div>
                </div>
              {/* 分类 + 货币类型 */}
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">{t("admin.categoryReq")}</label>
                  <input aria-label="搜索商品分类" placeholder="搜索平台或完整分类路径" value={categorySearch} onChange={event => setCategorySearch(event.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
                  <select ref={categoryRef} className={cn("h-10 rounded-lg border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2", formErrors.category_id ? "border-destructive ring-destructive/20" : "border-input focus:ring-ring")} value={formData.category_id} onChange={(e) => { setFormData({ ...formData, category_id: e.target.value }); setFormErrors(prev => ({ ...prev, category_id: false })) }}>
                    <option value="">请选择分类</option>
                    {categories.filter(c => c.id === formData.category_id || matchesCatalogSearch(c.path?.join(" / ") || c.name, categorySearch)).map(c => <option key={c.id} value={c.id}>{c.path?.join(" / ") || c.name}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">货币类型</label>
                  <select
                    className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    value={formData.currency}
                    onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                  >
                    {[
                      { code: "USDT", symbol: "$" },
                      { code: "CNY", symbol: "￥" },
                      ...currencies.filter(c => !["USDT", "CNY"].includes(c.code)),
                    ].map(c => (
                      <option key={c.code} value={c.code}>{c.code} - {c.symbol}</option>
                    ))}
                  </select>
                </div>
              </div>
              </section>
              {/* 商品属性：用于前台筛选，不影响价格和库存 */}
              <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600"><Tags className="h-4 w-4" /></span><div>
                    <p className="font-semibold text-foreground">商品属性</p>
                    <p className="text-xs text-muted-foreground">地区、年份、粉丝数、验证方式等用于筛选；会改变价格的选项请使用商品规格。</p>
                  </div></div>
                  <button type="button" className="rounded-xl border border-input px-3 py-2 text-xs font-medium text-foreground hover:bg-accent" onClick={() => setFormAttributes(items => { const option = visibleAttributeOptions.find(([key]) => !items.some(item => item.key === key)); return option ? [...items, { key: option[0], value: "" }] : items })}><Plus className="mr-1 inline h-3.5 w-3.5" />添加属性</button>
                </div>
                <div className="space-y-2">
                  <button type="button" className="text-sm text-primary hover:underline" onClick={() => setFormAttributes(previous => [...previous, ...templateKeys.filter(key => !previous.some(attribute => attribute.key === key)).map(key => ({ key, value: "" }))])}>添加当前分类属性模板</button>
                  {formAttributes.map((attribute,index) => (
                    <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] gap-2">
                      <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={attribute.key} onChange={event => setFormAttributes(items => items.map((item,i) => i===index ? {...item,key:event.target.value} : item))}>
                        {visibleAttributeOptions.map(([key,label]) => <option key={key} value={key} disabled={formAttributes.some((item,i)=>i!==index&&item.key===key)}>{label}</option>)}
                      </select>
                      <input className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={attribute.value} onChange={event => setFormAttributes(items => items.map((item,i) => i===index ? {...item,value:event.target.value} : item))} placeholder="例如：美国、2018–2020、100–500" maxLength={100} />
                      <button type="button" className="h-9 rounded-md px-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => setFormAttributes(items => items.filter((_,i)=>i!==index))}><X className="h-4 w-4" /></button>
                    </div>
                  ))}
                  {formAttributes.length === 0 && <p className="py-2 text-center text-xs text-muted-foreground">暂未设置属性</p>}
                </div>
              </section>
              {/* 基础售价 + 封面图片 */}
              <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
                <div className="mb-4 flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600"><Settings2 className="h-4 w-4" /></span><div><h3 className="font-semibold">价格与展示</h3><p className="text-xs text-muted-foreground">配置售价、封面、排序及前台展示数据</p></div></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">{t("admin.basePriceReq")}</label>
                  <input ref={basePriceRef} type="text" inputMode="decimal" className={cn("h-10 rounded-lg border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2", formErrors.base_price ? "border-destructive ring-destructive/20" : "border-input focus:ring-ring")} placeholder="0.000000" value={formData.base_price} onChange={(e) => { if (!validPriceInput(e.target.value)) return; setFormData({ ...formData, base_price: e.target.value }); setFormErrors(prev => ({ ...prev, base_price: false })) }} />
                  {formData.delivery_type === "API" && (supplierPrice && Number.isFinite(supplierPrice.amount) && supplierPrice.amount > 0 ? <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs leading-5 text-muted-foreground"><span>供应商原价：{getCurrencySymbol(supplierPrice.currency)}{supplierPrice.amount.toLocaleString("zh-CN", { maximumFractionDigits: 6 })}</span><RmbReference amount={supplierPrice.amount} currency={supplierPrice.currency} className="inline text-xs" /></p> : <p className="text-xs leading-5 text-muted-foreground">检测商品后显示供应商原价</p>)}
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">{t("admin.coverUrl")}</label>
                  <div className="flex gap-2">
                    <input type="text" className="h-10 flex-1 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" placeholder="https://..." value={formData.cover_url} onChange={(e) => setFormData({ ...formData, cover_url: e.target.value })} />
                    <label className={cn("flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-accent transition-colors", uploading && "pointer-events-none opacity-50")}>
                      {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      上传
                      <input
                        type="file"
                        accept={ALLOWED_IMAGE_ACCEPT}
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0]
                          if (!file) return
                          const err = validateImageFile(file)
                          if (err) { toast.error(err); e.target.value = ""; return }
                          setUploading(true)
                          try {
                            const result = await adminProductApi.uploadImage(file)
                            setFormData(prev => ({ ...prev, cover_url: result.url }))
                            toast.success("上传成功")
                          } catch (err: unknown) {
                            toast.error(err instanceof Error ? err.message : "上传失败")
                          } finally {
                            setUploading(false)
                            e.target.value = ""
                          }
                        }}
                      />
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground">建议 1:1 正方形图片，支持 JPG/PNG/GIF/WebP，用于商品卡和详情页展示</p>
                </div>
              </div>
              {/* 排序权重 + 低库存预警 */}
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">排序权重</label>
                  <input type="number" className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" placeholder="0" value={formData.sort_order} onChange={(e) => setFormData({ ...formData, sort_order: e.target.value })} />
                  <p className="text-xs text-muted-foreground">数字越小越靠前，默认为 0</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">{t("admin.lowStockAlert")}</label>
                  <input type="number" className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" placeholder="10" value={formData.low_stock_threshold} onChange={(e) => setFormData({ ...formData, low_stock_threshold: e.target.value })} />
                </div>
              </div>
              {/* 上架状态 + 初始销量 */}
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">{t("admin.listingStatus")}</label>
                  <div className="flex h-10 items-center gap-2">
                    <button type="button" className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", formData.is_enabled ? "bg-primary" : "bg-muted")} onClick={() => setFormData({ ...formData, is_enabled: !formData.is_enabled })}>
                      <span className={cn("absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", formData.is_enabled && "translate-x-5")} />
                    </button>
                    <span className="text-sm text-muted-foreground">{formData.is_enabled ? "已上架" : "已下架"}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">初始销量</label>
                  <input type="number" className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" placeholder="0" value={formData.initial_sales} onChange={(e) => setFormData({ ...formData, initial_sales: e.target.value })} />
                  <p className="text-xs text-muted-foreground">前台显示销量 = 真实销量 + 初始销量</p>
                </div>
              </div>
              </section>
              {/* 发货方式 */}
              <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
                <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-600"><Truck className="h-4 w-4" /></span><div><h3 className="font-semibold">发货方式</h3><p className="text-xs text-muted-foreground">选择本地卡密自动发货或外部 API 自动采购</p></div></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    className={cn(
                      "rounded-xl border px-3 py-3 text-sm font-medium transition-colors",
                      formData.delivery_type === "LOCAL"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input text-foreground hover:border-primary/30"
                    )}
                    onClick={() => setFormData({ ...formData, delivery_type: "LOCAL" })}
                  >
                    自动发货
                  </button>
                  <button
                    type="button"
                    className={cn(
                      "rounded-xl border px-3 py-3 text-sm font-medium transition-colors",
                      formData.delivery_type === "API"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input text-foreground hover:border-primary/30"
                    )}
                    onClick={() => setFormData({ ...formData, delivery_type: "API" })}
                  >
                    API 自动采购
                  </button>
                </div>
                {formData.delivery_type === "API" && (
                  <div className="mt-1 grid gap-3 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-foreground">供应平台</label>
                      <select className="h-9 rounded-lg border border-input bg-background px-3 text-sm" disabled={supplierChecking} value={formData.supplier_code} onChange={(e) => { setFormData({ ...formData, supplier_code: e.target.value, external_product_id: "", split_purchase_enabled: false }); setSupplierSources([]); setHstoraProduct(null) }}>
                        <option value="hstora">HStora</option>
                        <option value="ellaix">ELLAIXSHOP（异次元店铺）</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-foreground">{formData.supplier_code === "hstora" ? "HStora 商品 ID 或链接" : "ELLAIXSHOP 商品编码"}</label>
                      <div className="flex gap-2">
                        <input className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm" value={formData.external_product_id} onChange={(e) => { setFormData({ ...formData, external_product_id: e.target.value }); setHstoraProduct(null) }} placeholder={formData.supplier_code === "hstora" ? "例如 381 或完整商品链接" : "请从下方商品目录选择，或输入商品编码"} />
                        {["hstora","ellaix"].includes(formData.supplier_code) && (
                          <button type="button" disabled={supplierChecking} onClick={handleCheckHstoraProduct} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-primary px-3 text-sm font-medium text-primary disabled:opacity-50">
                            {supplierChecking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            检测商品
                          </button>
                        )}
                      </div>
                    </div>
                    {formData.supplier_code === "ellaix" && <EllaixCatalog onSelect={code=>{setFormData(current=>({...current,external_product_id:code}));void handleCheckHstoraProduct(code)}} busy={supplierChecking} />}
                    {hstoraProduct && (
                      <div className="col-span-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                        <div className="font-semibold text-foreground">{hstoraProduct.name}</div>
                        <div className="mt-2 grid gap-1 text-muted-foreground sm:grid-cols-3">
                          <span>ID：{hstoraProduct.id}</span>
                          <span>供应价：{getCurrencySymbol(hstoraProduct.currency)}{hstoraProduct.price}</span>
                          <span>实时库存：{hstoraProduct.stock_available ?? "未知（API 未提供数量）"}</span>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">API 原始库存：{JSON.stringify(hstoraProduct.stock_raw)} · 交付方式：{hstoraProduct.delivery_type || "未知"}</p>
                        {hstoraProduct.integration_warning && <p className="mt-2 text-sm text-destructive">{hstoraProduct.integration_warning}</p>}
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <button type="button" onClick={handleSyncHstoraContent} className="font-medium text-primary hover:underline">重新同步标题与介绍</button>
                          <a className="text-primary hover:underline" href={hstoraProduct.product_url} target="_blank" rel="noopener noreferrer">打开供应商网站</a>
                        </div>
                      </div>
                    )}
                    {supplierSources.length > 0 && (
                      <div className="col-span-2 space-y-2 rounded-lg border border-border bg-background p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-foreground">已配置货源（按优先级自动选择）</span>
                          <label className="flex items-center gap-2 text-[11px] font-medium text-foreground"><input type="checkbox" disabled={formData.supplier_code === "ellaix"} checked={formData.split_purchase_enabled} onChange={event => setFormData(current => ({ ...current, split_purchase_enabled: event.target.checked }))} />允许跨货源拆单采购</label>
                        </div>
                        <p className="text-[11px] text-muted-foreground">{formData.split_purchase_enabled ? "前台显示已启用且已确认货源的库存总和；订单会按优先级拆分，最多 10 个子采购。" : "前台仅显示单个货源可独立履约的最高库存；库存不足时整单切换货源。"}</p>
                        {supplierSources.map((source,index) => (
                          <div key={`${source.supplier_code}-${source.external_product_id}`} className="grid gap-2 rounded-lg border border-border/70 p-2 text-xs sm:grid-cols-[1fr_90px_90px_auto] sm:items-center">
                            <div className="min-w-0">
                              <div className="truncate font-medium text-foreground">{index === 0 ? "主货源 · " : `备用 ${index} · `}{source.display_name || `商品 ${source.external_product_id}`}</div>
                              <div className="mt-0.5 text-muted-foreground">ID {source.external_product_id} · 库存 {source.cached_stock ?? 0} · 成本 {getCurrencySymbol(source.currency)}{source.cached_price ?? "-"}</div>
                              {source.last_error && <div className="mt-1 text-destructive">{source.last_error}</div>}
                            </div>
                            <label className="flex items-center gap-1 text-muted-foreground">优先级<input type="number" min="1" className="h-8 w-14 rounded border border-input bg-background px-1" value={source.priority} onChange={event => setSupplierSources(current => current.map((item,i) => i === index ? { ...item, priority: Math.max(1,Number(event.target.value || 1)) } : item))} /></label>
                            <label className="flex items-center gap-1 text-muted-foreground"><input type="checkbox" checked={Boolean(source.is_enabled)} onChange={event => setSupplierSources(current => current.map((item,i) => i === index ? { ...item, is_enabled: event.target.checked } : item))} />启用</label>
                            <button type="button" className="rounded px-2 py-1 text-destructive hover:bg-destructive/10" onClick={() => setSupplierSources(current => {
                              const next = current.filter((_,i) => i !== index).map((item,i) => i === 0 ? { ...item, equivalence_confirmed: true } : item)
                              setFormData(data => ({ ...data, external_product_id: next[0]?.external_product_id || "" }))
                              return next
                            })}>移除</button>
                            {index > 0 && <label className="sm:col-span-4 flex items-start gap-2 rounded bg-amber-500/5 p-2 text-amber-700 dark:text-amber-300"><input className="mt-0.5" type="checkbox" checked={Boolean(source.equivalence_confirmed)} onChange={event => setSupplierSources(current => current.map((item,i) => i === index ? { ...item, equivalence_confirmed: event.target.checked } : item))} /><span>我已确认此备用货源与主货源的商品内容、账号格式和交付质量完全一致</span></label>}
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="col-span-2 text-xs text-muted-foreground">API 密钥只通过服务器环境变量配置，不会保存到商品或发送到浏览器。</p>
                  </div>
                )}
              </section>
              {/* 商品规格 */}
              <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
                <div className="flex items-center justify-between">
                  <div><h3 className="font-semibold text-foreground">商品规格</h3><p className="text-xs text-muted-foreground">为不同周期或版本设置独立价格和库存</p></div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">启用多规格</span>
                    <button type="button" className={cn("relative h-6 w-11 rounded-full transition-colors", specsEnabled ? "bg-primary" : "bg-muted")} onClick={() => {
                      if (specsEnabled) { setSpecsEnabled(false) } else { setSpecsEnabled(true); if (formSpecs.length === 0) setFormSpecs([{ name: "", price: "" }]) }
                    }}>
                      <span className={cn("absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", specsEnabled && "translate-x-5")} />
                    </button>
                  </div>
                </div>
                {/* 多规格启用时：可编辑 */}
                {specsEnabled && (
                  <div className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col gap-2">
                    {formSpecs.map((spec, idx) => (
                      <div key={spec.id || idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          placeholder="规格名称（如：1个月、6个月）"
                          value={spec.name}
                          onChange={(e) => {
                            const next = [...formSpecs]
                            next[idx] = { ...next[idx], name: e.target.value }
                            setFormSpecs(next)
                          }}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          className="h-9 w-32 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          placeholder="价格"
                          value={spec.price}
                          onChange={(e) => {
                            if (!validPriceInput(e.target.value)) return
                            const next = [...formSpecs]
                            next[idx] = { ...next[idx], price: e.target.value }
                            setFormSpecs(next)
                          }}
                        />
                        <button
                          type="button"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                          onClick={() => {
                            const s = formSpecs[idx]
                            if (s.id && s.card_key_count && s.card_key_count > 0) {
                              setSpecDeleteConfirm({ idx, name: s.name, count: s.card_key_count })
                            } else {
                              setFormSpecs(prev => prev.filter((_, i) => i !== idx))
                            }
                          }}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="flex h-9 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-border text-sm text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                      onClick={() => setFormSpecs(prev => [...prev, { name: "", price: "" }])}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      添加规格
                    </button>
                  </div>
                )}
                {/* 多规格停用但有已保存的规格时：只读置灰展示，提示规格和卡密已保留 */}
                {!specsEnabled && formSpecs.length > 0 && formSpecs.some(s => s.id) && (
                  <div className="rounded-lg border border-border bg-muted/30 p-3 flex flex-col gap-2 opacity-60">
                    <p className="text-xs text-muted-foreground">以下规格及其卡密已保留，重新启用多规格后可继续使用</p>
                    {formSpecs.filter(s => s.id).map((spec) => (
                      <div key={spec.id} className="flex items-center gap-2">
                        <span className="h-9 flex-1 rounded-lg border border-input bg-muted px-3 text-sm text-muted-foreground leading-9">{spec.name}</span>
                        <span className="h-9 w-32 rounded-lg border border-input bg-muted px-3 text-sm text-muted-foreground leading-9">{spec.price}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              {/* 量大优惠 */}
              <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex gap-2.5">
                    <div className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary"><BadgePercent className="h-4 w-4" /></div>
                    <div>
                      <label className="text-sm font-semibold text-foreground">量大从优</label>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">按购买数量自动降低单价，购物车和创建订单时会由服务器重新计算。</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={formData.wholesale_enabled}
                    className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", formData.wholesale_enabled ? "bg-primary" : "bg-muted")}
                    onClick={() => {
                      const enabled = !formData.wholesale_enabled
                      setFormData(current => ({ ...current, wholesale_enabled: enabled }))
                      if (enabled && formWholesaleRules.length === 0) setFormWholesaleRules([{ min_quantity: "10", unit_price: "" }])
                    }}
                  >
                    <span className={cn("absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", formData.wholesale_enabled && "translate-x-5")} />
                  </button>
                </div>

                {formData.wholesale_enabled && (
                  <div className="flex flex-col gap-3 border-t border-border pt-3">
                    <div className="grid grid-cols-[1fr_1fr_36px] gap-2 px-1 text-xs font-medium text-muted-foreground">
                      <span>达到数量（件）</span>
                      <span>优惠单价（{formData.currency}）</span>
                      <span />
                    </div>
                    {formWholesaleRules.map((rule, index) => (
                      <div key={index} className="grid grid-cols-[1fr_1fr_36px] items-center gap-2">
                        <input
                          type="number"
                          min="2"
                          step="1"
                          aria-label={`第 ${index + 1} 档起购数量`}
                          className="h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                          placeholder={index === 0 ? "例如 10" : "例如 50"}
                          value={rule.min_quantity}
                          onChange={event => setFormWholesaleRules(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, min_quantity: event.target.value } : item))}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`第 ${index + 1} 档优惠单价`}
                          className="h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                          placeholder="低于上一档"
                          value={rule.unit_price}
                          onChange={event => { if (validPriceInput(event.target.value)) setFormWholesaleRules(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, unit_price: event.target.value } : item)) }}
                        />
                        <button type="button" aria-label={`删除第 ${index + 1} 档优惠`} className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => setFormWholesaleRules(current => current.filter((_, itemIndex) => itemIndex !== index))}><X className="h-4 w-4" /></button>
                      </div>
                    ))}
                    <button
                      type="button"
                      disabled={formWholesaleRules.length >= 10}
                      className="flex h-9 items-center justify-center gap-1 rounded-lg border border-dashed border-border text-sm text-muted-foreground hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => setFormWholesaleRules(current => [...current, { min_quantity: "", unit_price: "" }])}
                    >
                      <Plus className="h-3.5 w-3.5" />添加价格阶梯
                    </button>
                    <div className="rounded-lg bg-background px-3 py-2 text-xs leading-5 text-muted-foreground">
                      示例：设置“10 件 / {getCurrencySymbol(formData.currency)}0.30、50 件 / {getCurrencySymbol(formData.currency)}0.287”，客户买 50 件时整单每件按 {getCurrencySymbol(formData.currency)}0.287 计算。价格必须随数量增加逐级降低。
                      {specsEnabled && <span className="mt-1 block text-amber-600 dark:text-amber-400">当前为多规格商品：这些阶梯价格会对所有规格统一生效，并且必须低于最低规格价。</span>}
                    </div>
                  </div>
                )}
              </section>
              {/* 详细说明（放在最底部） */}
              <section className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
                <div className="flex items-center justify-between">
                  <div><h3 className="font-semibold text-foreground">{t("admin.detailMd")}</h3><p className="text-xs text-muted-foreground">支持 Markdown，可插入图片完善商品详情</p></div>
                  <label className={cn("flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors", detailUploading && "pointer-events-none opacity-50")}>
                    {detailUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                    插入图片
                    <input
                      type="file"
                      accept={ALLOWED_IMAGE_ACCEPT}
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        const err = validateImageFile(file)
                        if (err) { toast.error(err); e.target.value = ""; return }
                        setDetailUploading(true)
                        try {
                          const result = await adminProductApi.uploadImage(file)
                          const textarea = detailTextareaRef.current
                          const mdImage = `![${file.name}](${result.url})`
                          if (textarea) {
                            const start = textarea.selectionStart
                            const end = textarea.selectionEnd
                            const text = formData.detail_md
                            const before = text.substring(0, start)
                            const after = text.substring(end)
                            const newText = before + (before.length > 0 && !before.endsWith("\n") ? "\n" : "") + mdImage + "\n" + after
                            setFormData(prev => ({ ...prev, detail_md: newText }))
                            requestAnimationFrame(() => {
                              const newPos = before.length + (before.length > 0 && !before.endsWith("\n") ? 1 : 0) + mdImage.length + 1
                              textarea.selectionStart = textarea.selectionEnd = newPos
                              textarea.focus()
                            })
                          } else {
                            setFormData(prev => ({ ...prev, detail_md: prev.detail_md + (prev.detail_md ? "\n" : "") + mdImage + "\n" }))
                          }
                          toast.success("图片已插入")
                        } catch (err: unknown) {
                          toast.error(err instanceof Error ? err.message : "上传失败")
                        } finally {
                          setDetailUploading(false)
                          e.target.value = ""
                        }
                      }}
                    />
                  </label>
                </div>
                <textarea
                  ref={detailTextareaRef}
                  className="min-h-48 rounded-xl border border-input bg-background px-4 py-3 text-sm text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-ring"
                  placeholder={"支持 Markdown 格式编辑\n# 标题  ## 二级标题  ### 三级标题\n**粗体**  *斜体*  空一行为段落换行\n![图片描述](图片URL) — 可点击上方「插入图片」自动生成"}
                  value={formData.detail_md}
                  onChange={(e) => setFormData({ ...formData, detail_md: e.target.value })}
                />
              </section>
            </div>
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/70 bg-card px-5 py-4 sm:px-6"><p className="hidden text-xs text-muted-foreground sm:block">带 * 的项目为必填项，请确认信息后保存</p><div className="ml-auto flex gap-3">
              <button type="button" className="h-10 rounded-xl border border-input bg-transparent px-4 text-sm font-medium text-foreground hover:bg-accent transition-colors" onClick={handleCloseModal}>{t("admin.cancel")}</button>
              {!editingProduct && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={continueCreating} onChange={event => setContinueCreating(event.target.checked)} />保存后继续上架同类商品</label>}
              <button type="button" className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50" onClick={handleSave} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? t("admin.saving") : t("admin.save")}</button>
            </div>
            </div>
      </Modal></RmbRateProvider>}

      {/* Delete Confirmation */}
      <Modal open={showDeleteConfirm !== null} onClose={() => setShowDeleteConfirm(null)} className="max-w-md">
            <div className="flex flex-col gap-4 p-6">
              <div className="flex items-start gap-3">
                <div className="rounded-full bg-destructive/10 p-2"><AlertCircle className="h-5 w-5 text-destructive" /></div>
                <div className="flex-1">
                  <h3 className="text-base font-semibold text-foreground">{t("admin.deleteConfirm")}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{t("admin.deleteProductMsg")}</p>
                </div>
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" className="rounded-lg border border-input bg-transparent px-4 py-2 text-sm font-medium text-foreground hover:bg-accent transition-colors" onClick={() => setShowDeleteConfirm(null)}>{t("admin.cancel")}</button>
                <button type="button" className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90 transition-colors" onClick={() => showDeleteConfirm && handleDelete(showDeleteConfirm)}>{t("admin.delete")}</button>
              </div>
            </div>
      </Modal>

      {/* Spec Delete Confirmation */}
      <Modal open={specDeleteConfirm !== null} onClose={() => setSpecDeleteConfirm(null)} className="max-w-md">
            <div className="flex flex-col gap-4 p-6">
              <div className="flex items-start gap-3">
                <div className="rounded-full bg-destructive/10 p-2"><AlertCircle className="h-5 w-5 text-destructive" /></div>
                <div className="flex-1">
                  <h3 className="text-base font-semibold text-foreground">确认删除规格</h3>
                  {specDeleteConfirm && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      规格「{specDeleteConfirm.name}」下有 <span className="font-medium text-foreground">{specDeleteConfirm.count}</span> 个有效卡密，删除后可用卡密将自动作废，已售卡密保留在订单记录中。确认删除？
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" className="rounded-lg border border-input bg-transparent px-4 py-2 text-sm font-medium text-foreground hover:bg-accent transition-colors" onClick={() => setSpecDeleteConfirm(null)}>取消</button>
                <button type="button" className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90 transition-colors" onClick={() => {
                  if (specDeleteConfirm) {
                    setFormSpecs(prev => prev.filter((_, i) => i !== specDeleteConfirm.idx))
                    setSpecDeleteConfirm(null)
                  }
                }}>确认删除</button>
              </div>
            </div>
      </Modal>

      {/* Import Card Keys Modal */}
      <Modal open={showImportModal !== null} onClose={() => setShowImportModal(null)} className="max-w-2xl">
            <div className="border-b border-border px-6 py-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-foreground">{t("admin.importKeys")} — {showImportModal?.title}</h2>
              <button type="button" onClick={() => setShowImportModal(null)} className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-col gap-5 p-6">
              {showImportModal && showImportModal.specs.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-foreground">{t("admin.selectSpec")}</label>
                  <select className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring" value={importSpecId} onChange={(e) => setImportSpecId(e.target.value)}>
                    <option value="">默认规格</option>
                    {showImportModal.specs.map((spec) => (
                      <option key={spec.id} value={spec.id}>{spec.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">{t("admin.importContent")}</label>
                <textarea className="min-h-48 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground font-mono break-all focus:outline-none focus:ring-2 focus:ring-ring" placeholder={"请输入卡密，每行一个\n例如：\nXXXX-YYYY-ZZZZ-AAAA\nBBBB-CCCC-DDDD-EEEE"} value={importContent} onChange={(e) => setImportContent(e.target.value)} />
              </div>
              <p className="text-xs text-muted-foreground">提示：支持批量导入，每行一个卡密。导入后会自动增加对应的库存数量。</p>
            </div>
            <div className="flex justify-end gap-3 border-t border-border px-6 py-4">
              <button type="button" className="rounded-lg border border-input bg-transparent px-4 py-2 text-sm font-medium text-foreground hover:bg-accent transition-colors" onClick={() => setShowImportModal(null)}>{t("admin.cancel")}</button>
              <button type="button" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50" onClick={handleImport} disabled={importing}>{importing ? t("admin.saving") : t("admin.import")}</button>
            </div>
      </Modal>
    </div>
  )
}
