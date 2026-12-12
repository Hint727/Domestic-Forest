import type { Env } from "./types";

const encoder = new TextEncoder();
export const now = () => Math.floor(Date.now() / 1000);
export const id = () => crypto.randomUUID();
export const iso = (seconds?: number | null) => seconds ? new Date(seconds * 1000).toISOString() : null;
export const money = (value: unknown) => Number(value || 0).toFixed(2);
export const decimal = (value: unknown) => Number(value || 0).toFixed(6);

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify({ code: 0, message: "success", data }), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}
export function fail(code: number, message: string, status = 400, params?: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ code, message, params }), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}
export async function body<T = Record<string, unknown>>(request: Request): Promise<T> {
  try { return await request.json() as T; } catch { throw new Error("请求数据格式错误"); }
}
export function page(url: URL) {
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("page_size") || 20)));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
export function paginated<T>(items: T[], total: number, current: number, pageSize: number) {
  return {
    list: items,
    pagination: {
      page: current,
      page_size: pageSize,
      total,
      total_pages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}
export function bytesToBase64(bytes: Uint8Array): string {
  let value = ""; for (const byte of bytes) value += String.fromCharCode(byte); return btoa(value);
}
export function base64ToBytes(value: string): Uint8Array {
  const raw = atob(value); return Uint8Array.from(raw, c => c.charCodeAt(0));
}
export async function sha256(value: string): Promise<string> {
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}
export async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bytesToBase64(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}
export async function encrypt(secret: string, plaintext: string): Promise<{ encrypted: string; iv: string }> {
  const keyBytes = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(plaintext));
  return { encrypted: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv) };
}
export async function decrypt(secret: string, encrypted: string, iv: string): Promise<string> {
  const keyBytes = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const result = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(iv) }, key, base64ToBytes(encrypted));
  return new TextDecoder().decode(result);
}
export function clientIp(request: Request): string { return request.headers.get("CF-Connecting-IP") || "unknown"; }
export function cors(env: Env): HeadersInit { return { "access-control-allow-origin": env.CORS_ALLOWED_ORIGIN, "access-control-allow-headers": "authorization,content-type,x-session-token,x-device-id,x-turnstile-token,x-admin-action-token", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-expose-headers": "x-session-token", "cache-control": "no-store", "strict-transport-security": "max-age=31536000; includeSubDomains", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()", "vary": "Origin" }; }
