import { NextRequest, NextResponse } from "next/server"
import { getCloudflareContext } from "@opennextjs/cloudflare"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8083"
const TOKEN_COOKIE = "forest_auth"
const SESSION_COOKIE = "forest_session"
const ACTION_COOKIE = "forest_admin_action"
const PUBLIC_CACHE_CONTROL = "public, max-age=0, s-maxage=60, stale-while-revalidate=300"

function isPublicCacheable(method: string, pathname: string) {
  if (method !== "GET") return false
  return pathname === "products"
    || pathname.startsWith("products/")
    || pathname === "categories"
    || pathname === "site/config"
    || pathname === "currencies"
}

type ApiService = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> }

async function apiService(): Promise<ApiService | null> {
  try {
    const { env } = await getCloudflareContext({ async: true })
    return ((env as CloudflareEnv & { FOREST_API?: ApiService }).FOREST_API || null)
  } catch {
    // next dev 没有 Cloudflare 上下文时，使用 BACKEND_URL 连接本地 API。
    return null
  }
}

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const method = request.method.toUpperCase()
  const origin = request.headers.get("origin")
  const fetchSite = request.headers.get("sec-fetch-site")
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && ((origin && origin !== request.nextUrl.origin) || fetchSite === "cross-site")) {
    return NextResponse.json({ code: 10003, message: "请求来源不可信" }, { status: 403 })
  }

  const { path } = await context.params
  const pathname = path.join("/")
  const cacheable = isPublicCacheable(method, pathname)
  const target = new URL(`/api/${pathname}${request.nextUrl.search}`, BACKEND_URL)
  const headers = new Headers()
  for (const name of ["content-type", "x-device-id", "x-turnstile-token", "x-admin-action-token", "user-agent", "cf-connecting-ip"]) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  // Keep the one-use approval across the browser -> Web -> API boundary.
  // The API still binds it to the exact body, action and authenticated session.
  const actionEligible = pathname.startsWith("admin/") && pathname !== "admin/security/reauth"
    && (!["GET", "HEAD", "OPTIONS"].includes(method) || /^admin\/card-keys\/(list|by-order)(\/|$)/.test(pathname))
  const actionToken = actionEligible ? (headers.get("x-admin-action-token") || request.cookies.get(ACTION_COOKIE)?.value) : null
  if (actionToken) headers.set("x-admin-action-token", actionToken)
  if (!cacheable) {
    const token = request.cookies.get(TOKEN_COOKIE)?.value
    if (token) headers.set("authorization", `Bearer ${token}`)
    const guestSession = request.cookies.get(SESSION_COOKIE)?.value
    if (guestSession) headers.set("x-session-token", guestSession)
  }

  const upstreamInit: RequestInit = {
    method,
    headers,
    body: ["GET", "HEAD"].includes(method) ? undefined : await request.arrayBuffer(),
    cache: "no-store",
    redirect: "manual",
  }
  const service = await apiService()
  const upstream = service ? await service.fetch(target, upstreamInit) : await fetch(target, upstreamInit)
  const responseBody = await upstream.arrayBuffer()
  let outgoingBody: BodyInit = responseBody
  let loginToken: string | null = null
  let approvalToken: string | null = null
  if (pathname === "admin/security/reauth" && upstream.ok) {
    try {
      const payload = JSON.parse(new TextDecoder().decode(responseBody))
      if (payload.code === 0 && typeof payload.data?.token === "string") approvalToken = payload.data.token
    } catch { /* preserve the upstream validation error */ }
  }

  if ((pathname === "auth/login" || pathname === "auth/register") && upstream.ok) {
    try {
      const payload = JSON.parse(new TextDecoder().decode(responseBody))
      loginToken = pathname === "auth/login" && typeof payload?.data?.token === "string" ? payload.data.token : null
      if (payload?.data) payload.data.token = ""
      outgoingBody = JSON.stringify(payload)
    } catch { /* preserve upstream response */ }
  }

  const response = new NextResponse(outgoingBody, { status: upstream.status })
  response.headers.set("content-type", upstream.headers.get("content-type") || "application/json; charset=utf-8")
  response.headers.set("cache-control", cacheable && upstream.ok ? PUBLIC_CACHE_CONTROL : "no-store")
  response.headers.set("x-forest-cache", cacheable ? "EDGE" : "BYPASS")
  const sessionToken = upstream.headers.get("x-session-token")
  const secureCookie = request.nextUrl.protocol === "https:"
  if (approvalToken) response.cookies.set(ACTION_COOKIE, approvalToken, { httpOnly: true, secure: secureCookie, sameSite: "strict", path: "/api/admin", maxAge: 120 })
  else if (actionToken || pathname === "auth/logout" || upstream.status === 401) response.cookies.set(ACTION_COOKIE, "", { httpOnly: true, secure: secureCookie, sameSite: "strict", path: "/api/admin", maxAge: 0 })
  if (sessionToken) response.cookies.set(SESSION_COOKIE, sessionToken, { httpOnly: true, secure: secureCookie, sameSite: "lax", path: "/", maxAge: 2592000 })
  if (loginToken) response.cookies.set(TOKEN_COOKIE, loginToken, { httpOnly: true, secure: secureCookie, sameSite: "lax", path: "/", maxAge: 86400 })
  if (pathname === "auth/logout" || upstream.status === 401) response.cookies.set(TOKEN_COOKIE, "", { httpOnly: true, secure: secureCookie, sameSite: "lax", path: "/", maxAge: 0 })
  return response
}

export const GET = proxy
export const POST = proxy
export const PUT = proxy
export const DELETE = proxy
export const OPTIONS = proxy
