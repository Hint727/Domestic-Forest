import type { Context } from "./types";
import { body, fail, json, now } from "./utils";

type Row = Record<string, any>;
const TRON_USDT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const BSC_USDT = "0x55d398326f99059ff775485246999027b3197955";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
function hexToBigInt(hex: string) { return BigInt(hex || "0x0"); }
function exact(a: string, b: string) { return Math.abs(Number(a) - Number(b)) < 0.0000001; }

async function rpc(method: string, params: unknown[]) {
  const endpoints = ["https://bsc-dataseed.binance.org", "https://bsc-rpc.publicnode.com"];
  for (const endpoint of endpoints) { try { const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }); if (res.ok) { const value = await res.json() as Row; if (value.result) return value.result; } } catch { /* next endpoint */ } }
  throw new Error("BSC 节点暂时不可用");
}

async function verifyBsc(ctx: Context, txid: string, order: Row) {
  const receipt = await rpc("eth_getTransactionReceipt", [txid]) as Row; if (!receipt || receipt.status !== "0x1" || !receipt.blockNumber) throw new Error("BSC 交易不存在或执行失败");
  const latest = hexToBigInt(await rpc("eth_blockNumber", []) as string), blockNo = hexToBigInt(receipt.blockNumber); const required = BigInt(Math.max(1, Number(ctx.env.BSC_CONFIRMATIONS || 12)));
  if (latest - blockNo + 1n < required) throw new Error(`BSC 交易确认数不足，需要 ${required} 个区块`);
  const block = await rpc("eth_getBlockByNumber", [receipt.blockNumber, false]) as Row; const blockTime = Number(hexToBigInt(block.timestamp)); if (blockTime + 300 < order.created_at) throw new Error("交易时间早于订单创建时间");
  const wallet = String(order.wallet_address).toLowerCase();
  for (const log of receipt.logs || []) { if (String(log.address).toLowerCase() !== BSC_USDT || String(log.topics?.[0]).toLowerCase() !== TRANSFER_TOPIC) continue; const to = `0x${String(log.topics?.[2] || "").slice(-40)}`.toLowerCase(); const amount = Number(hexToBigInt(log.data)) / 1e18; if (to === wallet && exact(String(amount), order.crypto_amount)) return { block: Number(blockNo) }; }
  throw new Error("BSC 收款地址、金额或 USDT 合约不匹配");
}

function amountToUnits(value: string, decimals: number): bigint {
  const [whole = "0", fraction = ""] = String(value).split(".");
  return BigInt(whole || "0") * 10n ** BigInt(decimals)
    + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** 按收款地址、六位订单金额、时间窗和确认数发现 BEP-20 USDT 转账。 */
export async function detectBscPayment(ctx: Context, order: Row): Promise<boolean> {
  const conflict = await ctx.env.DB.prepare(
    "SELECT id FROM orders WHERE id<>? AND lower(wallet_address)=lower(?) AND crypto_amount=? AND status IN('PENDING','EXPIRED') AND created_at<=? AND expires_at>=? LIMIT 1",
  ).bind(order.id, order.wallet_address, order.crypto_amount, Number(order.expires_at) + 300, Number(order.created_at) - 120).first<Row>();
  if (conflict) return false;

  const latest = hexToBigInt(await rpc("eth_blockNumber", []) as string);
  const confirmations = BigInt(Math.max(1, Number(ctx.env.BSC_CONFIRMATIONS || 12)));
  const confirmedTip = latest - confirmations + 1n;
  if (confirmedTip < 0n) return false;
  const fromBlock = confirmedTip > 1500n ? confirmedTip - 1500n : 0n;
  const walletTopic = `0x${String(order.wallet_address).toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
  const logs = await rpc("eth_getLogs", [{
    fromBlock: `0x${fromBlock.toString(16)}`,
    toBlock: `0x${confirmedTip.toString(16)}`,
    address: BSC_USDT,
    topics: [TRANSFER_TOPIC, null, walletTopic],
  }]) as Row[];
  const expected = amountToUnits(String(order.crypto_amount), 18);
  const candidates: string[] = [];

  for (const event of logs || []) {
    if (hexToBigInt(String(event.data || "0x0")) !== expected) continue;
    const block = await rpc("eth_getBlockByNumber", [event.blockNumber, false]) as Row;
    const blockTime = Number(hexToBigInt(String(block.timestamp || "0x0")));
    if (blockTime < Number(order.created_at) - 120 || blockTime > Number(order.expires_at) + 300) continue;
    const txid = String(event.transactionHash || "").toLowerCase();
    if (!/^(0x)[a-f0-9]{64}$/.test(txid)) continue;
    const used = await ctx.env.DB.prepare("SELECT order_id FROM payment_events WHERE txid=? UNION SELECT id order_id FROM orders WHERE txid=? LIMIT 1").bind(txid, txid).first<Row>();
    if (!used) candidates.push(txid);
  }
  const unique = [...new Set(candidates)];
  if (unique.length !== 1) return false;

  const verified = await verifyBsc(ctx, unique[0], order);
  const ts = now();
  // 先抢占全局唯一 TXID，再确认归属；并发刷新也不能把一笔交易核销给两个订单。
  await ctx.env.DB.prepare("INSERT OR IGNORE INTO payment_events(txid,order_id,chain,block_number,verified_at) VALUES(?,?,?,?,?)").bind(unique[0], order.id, order.payment_method, verified.block, ts).run();
  const claimed = await ctx.env.DB.prepare("SELECT order_id FROM payment_events WHERE txid=?").bind(unique[0]).first<Row>();
  if (claimed?.order_id !== order.id) return false;
  await ctx.env.DB.prepare("UPDATE orders SET status='PAID',txid=?,paid_at=?,updated_at=? WHERE id=? AND status IN('PENDING','EXPIRED')").bind(unique[0], ts, ts, order.id).run();
  return true;
}

async function verifyTron(_ctx: Context, txid: string, order: Row) {
  const eventsRes = await fetch(`https://api.trongrid.io/v1/transactions/${encodeURIComponent(txid)}/events`); if (!eventsRes.ok) throw new Error("TRON 节点暂时不可用"); const payload = await eventsRes.json() as Row;
  const solidRes = await fetch("https://api.trongrid.io/walletsolidity/gettransactioninfobyid", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ value: txid }) }); const solid = await solidRes.json() as Row; if (!solid?.id) throw new Error("TRC-20 交易尚未达到不可逆确认");
  const expectedHex = tronToHex(String(order.wallet_address));
  for (const event of payload.data || []) { if (event.event_name !== "Transfer" || event.contract_address !== TRON_USDT) continue; const toRaw = String(event.result?.to || ""); const toHex = toRaw.startsWith("T") ? tronToHex(toRaw) : toRaw.replace(/^0x|^41/, "").toLowerCase(); const amount = Number(event.result?.value || 0) / 1e6; const timestamp = Number(event.block_timestamp || 0) / 1000; if (timestamp && timestamp + 300 < order.created_at) throw new Error("交易时间早于订单创建时间"); if (toHex === expectedHex && exact(String(amount), order.crypto_amount)) return { block: Number(event.block_number || 0) }; }
  throw new Error("TRC-20 收款地址、金额或 USDT 合约不匹配");
}

export async function submitTxid(ctx: Context) {
  const data = await body<Row>(ctx.request), txid = String(data.txid || "").trim(); if (!/^(0x)?[a-fA-F0-9]{64}$/.test(txid)) return fail(50003, "TXID 格式不正确");
  const order = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(ctx.params.id).first<Row>(); if (!order || !((ctx.user && (ctx.user.role === "ADMIN" || order.owner_id === ctx.user.id)) || (!order.owner_id && order.session_hash === ctx.sessionToken))) return fail(40001, "订单不存在", 404);
  if (order.status !== "PENDING") return fail(40005, "订单状态不允许验证"); if (order.expires_at <= now()) return fail(40002, "订单已过期");
  const duplicate = await ctx.env.DB.prepare("SELECT order_id FROM payment_events WHERE txid=? UNION SELECT id order_id FROM orders WHERE txid=? LIMIT 1").bind(txid, txid).first<Row>(); if (duplicate) return fail(50004, "TXID 已被使用", 409);
  try {
    const chain = String(order.payment_method); const result = chain === "usdt_trc20" ? await verifyTron(ctx, txid, order) : chain === "usdt_bep20" ? await verifyBsc(ctx, txid, order) : null; if (!result) return fail(50006, "该订单不是 USDT 订单");
    const ts = now(); await ctx.env.DB.batch([ctx.env.DB.prepare("INSERT INTO payment_events(txid,order_id,chain,block_number,verified_at) VALUES(?,?,?,?,?)").bind(txid, order.id, chain, result.block, ts), ctx.env.DB.prepare("UPDATE orders SET status='PAID',txid=?,paid_at=?,updated_at=? WHERE id=? AND status='PENDING'").bind(txid, ts, ts, order.id)]); return json({ result: "AUTO_APPROVED", reason: "链上交易验证通过" });
  } catch (error) { const reason = error instanceof Error ? error.message : "链上验证失败"; await ctx.env.DB.prepare("INSERT OR IGNORE INTO unmatched_transactions(id,txid,order_id,chain,reason,created_at) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(), txid, order.id, order.payment_method, reason, now()).run(); return json({ result: "AUTO_REJECTED", reason }); }
}

const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function tronToHex(address: string) { let value = 0n; for (const char of address) { const n = alphabet.indexOf(char); if (n < 0) return ""; value = value * 58n + BigInt(n); } let hex = value.toString(16).padStart(50, "0"); for (const char of address) { if (char !== "1") break; hex = `00${hex}`; } return hex.slice(2, 42).toLowerCase(); }
