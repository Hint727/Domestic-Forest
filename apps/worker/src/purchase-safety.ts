import type { Context, Env, D1PreparedStatement } from "./types";
import { body, fail, hmac, id, json, now } from "./utils";
import { canonicalTxid, verifyPaymentEvidence } from "./payment";

type Row=Record<string,any>;
export class PurchaseSafetyBlocked extends Error {}
export const defaultPurchasePolicy={enabled:false,single_enabled:true,single_micros:20_000_000,hour_enabled:true,hour_micros:100_000_000,day_enabled:true,day_micros:300_000_000,breaker_enabled:true,burst_count:10,burst_seconds:60,failure_count:3};
type Policy=typeof defaultPurchasePolicy;

export function purchaseSecretReady(env:Env) {
  const s=env.PURCHASE_AUTH_SECRET;
  return Boolean(s && s.length>=48 && ![env.JWT_SECRET,env.INVENTORY_SECRET,env.HSTORA_API_SECRET,env.ELLAIX_APP_KEY].includes(s));
}
function secret(env:Env) { if(!purchaseSecretReady(env))throw new PurchaseSafetyBlocked("采购签名密钥未配置或未独立设置，已阻止新增采购");return env.PURCHASE_AUTH_SECRET!; }
export function usdMicros(value:unknown) {
  const text=String(value);
  if(!/^\d{1,7}(\.\d{1,6})?$/.test(text))throw new PurchaseSafetyBlocked("采购金额格式错误");
  const [whole,fraction=""]=text.split('.'), result=Number(whole)*1_000_000+Number(fraction.padEnd(6,'0'));
  if(!Number.isSafeInteger(result)||result<=0)throw new PurchaseSafetyBlocked("采购金额必须大于零");return result;
}
const itemShape=(i:Row)=>({id:String(i.id),product_id:String(i.product_id),spec_id:i.spec_id||null,quantity:Number(i.quantity),unit_price:String(i.unit_price),currency:String(i.currency||'CNY').toUpperCase()});
function orderShape(o:Row) {return {id:String(o.id),payment_method:String(o.payment_method),wallet_address:String(o.wallet_address),crypto_amount:String(o.crypto_amount),created_at:Number(o.created_at),expires_at:Number(o.expires_at)};}

export async function sealCheckout(env:Env,order:Row,items:Row[]):Promise<D1PreparedStatement> {
  const payload=JSON.stringify({v:1,order:orderShape(order),items:items.map(itemShape).sort((a,b)=>a.id.localeCompare(b.id))});
  const signature=await hmac(secret(env),`purchase-order-v1:${payload}`);
  return env.DB.prepare("INSERT INTO purchase_order_snapshots(order_id,payload,signature,created_at) VALUES(?,?,?,?)").bind(order.id,payload,signature,now());
}

async function policy(env:Env) {
  const row=await env.DB.prepare("SELECT * FROM purchase_control WHERE id=1").first<Row>();
  if(!row?.signature)return {row,config:{...defaultPurchasePolicy},trusted:false};
  const valid=await hmac(secret(env),`purchase-policy-v1:${row.config_json}`)===row.signature;
  if(!valid)throw new PurchaseSafetyBlocked("采购设置签名不符，已停止新增采购");
  return {row,config:JSON.parse(row.config_json) as Policy,trusted:true};
}

export async function assertNewPurchaseEnabled(env:Env) {
  secret(env);const state=await policy(env);
  if(!state.trusted || !state.config.enabled || state.row?.tripped_at)throw new PurchaseSafetyBlocked("自动采购已暂停或熔断，暂不接受新的 API 商品订单");
}

export async function purchaseAlert(env:Env,code:string,message:string,orderId?:string) {
  const key=`${code}:${orderId||'system'}:${Math.floor(now()/300)}`;
  const inserted=await env.DB.prepare("INSERT OR IGNORE INTO purchase_security_alerts(id,code,order_id,message,created_at) VALUES(?,?,?,?,?)").bind(key,code,orderId||null,message.slice(0,500),now()).run();
  if(Number(inserted.meta?.changes))console.error(JSON.stringify({event:'PURCHASE_SECURITY_ALERT',code,order_id:orderId||null,message}));
}
export async function tripPurchases(env:Env,reason:string) {
  await env.DB.prepare("UPDATE purchase_control SET tripped_at=?,trip_reason=?,updated_at=? WHERE id=1 AND tripped_at IS NULL").bind(now(),reason,now()).run();
  await purchaseAlert(env,'CIRCUIT_OPEN',reason);
}

export async function checkPurchaseEvidence(env:Env,item:Row) {
  const snapshot=await env.DB.prepare("SELECT * FROM purchase_order_snapshots WHERE order_id=?").bind(item.order_id).first<Row>();
  if(!snapshot || await hmac(secret(env),`purchase-order-v1:${snapshot.payload}`)!==snapshot.signature)throw new PurchaseSafetyBlocked("缺少有效的原始订单签名，禁止采购；旧订单需人工核查");
  const signed=JSON.parse(snapshot.payload),order=await env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(item.order_id).first<Row>();
  if(!order || !['PAID','DELIVERED'].includes(order.status) || JSON.stringify(signed.order)!==JSON.stringify(orderShape(order)))throw new PurchaseSafetyBlocked("订单付款快照已被修改或订单未付款，禁止采购");
  const original=signed.items.find((i:Row)=>i.id===String(item.id));
  const stored=await env.DB.prepare("SELECT * FROM order_items WHERE id=? AND order_id=?").bind(item.id,item.order_id).first<Row>();
  if(!original || !stored || JSON.stringify(itemShape(stored))!==JSON.stringify(original) ||
    String(item.product_id)!==original.product_id || (item.spec_id||null)!==original.spec_id ||
    String(item.unit_price)!==original.unit_price || String(item.currency||'CNY').toUpperCase()!==original.currency ||
    !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity)<1 || Number(item.quantity)>original.quantity)
    throw new PurchaseSafetyBlocked("商品、规格、数量或价格不符合原始付款订单，禁止采购");
  const payment=await env.DB.prepare("SELECT * FROM payment_events WHERE order_id=? AND lower(replace(lower(txid),'0x',''))=?").bind(order.id,canonicalTxid(String(order.txid||''))).first<Row>();
  if(!payment || payment.chain!==order.payment_method)throw new PurchaseSafetyBlocked("缺少独立付款记录；仅手动标记已付款不能触发采购");
  // Re-query the chain for every NEW charge. A PAID flag or a forged D1 receipt is insufficient.
  try { await verifyPaymentEvidence(env,order,String(payment.txid)); }
  catch { throw new PurchaseSafetyBlocked("链上付款证据未通过独立复核，已阻止采购"); }
  const subtotal=(i:Row)=>Number(i.unit_price)*Number(i.quantity);
  const total=signed.items.reduce((sum:number,i:Row)=>sum+subtotal(i),0);
  const credit=Math.floor(Number(order.crypto_amount)*1_000_000*subtotal(original)/total);
  if(!Number.isSafeInteger(credit)||credit<=0)throw new PurchaseSafetyBlocked("订单可采购金额异常");
  return {allowed_quantity:original.quantity,allowed_item_micros:credit};
}

export async function authorizePurchase(env:Env,item:Row,externalId:string,productRef:string,costMicros:number,supplier = "hstora") {
  try {
    if (!["hstora","ellaix"].includes(supplier)) throw new PurchaseSafetyBlocked("不支持的采购供应商");
    await assertNewPurchaseEnabled(env);
    const allowance=await checkPurchaseEvidence(env,item),state=await policy(env);
    // An uncertain POST is never reissued automatically, even after an upstream lookup 404.
    if(await env.DB.prepare("SELECT external_order_id FROM supplier_spend_authorizations WHERE external_order_id=?").bind(externalId).first())throw new PurchaseSafetyBlocked("此采购已提交或结果待核对，不会重复扣款；请先核对供应商订单");
    if(!Number.isSafeInteger(costMicros)||costMicros<=0)throw new PurchaseSafetyBlocked("采购报价异常");
    await env.DB.prepare("INSERT INTO supplier_spend_authorizations(external_order_id,order_id,order_item_id,supplier,product_ref,quantity,cost_micros,allowed_quantity,allowed_item_micros,policy_json,policy_signature,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'RESERVED',?,?)")
      .bind(externalId,item.order_id,item.id,supplier,productRef,Number(item.quantity),costMicros,allowance.allowed_quantity,allowance.allowed_item_micros,state.row!.config_json,state.row!.signature,now(),now()).run();
  } catch(error) {
    const raw=String(error),reason=raw.includes('PURCHASE_SINGLE_LIMIT')?'单笔采购额度已超限':raw.includes('PURCHASE_HOUR_LIMIT')?'每小时采购总额已超限':raw.includes('PURCHASE_DAY_LIMIT')?'每日采购总额已超限':raw.includes('PURCHASE_EXCEEDS_PAID_ITEM')?'采购超过该商品实付款或数量':raw.includes('PURCHASE_BURST')?'短时间内连续采购超过阈值':error instanceof PurchaseSafetyBlocked?error.message:'采购授权失败，已停止新增采购';
    await purchaseAlert(env,'PURCHASE_BLOCKED',reason,item.order_id);
    if(raw.includes('PURCHASE_BURST'))await tripPurchases(env,reason);
    throw new PurchaseSafetyBlocked(reason);
  }
}

export async function purchaseResult(env:Env,externalId:string,result?:Row) {
  const held=await env.DB.prepare("SELECT * FROM supplier_spend_authorizations WHERE external_order_id=?").bind(externalId).first<Row>();
  if(!held)return; // Legacy existing supplier orders are lookup-only, no new charge.
  let actual:number|null=null,invalid=false;
  try { if(result?.total_amount!==undefined)actual=usdMicros(result.total_amount); }catch { invalid=true; }
  await env.DB.prepare("UPDATE supplier_spend_authorizations SET status=?,actual_micros=COALESCE(?,actual_micros),supplier_order_id=COALESCE(?,supplier_order_id),updated_at=? WHERE external_order_id=?").bind(result&&!invalid?'CONFIRMED':'UNCERTAIN',actual,result?.id?String(result.id):null,now(),externalId).run();
  if(invalid || result&&String(result.currency||'USD').toUpperCase()!=='USD' || actual!==null&&actual>Number(held.cost_micros))await tripPurchases(env,'供应商实际扣款超过报价或扣款数据异常，请核对余额和采购订单');
}

export async function recordSupplierFailure(env:Env,orderId:string) {
  await purchaseAlert(env,'SUPPLIER_FAILURE','供应商采购或交付核验失败，需要核对订单',orderId);
  const state=await policy(env);
  const recent=await env.DB.prepare("SELECT count(*) n FROM purchase_security_alerts WHERE code='SUPPLIER_FAILURE' AND created_at>=?").bind(now()-300).first<Row>();
  if(state.config.breaker_enabled && Number(recent?.n)>=state.config.failure_count)await tripPurchases(env,'五分钟内多个订单采购异常，已自动熔断');
}

export async function getPurchaseSafety(ctx:Context) {
  if(!ctx.user?.is_super_admin || ctx.user.role!=='ADMIN')return fail(10003,'仅限超级管理员',403);
  let state;try{state=await policy(ctx.env)}catch{state={row:null,config:{...defaultPurchasePolicy},trusted:false}}
  const usage=await ctx.env.DB.prepare("SELECT COALESCE(sum(CASE WHEN created_at>=? OR status IN('RESERVED','UNCERTAIN') THEN max(cost_micros,COALESCE(actual_micros,0)) ELSE 0 END),0) hour_micros,COALESCE(sum(CASE WHEN created_at>=? OR status IN('RESERVED','UNCERTAIN') THEN max(cost_micros,COALESCE(actual_micros,0)) ELSE 0 END),0) day_micros,sum(CASE WHEN status IN('RESERVED','UNCERTAIN') THEN 1 ELSE 0 END) uncertain_count FROM supplier_spend_authorizations")
    .bind(now()-3600,Math.floor((now()+28800)/86400)*86400-28800).first<Row>();
  const alerts=await ctx.env.DB.prepare("SELECT code,message,order_id,created_at FROM purchase_security_alerts ORDER BY created_at DESC LIMIT 20").all<Row>();
  return json({config:state.config,configured:state.trusted,secret_ready:purchaseSecretReady(ctx.env),tripped_at:state.row?.tripped_at||null,trip_reason:state.row?.trip_reason||null,usage,alerts:alerts.results||[]});
}

export async function updatePurchaseSafety(ctx:Context) {
  if(!ctx.user?.is_super_admin || ctx.user.role!=='ADMIN')return fail(10003,'仅限超级管理员',403);
  const data=await body<Row>(ctx.request),config={...defaultPurchasePolicy};
  for(const key of ['enabled','single_enabled','hour_enabled','day_enabled','breaker_enabled'] as const) {if(typeof data[key]!=='boolean')return fail(10001,'开关值必须是布尔值');config[key]=data[key];}
  for(const key of ['single_micros','hour_micros','day_micros','burst_count','burst_seconds','failure_count'] as const) {
    const v=Number(data[key]);if(!Number.isSafeInteger(v)||v<1||v>(key.endsWith('micros')?1_000_000_000_000:key==='burst_seconds'?3600:1000))return fail(10001,'采购限额或熔断参数不合法');config[key]=v;
  }
  if(config.enabled&&!purchaseSecretReady(ctx.env))return fail(10001,'请先配置独立采购签名密钥');
  // Even a disabled policy is signed; editing the D1 JSON cannot enable procurement.
  const payload=JSON.stringify(config),signature=await hmac(secret(ctx.env),`purchase-policy-v1:${payload}`);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("UPDATE purchase_control SET config_json=?,signature=?,updated_at=? WHERE id=1").bind(payload,signature,now()),
    ctx.env.DB.prepare("INSERT INTO operation_logs(id,user_id,username,action,target_type,detail,created_at) VALUES(?,?,?,'PURCHASE_POLICY_UPDATE','SECURITY',?,?)").bind(id(),ctx.user.id,ctx.user.username,payload,now()),
  ]);return getPurchaseSafety(ctx);
}

export async function resetPurchaseBreaker(ctx:Context) {
  if(!ctx.user?.is_super_admin || ctx.user.role!=='ADMIN')return fail(10003,'仅限超级管理员',403);
  const data=await body<Row>(ctx.request),reason=String(data.reason||'').trim();if(reason.length<4)return fail(10001,'请填写至少四个字的核查说明');
  await policy(ctx.env);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("UPDATE purchase_control SET tripped_at=NULL,trip_reason=NULL,updated_at=? WHERE id=1").bind(now()),
    ctx.env.DB.prepare("INSERT INTO operation_logs(id,user_id,username,action,target_type,detail,created_at) VALUES(?,?,?,'PURCHASE_BREAKER_RESET','SECURITY',?,?)").bind(id(),ctx.user.id,ctx.user.username,JSON.stringify({reason}),now()),
  ]);return getPurchaseSafety(ctx);
}
