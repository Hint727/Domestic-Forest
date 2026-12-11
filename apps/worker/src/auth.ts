import type { AuthUser, Env } from "./types";
import { base64ToBytes, bytesToBase64, hmac, id, now, sha256 } from "./utils";

const encoder = new TextEncoder();
export const PASSWORD_ITERATIONS = 100_000;
export const PASSWORD_STORAGE_ITERATIONS = -PASSWORD_ITERATIONS;
export async function hashPassword(password: string, pepper?: string, salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16))), iterations = PASSWORD_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: base64ToBytes(salt), iterations, hash: "SHA-256" }, key, 256);
  const derived = bytesToBase64(new Uint8Array(bits));
  return { hash: pepper ? await hmac(pepper, `forest-password:${salt}:${derived}`) : derived, salt };
}
export async function verifyPassword(password: string, salt: string, expected: string, storedIterations = PASSWORD_ITERATIONS, pepper?: string) {
  const isPeppered = storedIterations < 0;
  return (await hashPassword(password, isPeppered ? pepper : undefined, salt, Math.abs(storedIterations))).hash === expected;
}
export async function createToken(env: Env, user: AuthUser, request?: Request): Promise<string> {
  const sessionId=id(),expires=now()+86400;
  const payload = bytesToBase64(encoder.encode(JSON.stringify({ ...user, session_id:sessionId, exp: expires }))).replaceAll("=", "");
  const token=`${payload}.${(await hmac(env.JWT_SECRET, payload)).replaceAll("=", "")}`;
  await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at,ip_address,user_agent,last_seen_at,revoked_at) VALUES(?,?,?,?,?,?,?,?,NULL)").bind(sessionId,user.id,await sha256(token),expires,now(),request?.headers.get("CF-Connecting-IP")||"unknown",String(request?.headers.get("User-Agent")||"").slice(0,300),now()).run();
  return token;
}
export async function parseToken(env: Env, token: string | null): Promise<AuthUser | null> {
  if (!token) return null;
  const [payload, signature] = token.split("."); if (!payload || !signature) return null;
  if ((await hmac(env.JWT_SECRET, payload)).replaceAll("=", "") !== signature) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(base64ToBytes(payload))) as AuthUser & { exp: number };
    if (parsed.exp <= now()) return null;
    const active = await env.DB.prepare("SELECT u.id,u.username,u.role,u.is_super_admin FROM users u JOIN sessions s ON s.user_id=u.id WHERE u.id=? AND u.is_deleted=0 AND s.id=? AND s.revoked_at IS NULL AND s.expires_at>?").bind(parsed.id,parsed.session_id,now()).first<AuthUser>();
    return active ? { ...active, session_id: parsed.session_id } : null;
  } catch { return null; }
}
export async function guestSession(request: Request): Promise<{ token: string; hash: string; fresh: boolean }> {
  const current = request.headers.get("X-Session-Token");
  if (current && current.length >= 24) return { token: current, hash: await sha256(current), fresh: false };
  const token = `${id()}${id()}`; return { token, hash: await sha256(token), fresh: true };
}
