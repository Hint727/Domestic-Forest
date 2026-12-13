import type {
  ApiResponse,
  PaginatedData,
  UserProfile,
  OrderBrief,
  OrderDetail,
  OrderStatus,
  PointRecord,
  PointsData,
  ProductCard,
  ProductDetail,
  ProductSpec,
  Category,
  Cart,
  CreateOrderRequest,
  CreateCartOrderRequest,
  CreateOrderResult,
  DeliverResult,
  SiteConfig,
  SiteConfigKV,
  DashboardStats,
  SalesTrend,
  CardKeyStockSummary,
  CardKeyListItem,
  CardImportBatch,
  OrderCardKey,
  AdminUserItem,
  AdminOrderItem,
  PaymentChannelItem,
  OperationLog,
  RiskConfig,
  WholesaleRule,
  CaptchaResult,
  AuthResult,
  CurrencyItem,
  TxidVerifyResult,
} from "@/types"

// ============================================================
// Config
// ============================================================

const API_BASE = "/api"

export interface PurchasePolicy {
  enabled:boolean; single_enabled:boolean; single_micros:number; hour_enabled:boolean; hour_micros:number;
  day_enabled:boolean; day_micros:number; breaker_enabled:boolean; burst_count:number; burst_seconds:number; failure_count:number;
}
export interface PurchaseSafetyState {
  config:PurchasePolicy; configured:boolean; secret_ready:boolean; tripped_at:number|null; trip_reason:string|null;
  usage:{hour_micros:number;day_micros:number;uncertain_count:number|null};
  alerts:Array<{code:string;message:string;order_id:string|null;created_at:number}>;
}
export const purchaseSafetyApi={
  get:()=>request<PurchaseSafetyState>("/admin/security/purchase"),
  balance:()=>request<{balance:number;pending_balance:number;currency:string}>("/admin/security/purchase/balance"),
  save:(config:PurchasePolicy)=>request<PurchaseSafetyState>("/admin/security/purchase",{method:"PUT",body:JSON.stringify(config)}),
  reset:(reason:string)=>request<PurchaseSafetyState>("/admin/security/purchase/reset",{method:"POST",body:JSON.stringify({reason})}),
}

// ============================================================
// Error
// ============================================================

class ApiError extends Error {
  code: number
  params?: Record<string, string | number>
  constructor(code: number, message: string, params?: Record<string, string | number>) {
    super(message)
    this.code = code
    this.params = params
    this.name = "ApiError"
  }
}

// ============================================================
// Token management
// ============================================================

export function setToken(_token: string) {
  // 登录令牌由同域代理写入 HttpOnly Cookie，JavaScript 不再持有令牌。
  localStorage.removeItem("auth_token")
}

export function clearToken() {
  localStorage.removeItem("auth_token")
  if (typeof window !== "undefined") void fetch("/api/auth/logout", { method: "POST", keepalive: true }).catch(() => undefined)
}

/**
 * JWT 过期/无效时：清除本地登录态，跳转登录页
 * 使用防抖避免多个并发请求同时触发多次跳转
 */
let redirecting = false
function handleUnauthorized() {
  if (typeof window === "undefined" || redirecting) return
  redirecting = true
  clearToken()
  localStorage.removeItem("userProfile")
  const currentPath = window.location.pathname
  // 已经在登录页则不再跳转
  if (currentPath === "/login") {
    redirecting = false
    return
  }
  window.location.href = `/login?redirect=${encodeURIComponent(currentPath)}`
}

// ============================================================
// Session Token (guest cart)
// ============================================================

function getSessionToken(): string | null {
  if (typeof window !== "undefined") localStorage.removeItem("session_token")
  return null
}

function setSessionToken(_token: string) {
  localStorage.removeItem("session_token")
}

export function clearSessionToken() {
  localStorage.removeItem("session_token")
}

// ============================================================
// Query builder
// ============================================================

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      sp.set(key, String(value))
    }
  }
  return sp.toString()
}

// ============================================================
// Device Fingerprint
// ============================================================

let cachedDeviceId: string | null = null

async function ensureDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId
  if (typeof window === "undefined") return ""
  try {
    const { getDeviceId } = await import("@/lib/fingerprint")
    cachedDeviceId = await getDeviceId()
    return cachedDeviceId
  } catch {
    return ""
  }
}

// 启动时异步预热，不阻塞首屏
if (typeof window !== "undefined") {
  ensureDeviceId()
}

// ============================================================
// Turnstile token（模块级别，由页面组件设置）
// ============================================================

let pendingTurnstileToken: string | null = null
let pendingTurnstileAt = 0
let pendingTurnstileScene: string | undefined

/** 设置 Turnstile token（在调用受保护 API 前由页面组件调用） */
export function setTurnstileHeaders(token: string, scene?: string) {
  if(!token && scene && pendingTurnstileScene && scene !== pendingTurnstileScene)return
  pendingTurnstileScene = scene
  pendingTurnstileToken = token
  pendingTurnstileAt = Date.now()
}

/** 消费并清除 Turnstile token（request 内部使用） */
function consumeTurnstileToken(scene?: string): string | null {
  if(pendingTurnstileScene && pendingTurnstileScene !== scene)return null
  const t = Date.now() - pendingTurnstileAt < 280000 ? pendingTurnstileToken : null
  pendingTurnstileToken = null
  if (t && typeof window !== "undefined") window.dispatchEvent(new Event("forest-turnstile-consumed"))
  return t
}

// ============================================================
// Core request
// ============================================================

const GET_TIMEOUT_MS = 12_000
const GET_RETRY_DELAY_MS = 350

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function fetchWithGetRetry(url: string, options: RequestInit): Promise<Response> {
  const method = (options.method || "GET").toUpperCase()
  const maxAttempts = method === "GET" ? 2 : 1

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), GET_TIMEOUT_MS)
    const externalSignal = options.signal
    const abortFromExternal = () => controller.abort(externalSignal?.reason)
    externalSignal?.addEventListener("abort", abortFromExternal, { once: true })
    if(externalSignal?.aborted)controller.abort(externalSignal.reason)

    try {
      const response = await fetch(url, { ...options, signal: controller.signal })
      if (attempt < maxAttempts && [502, 503, 504].includes(response.status)) {
        await wait(GET_RETRY_DELAY_MS)
        continue
      }
      return response
    } catch (error) {
      if (externalSignal?.aborted || attempt >= maxAttempts) throw error
      await wait(GET_RETRY_DELAY_MS)
    } finally {
      clearTimeout(timeout)
      externalSignal?.removeEventListener("abort", abortFromExternal)
    }
  }

  throw new TypeError("API request failed")
}

export function hasTurnstileToken(scene?: string) { return !!pendingTurnstileToken && (!scene || !pendingTurnstileScene || pendingTurnstileScene === scene) && Date.now() - pendingTurnstileAt < 280000 }
function turnstileScene(path: string, method: string): string | undefined {
  if(method !== "POST")return undefined
  const route=path.split("?")[0]
  if(route === "/auth/login")return "login"
  if(route === "/auth/register")return "register"
  if(route === "/orders" || route === "/orders/from-cart")return "order"
  if(route === "/orders/query")return "query"
  if(route === "/orders/deliver")return "deliver"
  return undefined
}
function askTurnstile(signal?: AbortSignal | null, siteKey?: string): Promise<string | null> {
  return new Promise(resolve => {
    const id = crypto.randomUUID()
    let finished = false, accepted = false
    const cancel = () => { done(null); window.dispatchEvent(new CustomEvent("forest-turnstile-cancel",{detail:{id}})) }
    const done = (token: string | null) => {
      if (finished) return
      finished = true; clearTimeout(timer); signal?.removeEventListener("abort",cancel); resolve(token)
    }
    const timer = setTimeout(cancel, 180000)
    if(signal?.aborted){done(null);return}
    signal?.addEventListener("abort",cancel,{once:true})
    window.dispatchEvent(new CustomEvent("forest-turnstile-required",{detail:{id,siteKey,resolve:done,accept:()=>{accepted=true}}}))
    // Fail clearly if the page has no verification host instead of waiting forever.
    if(!accepted)done(null)
  })
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  verifiedRetry = false,
  background = false
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  }

  // 始终发送 session token（购物车等功能需要：JWT 无效/过期时作为身份回退）
  const suppliedToken = headers["X-Turnstile-Token"]
  const scene = turnstileScene(path, (options.method || "GET").toUpperCase())
  const turnstileToken = scene && !suppliedToken ? consumeTurnstileToken(scene) : null
  if (turnstileToken) headers["X-Turnstile-Token"] = turnstileToken
  const sessionToken = getSessionToken()
  if (sessionToken) {
    headers["X-Session-Token"] = sessionToken
  }

  // 设备指纹 — 始终发送
  const deviceId = cachedDeviceId || (await ensureDeviceId())
  if (deviceId) {
    headers["X-Device-Id"] = deviceId
  }

  // Turnstile token — 如果有 pending token 则发送（单次消费）

  const res = await fetchWithGetRetry(`${API_BASE}${path}`, {
    ...options,
    headers,
  })

  // Capture session token from response
  const newSessionToken = res.headers.get("X-Session-Token")
  if (newSessionToken) {
    setSessionToken(newSessionToken)
  }

  if (!res.ok) {
    if (res.status === 401) {
      handleUnauthorized()
    }
    const body = await res.json().catch(() => ({ code: res.status, message: res.statusText }))
    if (body.code === 10009 && body.params?.retryable !== false && !verifiedRetry && !background && typeof window !== "undefined") {
      const token = await askTurnstile(options.signal, body.params?.site_key)
      if (!token) throw new ApiError(10009,"请完成人机验证后再操作")
      return request<T>(path, { ...options, headers: { ...headers, "X-Turnstile-Token": token } }, true)
    }
    throw new ApiError(body.code || res.status, body.message || res.statusText, body.params)
  }

  const body: ApiResponse<T> = await res.json()

  if (body.code !== 0) {
    throw new ApiError(body.code, body.message, body.params)
  }

  return body.data
}

// ============================================================
// Mock Fallback
// ============================================================

/**
 * Wraps an API call with a mock fallback.
 * Only network-level errors (TypeError from fetch) trigger fallback.
 * Business errors (ApiError with code!=0) propagate normally.
 */
export async function withMockFallback<T>(
  apiCall: () => Promise<T>,
  mockFn: () => T
): Promise<T> {
  try {
    return await apiCall()
  } catch (err) {
    if (err instanceof ApiError) {
      throw err // business error — let UI handle it
    }
    // 演示数据只能由本地开发显式开启；生产环境绝不能把假数据当作保存/下单成功。
    if (process.env.NEXT_PUBLIC_ENABLE_MOCKS === "true") {
      console.warn("[API] Network error, falling back to mock data:", err)
      return mockFn()
    }
    throw err
  }
}


// ============================================================
// Auth
// ============================================================

export const authApi = {
  getCaptcha: () =>
    request<CaptchaResult>(`/auth/captcha?t=${Date.now()}`, { cache: "no-store" }),
  register: (data: { username: string; password: string; email: string; captcha_id: string; captcha: string }) =>
    request<AuthResult>("/auth/register", { method: "POST", body: JSON.stringify(data) }),
  login: (data: { account: string; password: string; mfa_code?: string }) =>
    request<AuthResult>("/auth/login", { method: "POST", body: JSON.stringify(data) }),
  logout: () =>
    request<null>("/auth/logout", { method: "POST" }),
}

// ============================================================
// User
// ============================================================

export const userApi = {
  getProfile: () =>
    request<UserProfile>("/user/profile"),
  updatePassword: (data: { old_password: string; new_password: string }) =>
    request<null>("/user/password", { method: "PUT", body: JSON.stringify(data) }),
  getOrders: (params: { page?: number; page_size?: number; status?: string }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<OrderBrief>>(`/user/orders?${qs}`)
  },
  getPoints: (params: { page?: number; page_size?: number }) => {
    const qs = buildQuery(params)
    return request<PointsData>(`/user/points?${qs}`)
  },
}

// ============================================================
// Product
// ============================================================

export const productApi = {
  getList: (params: { page?: number; page_size?: number; category_id?: string; keyword?: string; attribute_key?: string; attribute_value?: string }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<ProductCard>>(`/products?${qs}`)
  },
  getDetail: (id: string) =>
    request<ProductDetail>(`/products/${id}`),
  getCategories: () =>
    request<Category[]>("/categories"),
}

// ============================================================
// Cart
// ============================================================

export const cartApi = {
  get: () =>
    request<Cart>("/cart"),
  addItem: (data: { product_id: string; spec_id: string | null; quantity: number }) =>
    request<null>("/cart/items", { method: "POST", body: JSON.stringify(data) }),
  updateItem: (itemId: string, quantity: number) =>
    request<null>(`/cart/items/${itemId}`, { method: "PUT", body: JSON.stringify({ quantity }) }),
  removeItem: (itemId: string) =>
    request<null>(`/cart/items/${itemId}`, { method: "DELETE" }),
}

// ============================================================
// Order
// ============================================================

export const orderApi = {
  create: (data: CreateOrderRequest) =>
    request<CreateOrderResult>("/orders", { method: "POST", body: JSON.stringify(data) }),
  createFromCart: (data: CreateCartOrderRequest) =>
    request<CreateOrderResult>("/orders/from-cart", { method: "POST", body: JSON.stringify(data) }),
  getStatus: (orderId: string) =>
    request<{ order_id: string; status: OrderStatus; expires_at: string; remaining_seconds: number; payment_url?: string }>(`/orders/${orderId}/status`),
  refreshStatus: (orderId: string, background = false) =>
    request<{ order_id: string; status: OrderStatus; expires_at: string; remaining_seconds: number; payment_url?: string; chain_check_status?: "MATCHED" | "NOT_FOUND" | "UNAVAILABLE" | "NOT_APPLICABLE" | "STOCK_REQUIRED"; chain_checked_at?: string }>(`/orders/${orderId}/refresh`, { method: "POST" }, false, background),
  query: (data: { order_id?: string; order_no?: string; query_name?: string; email?: string; order_ids?: string[]; emails?: string[] }) =>
    request<OrderBrief[]>("/orders/query", { method: "POST", body: JSON.stringify(data) }),
  deliver: (data: { order_ids: string[]; query_name?: string; email?: string }) =>
    request<DeliverResult[]>("/orders/deliver", { method: "POST", body: JSON.stringify(data) }),
  exportKeys: (orderId: string) =>
    request<string>(`/orders/${orderId}/export`),
  submitTxid: (orderId: string, txid: string) =>
    request<TxidVerifyResult>(`/orders/${orderId}/txid-verify`, {
      method: "POST",
      body: JSON.stringify({ txid }),
    }),
  repay: (orderId: string, device?: string) =>
    request<import("@/types").PaymentCreateResult>(`/orders/${orderId}/repay`, {
      method: "POST",
      body: JSON.stringify({ device }),
    }),
}

export function rememberRecentOrder(orderId: string) {
  if (typeof window === "undefined") return
  try {
    const current = JSON.parse(localStorage.getItem("forestRecentOrders") || "[]") as Array<{ orderId: string; createdAt: number }>
    const updated = [{ orderId, createdAt: Date.now() }, ...current.filter(item => item.orderId !== orderId)].slice(0,20)
    localStorage.setItem("forestRecentOrders",JSON.stringify(updated))
  } catch { /* storage unavailable */ }
}

// ============================================================
// Site Config (public)
// ============================================================

export const siteApi = {
  getConfig: () =>
    request<SiteConfig>("/site/config"),
}

// ============================================================
// Payment Channels (public, for store display)
// ============================================================

export const paymentApi = {
  getChannels: () =>
    request<PaymentChannelItem[]>("/payment-channels"),
}

// ============================================================
// Currencies (public)
// ============================================================

export const currencyApi = {
  getList: () =>
    request<CurrencyItem[]>("/currencies"),
}

// ============================================================
// Admin Dashboard
// ============================================================

export const adminDashboardApi = {
  getStats: () =>
    request<DashboardStats>("/admin/dashboard"),
  getSalesTrend: (params: { period?: string; start_date?: string; end_date?: string }) => {
    const qs = buildQuery(params)
    return request<SalesTrend[]>(`/admin/dashboard/sales-trend?${qs}`)
  },
}

// ============================================================
// Admin Product
// ============================================================

export const adminProductApi = {
  getList: (params: { page?: number; page_size?: number; category_id?: string; is_enabled?: number; keyword?: string }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<ProductDetail>>(`/admin/products?${qs}`)
  },
  getDetail: (id: string) =>
    request<ProductDetail>(`/admin/products/${id}`),
  checkHstoraProduct: (productRef: string) =>
    request<{
      id: string; name: string; short_description: string; description: string; price: number; currency: string;
      stock_available: number | null; stock_raw: unknown; integration_warning: string; delivery_type: string; product_url: string; updated_at: string | null;
      price_tiers: Array<{ min_quantity: number; unit_price: number }>;
    }>("/admin/suppliers/hstora/product-check", { method: "POST", body: JSON.stringify({ product_ref: productRef }) }),
  checkEllaixProduct: (productRef: string) =>
    request<{
      id: string; name: string; short_description: string; description: string; price: number; currency: string;
      stock_available: number | null; stock_raw: unknown; integration_warning: string; delivery_type: string; product_url: string; updated_at: string | null;
      price_tiers: Array<{ min_quantity: number; unit_price: number }>;
    }>("/admin/suppliers/ellaix/product-check", { method: "POST", body: JSON.stringify({ product_ref: productRef }) }),
  ellaixCatalog: () => request<Array<{id:string;name:string;children:Array<{code:string;name:string;price:string|number;stock:number|null}>}>>("/admin/suppliers/ellaix/catalog"),
  create: (data: {
    title: string; description?: string; detail_md?: string; cover_url?: string;
    base_price: number; currency?: string; category_id: string; low_stock_threshold?: number;
    wholesale_enabled?: boolean; is_enabled?: boolean; initial_sales?: number; sort_order?: number;
    delivery_type?: string; supplier_code?: string; external_product_id?: string;
    attributes?: Array<{ key: string; value: string }>;
    supplier_sources?: Array<{ id?: string; supplier_code: string; external_product_id: string; display_name?: string; priority: number; is_enabled: boolean; equivalence_confirmed: boolean; split_purchase_enabled?: boolean }>
  }) =>
    request<ProductDetail>("/admin/products", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: Partial<{
    title: string; description: string; detail_md: string; cover_url: string;
    base_price: number; currency: string; category_id: string; low_stock_threshold: number;
    wholesale_enabled: boolean; is_enabled: boolean; initial_sales: number; sort_order: number;
    delivery_type: string; supplier_code: string; external_product_id: string;
    attributes: Array<{ key: string; value: string }>;
    supplier_sources: Array<{ id?: string; supplier_code: string; external_product_id: string; display_name?: string; priority: number; is_enabled: boolean; equivalence_confirmed: boolean; split_purchase_enabled?: boolean }>
  }>) =>
    request<null>(`/admin/products/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<null>(`/admin/products/${id}`, { method: "DELETE" }),
  // Specs
  getSpecs: (productId: string) =>
    request<ProductSpec[]>(`/admin/products/${productId}/specs`),
  addSpec: (productId: string, data: { name: string; price: number; is_visible?: boolean; sort_order?: number }) =>
    request<ProductSpec>(`/admin/products/${productId}/specs`, { method: "POST", body: JSON.stringify(data) }),
  updateSpec: (productId: string, specId: string, data: Partial<{ name: string; price: number; is_visible: boolean; sort_order: number }>) =>
    request<null>(`/admin/products/${productId}/specs/${specId}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteSpec: (productId: string, specId: string) =>
    request<null>(`/admin/products/${productId}/specs/${specId}`, { method: "DELETE" }),
  // Wholesale rules
  getWholesaleRules: (productId: string) =>
    request<WholesaleRule[]>(`/admin/products/${productId}/wholesale-rules`),
  setWholesaleRules: (productId: string, data: { spec_id?: string | null; rules: { min_quantity: number; unit_price: number }[] }) =>
    request<null>(`/admin/products/${productId}/wholesale-rules`, { method: "POST", body: JSON.stringify(data) }),
  // Image upload
  uploadImage: async (file: File) => {
    const formData = new FormData()
    formData.append("file", file)
    const response = await fetch(`${API_BASE}/upload/image`, {
      method: "POST",
      body: formData,
    })
    if (!response.ok) {
      if (response.status === 401) handleUnauthorized()
      const error = await response.json().catch(() => null) as { message?: string } | null
      throw new Error(error?.message || `图片上传失败（${response.status}）`)
    }
    const body = await response.json() as ApiResponse<{ url: string; provider: string }>
    if (body.code !== 0 || !body.data?.url) throw new Error(body.message || "图片存储返回结果无效")
    return { url: body.data.url }
  },
}

// ============================================================
// Admin Category
// ============================================================

export const adminCategoryApi = {
  getList: () =>
    request<Category[]>("/admin/categories"),
  create: (data: { name: string; icon_url?: string; parent_id?: string | null; sort_order?: number }) =>
    request<{ id: string }>("/admin/categories", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { name?: string; icon_url?: string; parent_id?: string | null; sort_order?: number }) =>
    request<null>(`/admin/categories/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<null>(`/admin/categories/${id}`, { method: "DELETE" }),
}

// ============================================================
// Admin Card Keys
// ============================================================

export const adminCardKeyApi = {
  getList: (params: { product_id: string; spec_id?: string | null; page?: number; page_size?: number }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<CardKeyListItem>>(`/admin/card-keys/list?${qs}`)
  },
  getStock: (params?: { product_id?: string; spec_id?: string }) => {
    const qs = buildQuery(params ?? {})
    return request<CardKeyStockSummary[]>(`/admin/card-keys/stock?${qs}`)
  },
  import: (data: { product_id: string; spec_id?: string | null; content: string }) =>
    request<CardImportBatch>("/admin/card-keys/import", { method: "POST", body: JSON.stringify(data) }),
  getImportBatches: (params: { product_id?: string; page?: number; page_size?: number }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<CardImportBatch>>(`/admin/card-keys/import-batches?${qs}`)
  },
  invalidate: (id: string) =>
    request<null>(`/admin/card-keys/${id}/invalidate`, { method: "POST" }),
  batchInvalidate: (params: { product_id: string; spec_id?: string | null }) => {
    const qs = buildQuery(params)
    return request<{ invalidated_count: number }>(`/admin/card-keys/batch-invalidate?${qs}`, { method: "POST" })
  },
  getByOrder: (orderId: string) =>
    request<OrderCardKey[]>(`/admin/card-keys/by-order/${orderId}`),
}

// ============================================================
// Admin Order
// ============================================================

export const adminOrderApi = {
  getList: (params: {
    page?: number; page_size?: number; status?: string; order_type?: string;
    payment_method?: string; is_risk_flagged?: number; keyword?: string
  }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<AdminOrderItem>>(`/admin/orders?${qs}`)
  },
  getDetail: (id: string) =>
    request<AdminOrderItem>(`/admin/orders/${id}`),
  markPaid: (id: string, reason: string) =>
    request<null>(`/admin/orders/${id}/mark-paid`, { method: "POST", body: JSON.stringify({ reason }) }),
}

// ============================================================
// Admin User
// ============================================================

export const adminUserApi = {
  createAdministrator: (data:{username:string;email:string;password:string}) => request<{id:string}>("/admin/administrators",{method:"POST",body:JSON.stringify(data)}),
  getList: (params: { page?: number; page_size?: number; keyword?: string }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<AdminUserItem>>(`/admin/users?${qs}`)
  },
  toggleStatus: (id: string, isDeleted: 0 | 1) =>
    request<null>(`/admin/users/${id}/toggle`, { method: "POST", body: JSON.stringify({ is_deleted: isDeleted }) }),
}

// ============================================================
// Admin Payment
// ============================================================

export const adminPaymentApi = {
  getList: () =>
    request<PaymentChannelItem[]>("/admin/payment-channels"),
  create: (data: { channel_code: string; channel_name: string; provider_type: string; config_data?: Record<string, unknown>; is_enabled?: boolean; sort_order?: number }) =>
    request<null>("/admin/payment-channels", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: Partial<{ channel_name: string; provider_type: string; config_data: Record<string, unknown>; is_enabled: boolean; sort_order: number }>) =>
    request<null>(`/admin/payment-channels/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<null>(`/admin/payment-channels/${id}`, { method: "DELETE" }),
}

// ============================================================
// Admin Config
// ============================================================

export const adminConfigApi = {
  get: () =>
    request<SiteConfigKV[]>("/admin/site-config"),
  update: (data: { configs: { config_key: string; config_value: string }[] }) =>
    request<null>("/admin/site-config", { method: "PUT", body: JSON.stringify(data) }),
  toggleMaintenance: (enabled: boolean) =>
    request<null>("/admin/site-config/maintenance", { method: "POST", body: JSON.stringify({ enabled }) }),
}

// ============================================================
// Admin Log
// ============================================================

export const adminLogApi = {
  getList: (params: { page?: number; page_size?: number; user_id?: string; action?: string; target_type?: string; start_date?: string; end_date?: string }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<OperationLog>>(`/admin/operation-logs?${qs}`)
  },
}

// ============================================================
// Admin Risk
// ============================================================

export const adminRiskApi = {
  getConfig: () =>
    request<RiskConfig>("/admin/risk-config"),
  updateConfig: (data: Partial<RiskConfig>) =>
    request<null>("/admin/risk-config", { method: "PUT", body: JSON.stringify(data) }),
  getFlaggedOrders: (params: { page?: number; page_size?: number }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<AdminOrderItem>>(`/admin/risk/flagged-orders?${qs}`)
  },
}

export const adminSecurityApi = {
  getMfaStatus: () => request<{ enabled: boolean; recovery_codes_remaining: number }>("/admin/security/mfa"),
  setupMfa: () => request<{ secret: string; otpauth_uri: string }>("/admin/security/mfa/setup", { method: "POST" }),
  enableMfa: (code: string) => request<{ recovery_codes: string[] }>("/admin/security/mfa/enable", { method: "POST", body: JSON.stringify({ code }) }),
  disableMfa: (code: string) => request<null>("/admin/security/mfa/disable", { method: "POST", body: JSON.stringify({ code }) }),
  getSessions: () => request<import("@/types").AdminSession[]>("/admin/security/sessions"),
  revokeOtherSessions: () => request<null>("/admin/security/sessions/revoke-others", { method: "POST" }),
}

// ============================================================
// Admin TXID Review
// ============================================================

export const adminTxidReviewApi = {
  getList: (params: { status?: string; page?: number; page_size?: number }) => {
    const qs = buildQuery(params)
    return request<PaginatedData<import("@/types").UnmatchedTransaction>>(`/admin/txid-reviews?${qs}`)
  },
  approve: (id: string) =>
    request<null>(`/admin/txid-reviews/${id}/approve`, { method: "POST" }),
  reject: (id: string, reason: string) =>
    request<null>(`/admin/txid-reviews/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
}

export { ApiError }

// ============================================================
// Error code → i18n key mapping
// ============================================================

// 只映射用户可见的前台错误码，后台管理页面不映射（后台统一中文界面）
const ERROR_CODE_I18N: Record<number, string> = {
  // 通用
  10002: "error.unauthorized",
  10003: "error.forbidden",
  10005: "error.tooManyRequests",
  10006: "error.serverError",
  10007: "error.maintenance",
  // Auth
  20001: "error.usernameExists",
  20002: "error.emailExists",
  20003: "error.captchaInvalid",
  20004: "error.invalidCredentials",
  20005: "error.oldPasswordWrong",
  20006: "error.accountDisabled",
  // Product
  30001: "error.productNotFound",
  30002: "error.insufficientStock",
  30003: "error.specNotFound",
  30004: "error.purchaseLimitExceeded",
  30005: "error.specHasCardKeys",
  30006: "error.specNameDuplicate",
  // Order
  40001: "error.orderNotFound",
  40002: "error.orderExpired",
  40003: "error.orderNotPaid",
  40004: "error.orderOutOfStock",
  40005: "error.orderProcessing",
  40006: "error.purchaseLimitPerUser",
  40007: "error.unpaidOrderExists",
  40008: "error.cartEmpty",
  // Payment
  50001: "error.channelUnavailable",
  50003: "error.txidInvalidFormat",
  50004: "error.txidAlreadyUsed",
  50005: "error.txidVerifyFailed",
  50006: "error.orderNotUsdt",
}

/**
 * 从 API 错误中提取用户可见的提示文案。
 * 已映射 → i18n 文案 + 参数插值
 * 未映射 → 后端原始 message（兜底，不丢信息）
 * 非 ApiError → 原始 error message
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getApiErrorMessage(err: unknown, t: (key: any) => string): string {
  if (err instanceof ApiError) {
    if (err.code === 10009 && err.params?.reason) return err.message
    if (err.code === 10001 && ["username", "email", "password"].includes(String(err.params?.field))) return err.message
    const i18nKey = ERROR_CODE_I18N[err.code]
    if (i18nKey) {
      let msg = t(i18nKey)
      // 参数插值: {available} → 实际值
      if (err.params) {
        for (const [k, v] of Object.entries(err.params)) {
          msg = msg.replace(`{${k}}`, String(v))
        }
      }
      return msg
    }
    // 未映射的 code → 直接返回后端原始 message（兜底，不丢信息）
    return err.message
  }
  return err instanceof Error ? err.message : t("common.error")
}
