export interface D1Result<T = Record<string, unknown>> { results?: T[]; success: boolean; meta?: Record<string, unknown> }
export interface D1PreparedStatement { bind(...values: unknown[]): D1PreparedStatement; first<T = Record<string, unknown>>(): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<D1Result<T>>; run(): Promise<D1Result> }
export interface D1Database { prepare(sql: string): D1PreparedStatement; batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>; exec(sql: string): Promise<unknown> }
export interface R2ObjectBody { body: ReadableStream; httpEtag: string; writeHttpMetadata(headers: Headers): void }
export interface R2Bucket { put(key: string, value: ReadableStream | ArrayBuffer | string, options?: Record<string, unknown>): Promise<unknown>; get(key: string): Promise<R2ObjectBody | null>; delete(key: string): Promise<void> }

export interface Env {
  DB: D1Database;
  JWT_SECRET: string;
  INVENTORY_SECRET: string;
  PURCHASE_AUTH_SECRET?: string;
  ADMIN_USERNAME?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  TRC20_WALLET_ADDRESS: string;
  BEP20_WALLET_ADDRESS: string;
  CNY_PER_USDT: string;
  BSC_CONFIRMATIONS: string;
  CORS_ALLOWED_ORIGIN: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  SUPPLIER_GENERIC_BASE_URL?: string;
  SUPPLIER_GENERIC_API_KEY?: string;
  SUPPLIER_GENERIC_API_SECRET?: string;
  ELLAIX_APP_ID?: string;
  ELLAIX_APP_KEY?: string;
  ELLAIX_CURRENCY?: string;
  HSTORA_API_KEY?: string;
  HSTORA_API_SECRET?: string;
  QINIU_ACCESS_KEY?: string;
  QINIU_SECRET_KEY?: string;
  QINIU_BUCKET?: string;
  QINIU_PUBLIC_BASE_URL?: string;
  QINIU_UPLOAD_URL?: string;
  IMGURL_UID?: string;
  IMGURL_TOKEN?: string;
  IMGURL_API_URL?: string;
}

export interface AuthUser { is_super_admin?: number; id: string; username: string; role: string; session_id?: string }
export interface Context { env: Env; request: Request; url: URL; params: Record<string, string>; user: AuthUser | null; sessionToken: string | null }
export type Handler = (ctx: Context) => Promise<Response>;
