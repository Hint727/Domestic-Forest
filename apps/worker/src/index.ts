import { checkEllaixProduct, ellaixCatalog } from "./ellaix";
import type { AuthUser, Env } from "./types";
import { Router } from "./router";
import { cors, fail, id, json, now } from "./utils";
import { guestSession, hashPassword, PASSWORD_STORAGE_ITERATIONS, parseToken } from "./auth";
import { captcha, categories, changePassword, currencies, getProfile, login, paymentChannels, productDetail, productList, register, siteConfig } from "./public";
import { createOrder, deliver, exportKeys, orderStatus, queryOrders, refreshStatus, userOrders } from "./orders";
import { submitTxid } from "./payment";
import { batchInvalidate, createCategory, createProduct, createSpec, createUploadToken, deleteCategory, deleteProduct, deleteSpec, getRules, importBatches, importCards, invalidateCard, listCards, listSpecs, serveUpload, setRules, stockSummary, updateCategory, updateProduct, updateSpec, uploadImage } from "./admin-catalog";
import { listSessions, logout, mfaDisable, mfaEnable, mfaSetup, mfaStatus, revokeOtherSessions } from "./admin-security";
import { createAdministrator, adminOrder, adminOrders, approveTx, cardsByOrder, createPayment, dashboard, deletePayment, flagged, logs, maintenance, markPaid, rejectTx, riskConfig, salesTrend, siteConfigs, toggleUser, txReviews, updateConfigs, updatePayment, updateRisk, users } from "./admin-system";
import { addCart, createCartOrder, getCart, points, removeCart, repay, updateCart } from "./cart";
import { retryFulfillment } from "./supplier";
import { refreshAllSupplierStocks } from "./supplier-inventory";
import { checkHstoraProduct, hstoraBalance } from "./hstora";
import { requestGuard } from "./guard";
import { getPurchaseSafety, updatePurchaseSafety, resetPurchaseBreaker } from "./purchase-safety";

const router = new Router();
router.on("GET","/api/admin/security/purchase",getPurchaseSafety);
router.on("GET","/api/admin/security/purchase/balance",hstoraBalance);
router.on("PUT","/api/admin/security/purchase",updatePurchaseSafety);
router.on("POST","/api/admin/security/purchase/reset",resetPurchaseBreaker);
router.on("POST","/api/admin/administrators",createAdministrator);
router.on("GET", "/api/health", async () => json({ status: "ok", runtime: "cloudflare-workers" }));
router.on("GET", "/api/auth/captcha", captcha);
router.on("POST", "/api/auth/register", register);
router.on("POST", "/api/auth/login", login);
router.on("POST", "/api/auth/logout", logout);
router.on("GET", "/api/user/profile", getProfile);
router.on("PUT", "/api/user/password", changePassword);
router.on("GET", "/api/categories", ctx => categories(ctx));
router.on("GET", "/api/products", ctx => productList(ctx));
router.on("GET", "/api/products/:id", ctx => productDetail(ctx));
router.on("GET", "/api/site/config", siteConfig);
router.on("GET", "/api/payment-channels", ctx => paymentChannels(ctx));
router.on("GET", "/api/currencies", currencies);
router.on("POST", "/api/orders", createOrder);
router.on("GET", "/api/orders/:id/status", orderStatus);
router.on("POST", "/api/orders/:id/refresh", refreshStatus);
router.on("POST", "/api/orders/query", queryOrders);
router.on("POST", "/api/orders/deliver", deliver);
router.on("GET", "/api/orders/:id/export", exportKeys);
router.on("POST", "/api/orders/:id/txid-verify", submitTxid);
router.on("GET", "/api/user/orders", userOrders);
router.on("GET", "/api/user/points", points);
router.on("GET", "/api/cart", getCart);
router.on("POST", "/api/cart/items", addCart);
router.on("PUT", "/api/cart/items/:id", updateCart);
router.on("DELETE", "/api/cart/items/:id", removeCart);
router.on("POST", "/api/orders/from-cart", createCartOrder);
router.on("POST", "/api/orders/:id/repay", repay);
router.on("GET", "/api/admin/categories", ctx => categories(ctx, true));
router.on("GET", "/api/admin/products", ctx => productList(ctx, true));
router.on("GET", "/api/admin/products/:id", ctx => productDetail(ctx, true));
router.on("POST", "/api/admin/suppliers/hstora/product-check", checkHstoraProduct);
router.on("POST", "/api/admin/suppliers/ellaix/product-check", checkEllaixProduct);
router.on("GET", "/api/admin/suppliers/ellaix/catalog", ellaixCatalog);
router.on("GET", "/api/admin/payment-channels", ctx => paymentChannels(ctx, true));
router.on("GET", "/api/admin/dashboard", dashboard);
router.on("GET", "/api/admin/dashboard/sales-trend", salesTrend);
router.on("GET", "/api/admin/orders", adminOrders);
router.on("GET", "/api/admin/orders/:id", adminOrder);
router.on("POST", "/api/admin/orders/:id/mark-paid", markPaid);
router.on("GET", "/api/admin/users", users);
router.on("POST", "/api/admin/users/:id/toggle", toggleUser);
router.on("POST", "/api/admin/payment-channels", createPayment);
router.on("PUT", "/api/admin/payment-channels/:id", updatePayment);
router.on("DELETE", "/api/admin/payment-channels/:id", deletePayment);
router.on("GET", "/api/admin/site-config", siteConfigs);
router.on("PUT", "/api/admin/site-config", updateConfigs);
router.on("POST", "/api/admin/site-config/maintenance", maintenance);
router.on("GET", "/api/admin/operation-logs", logs);
router.on("GET", "/api/admin/security/mfa", mfaStatus);
router.on("POST", "/api/admin/security/mfa/setup", mfaSetup);
router.on("POST", "/api/admin/security/mfa/enable", mfaEnable);
router.on("POST", "/api/admin/security/mfa/disable", mfaDisable);
router.on("GET", "/api/admin/security/sessions", listSessions);
router.on("POST", "/api/admin/security/sessions/revoke-others", revokeOtherSessions);
router.on("GET", "/api/admin/risk-config", riskConfig);
router.on("PUT", "/api/admin/risk-config", updateRisk);
router.on("GET", "/api/admin/risk/flagged-orders", flagged);
router.on("GET", "/api/admin/txid-reviews", txReviews);
router.on("POST", "/api/admin/txid-reviews/:id/approve", approveTx);
router.on("POST", "/api/admin/txid-reviews/:id/reject", rejectTx);
router.on("POST", "/api/admin/categories", createCategory);
router.on("PUT", "/api/admin/categories/:id", updateCategory);
router.on("DELETE", "/api/admin/categories/:id", deleteCategory);
router.on("POST", "/api/admin/products", createProduct);
router.on("PUT", "/api/admin/products/:id", updateProduct);
router.on("DELETE", "/api/admin/products/:id", deleteProduct);
router.on("GET", "/api/admin/products/:id/specs", listSpecs);
router.on("POST", "/api/admin/products/:id/specs", createSpec);
router.on("PUT", "/api/admin/products/:id/specs/:specId", updateSpec);
router.on("DELETE", "/api/admin/products/:id/specs/:specId", deleteSpec);
router.on("GET", "/api/admin/products/:id/wholesale-rules", getRules);
router.on("POST", "/api/admin/products/:id/wholesale-rules", setRules);
router.on("POST", "/api/admin/card-keys/import", importCards);
router.on("GET", "/api/admin/card-keys/list", listCards);
router.on("GET", "/api/admin/card-keys/stock", stockSummary);
router.on("GET", "/api/admin/card-keys/import-batches", importBatches);
router.on("GET", "/api/admin/card-keys/by-order/:id", cardsByOrder);
router.on("POST", "/api/admin/card-keys/:id/invalidate", invalidateCard);
router.on("POST", "/api/admin/card-keys/batch-invalidate", batchInvalidate);
router.on("POST", "/api/upload/image", uploadImage);
router.on("POST", "/api/upload/token", createUploadToken);
router.on("GET", "/api/uploads/:key", serveUpload);

let bootstrapped = false;
function validSecrets(env: Env) {
  return typeof env.JWT_SECRET === "string" && env.JWT_SECRET.length >= 48 && typeof env.INVENTORY_SECRET === "string" && env.INVENTORY_SECRET.length >= 32 && env.JWT_SECRET !== env.INVENTORY_SECRET;
}
async function bootstrap(env: Env) {
  if (bootstrapped || !env.ADMIN_USERNAME || !env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) return;
  const existing = await env.DB.prepare("SELECT id FROM users WHERE role='ADMIN' LIMIT 1").first();
  if (!existing) { const hp = await hashPassword(env.ADMIN_PASSWORD, env.JWT_SECRET); const ts = now(); await env.DB.prepare("INSERT INTO users(id,username,email,password_hash,password_salt,password_iterations,role,is_super_admin,created_at,updated_at) VALUES(?,?,?,?,?,?,'ADMIN',1,?,?)").bind(id(), env.ADMIN_USERNAME, env.ADMIN_EMAIL.toLowerCase(), hp.hash, hp.salt, PASSWORD_STORAGE_ITERATIONS, ts, ts).run(); }
  bootstrapped = true;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const headers = cors(env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!validSecrets(env)) { console.error("Forest security secrets are missing, too short, or identical"); return withCors(fail(10010, "服务安全配置错误", 503), headers); }
    try {
      await bootstrap(env);
      const url = new URL(request.url); const matched = router.match(request.method, url.pathname);
      if (!matched) return withCors(fail(10004, "接口不存在", 404), headers);
      const raw = request.headers.get("Authorization"); const token = raw?.startsWith("Bearer ") ? raw.slice(7) : null;
      const user: AuthUser | null = await parseToken(env, token); const guest = await guestSession(request);
      const ctx = { env, request, url, params: matched.params, user, sessionToken: guest.hash };
      const blocked = await requestGuard(ctx); if (blocked) return withCors(blocked, headers);
      const response = await matched.handler(ctx);
      if (guest.fresh) response.headers.set("X-Session-Token", guest.token);
      return withCors(response, headers);
    } catch (error) {
      const incidentId = id(); console.error("Unhandled Forest API error", incidentId, error);
      if(String(error).includes("PAYMENT_STOCK_UNAVAILABLE"))return withCors(fail(40011,"库存不足，未确认发货。请补货后重试或安排退款",409),headers);
      return withCors(fail(10006, "服务器内部错误", 500, { incident_id: incidentId }), headers);
    }
  },
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    const expired = await env.DB.prepare("SELECT id FROM orders WHERE status='PENDING' AND expires_at<=? LIMIT 100").bind(now()).all<{id:string}>();
    for (const order of expired.results || []) await env.DB.batch([env.DB.prepare("UPDATE orders SET status='EXPIRED',updated_at=? WHERE id=? AND status='PENDING'").bind(now(), order.id), env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE order_id=? AND status='RESERVED' AND EXISTS(SELECT 1 FROM orders o WHERE o.id=inventory.order_id AND o.status='EXPIRED')").bind(order.id)]);
    await env.DB.prepare("UPDATE inventory SET status='AVAILABLE',order_id=NULL,reserved_at=NULL WHERE status='RESERVED' AND reserved_at<? AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=inventory.order_id)").bind(now()-300).run();
    await env.DB.prepare("DELETE FROM request_limits WHERE updated_at<?").bind(now() - 172800).run();
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at<? OR (revoked_at IS NOT NULL AND revoked_at<?)").bind(now(),now()-604800).run();
    await env.DB.prepare("DELETE FROM order_query_failures WHERE updated_at<?").bind(now()-604800).run();
    await env.DB.prepare("DELETE FROM admin_action_tokens WHERE expires_at<=?").bind(now()).run();
    await retryFulfillment(env);
    await refreshAllSupplierStocks(env);
  }
};

function withCors(response: Response, headers: HeadersInit) { const next = new Response(response.body, response); new Headers(headers).forEach((v, k) => next.headers.set(k, v)); return next; }
