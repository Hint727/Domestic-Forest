import openNextWorker from "./.open-next/worker.js"
export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js"

const AUTH_COOKIE = "forest_auth"
const SESSION_COOKIE = "forest_session"
const PUBLIC_CACHE_CONTROL = "public, max-age=0, s-maxage=60, stale-while-revalidate=300"

function isPublicCacheable(method, pathname) {
  if (method !== "GET") return false
  return pathname === "/api/products"
    || pathname.startsWith("/api/products/")
    || pathname === "/api/categories"
    || pathname === "/api/site/config"
    || pathname === "/api/currencies"
}

function cookie(request, name) {
  const match = request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

function setCookie(headers, name, value, maxAge) {
  headers.append("set-cookie", `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`)
}

async function proxyApi(request, env, ctx) {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  const cacheable = isPublicCacheable(method, url.pathname)
  const cacheKey = cacheable ? new Request(url.toString(), { method: "GET" }) : null

  if (cacheKey) {
    const cached = await caches.default.match(cacheKey)
    if (cached) {
      const headers = new Headers(cached.headers)
      headers.set("x-forest-cache", "HIT")
      return new Response(cached.body, { status: cached.status, headers })
    }
  }

  if (!env.FOREST_API?.fetch) {
    return Response.json({ code: 10010, message: "API 内部绑定未配置" }, { status: 503 })
  }

  const origin = request.headers.get("origin")
  const fetchSite = request.headers.get("sec-fetch-site")
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && ((origin && origin !== url.origin) || fetchSite === "cross-site")) {
    return Response.json({ code: 10003, message: "请求来源不可信" }, { status: 403 })
  }

  const upstreamHeaders = new Headers()
  for (const name of ["content-type", "x-device-id", "x-turnstile-token"]) {
    const value = request.headers.get(name)
    if (value) upstreamHeaders.set(name, value)
  }
  // Public catalog responses are identical for every visitor. Do not forward
  // identity headers into the shared cache path.
  if (!cacheable) {
    const authToken = cookie(request, AUTH_COOKIE)
    if (authToken) upstreamHeaders.set("authorization", `Bearer ${authToken}`)
    const guestSession = cookie(request, SESSION_COOKIE)
    if (guestSession) upstreamHeaders.set("x-session-token", guestSession)
  }

  const target = new URL(`${url.pathname}${url.search}`, "https://forest-api.internal")
  const upstream = await env.FOREST_API.fetch(target, {
    method,
    headers: upstreamHeaders,
    body: ["GET", "HEAD"].includes(method) ? undefined : await request.arrayBuffer(),
    redirect: "manual",
  })
  const responseBody = await upstream.arrayBuffer()
  let outgoingBody = responseBody
  let loginToken = null

  if ((url.pathname === "/api/auth/login" || url.pathname === "/api/auth/register") && upstream.ok) {
    try {
      const payload = JSON.parse(new TextDecoder().decode(responseBody))
      if (url.pathname === "/api/auth/login" && typeof payload?.data?.token === "string") loginToken = payload.data.token
      if (payload?.data) payload.data.token = ""
      outgoingBody = JSON.stringify(payload)
    } catch { /* 保留上游响应 */ }
  }

  const headers = new Headers({
    "content-type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
    "cache-control": cacheable && upstream.ok ? PUBLIC_CACHE_CONTROL : "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-forest-cache": cacheable ? "MISS" : "BYPASS",
  })
  const sessionToken = upstream.headers.get("x-session-token")
  if (sessionToken) setCookie(headers, SESSION_COOKIE, sessionToken, 2592000)
  if (loginToken) setCookie(headers, AUTH_COOKIE, loginToken, 86400)
  if (url.pathname === "/api/auth/logout" || upstream.status === 401) setCookie(headers, AUTH_COOKIE, "", 0)
  const response = new Response(outgoingBody, { status: upstream.status, headers })
  if (cacheKey && upstream.ok && !sessionToken) {
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()))
  }
  return response
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    // This endpoint belongs to Next, not the API Worker. Forwarding it through
    // the general API proxy produces a 404 and hides every RMB reference price.
    if (url.pathname === "/api/reference-rate") {
      return openNextWorker.fetch(request, env, ctx)
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try {
        return await proxyApi(request, env, ctx)
      } catch (error) {
        console.error("Forest API proxy error", error)
        return Response.json({ code: 10006, message: "API 服务暂时不可用" }, { status: 503 })
      }
    }
    return openNextWorker.fetch(request, env, ctx)
  },
}
