import openNextWorker from "./.open-next/worker.js"
export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js"

const AUTH_COOKIE = "forest_auth"
const SESSION_COOKIE = "forest_session"

function cookie(request, name) {
  const match = request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

function setCookie(headers, name, value, maxAge) {
  headers.append("set-cookie", `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`)
}

async function proxyApi(request, env) {
  if (!env.FOREST_API?.fetch) {
    return Response.json({ code: 10010, message: "API 内部绑定未配置" }, { status: 503 })
  }

  const url = new URL(request.url)
  const method = request.method.toUpperCase()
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
  const authToken = cookie(request, AUTH_COOKIE)
  if (authToken) upstreamHeaders.set("authorization", `Bearer ${authToken}`)
  const guestSession = cookie(request, SESSION_COOKIE)
  if (guestSession) upstreamHeaders.set("x-session-token", guestSession)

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
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  })
  const sessionToken = upstream.headers.get("x-session-token")
  if (sessionToken) setCookie(headers, SESSION_COOKIE, sessionToken, 2592000)
  if (loginToken) setCookie(headers, AUTH_COOKIE, loginToken, 86400)
  if (url.pathname === "/api/auth/logout" || upstream.status === 401) setCookie(headers, AUTH_COOKIE, "", 0)
  return new Response(outgoingBody, { status: upstream.status, headers })
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try {
        return await proxyApi(request, env)
      } catch (error) {
        console.error("Forest API proxy error", error)
        return Response.json({ code: 10006, message: "API 服务暂时不可用" }, { status: 503 })
      }
    }
    return openNextWorker.fetch(request, env, ctx)
  },
}
