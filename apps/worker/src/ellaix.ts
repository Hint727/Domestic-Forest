import { createHash } from "node:crypto";
import type { Context, Env } from "./types";
import { body, fail, json, now, sha256 } from "./utils";
import { assertNewPurchaseEnabled, authorizePurchase, purchaseResult, PurchaseSafetyBlocked, usdMicros } from "./purchase-safety";
import { HstoraPendingError } from "./hstora";

type Row = Record<string, any>;
const ORIGIN = "https://ellaixshop.com";
const paths = new Set(["items","item","inventory","inventoryState","stock","valuation","draftCard","draft","trade","query"]);
export function ellaixCurrency(env: Env) {
  const currency = String(env.ELLAIX_CURRENCY || "USDT").trim().toUpperCase();
  if (!["CNY","USD","USDT"].includes(currency)) throw new Error("请在服务端设置 ELLAIX_CURRENCY，与 ELLAIXSHOP 账户实际结算币种一致");
  return currency;
}
const comparableCurrency=(value:unknown)=>String(value).toUpperCase()==="USDT"?"USD":String(value).toUpperCase();

// Match PHP ksort + urldecode(http_build_query(...)). Array order is preserved.
function entries(value: Row, prefix = ""): Array<[string,string]> {
  const out: Array<[string,string]> = [];
  for (const key of Object.keys(value)) {
    const v = value[key], name = prefix ? `${prefix}[${key}]` : key;
    if (v === null || v === undefined) continue;
    if (typeof v === "object") out.push(...entries(v,name));
    else out.push([name,typeof v === "boolean" ? (v ? "1" : "0") : String(v)]);
  }
  return out;
}
export function ellaixSignedForm(payload: Row, appId: string, appKey: string) {
  const data: Row = {...payload,app_id:appId}; delete data.sign;
  const ordered: Row = {};
  for (const key of Object.keys(data).sort()) if (data[key] !== "") ordered[key] = data[key];
  const fields = entries(ordered);
  // urldecode also interprets percent escapes and '+' in the unencoded app_key.
  const keyBytes = new TextEncoder().encode(appKey);
  const bodyCanonical = fields.map(([k,v])=>`${k}=${v}`).join("&")+"&key=";
  const hash = createHash("md5");
  hash.update(new TextEncoder().encode(bodyCanonical));
  // Normal keys use UTF-8; percent escapes are PHP's byte-level urldecode.
  if (!/[+%]/.test(appKey)) hash.update(keyBytes);
  else {
    const bytes: number[]=[];
    for(let i=0;i<appKey.length;){if(appKey[i]==="%" && /^[0-9a-f]{2}$/i.test(appKey.slice(i+1,i+3))){bytes.push(parseInt(appKey.slice(i+1,i+3),16));i+=3;}else{const cp=appKey.codePointAt(i)!;bytes.push(...new TextEncoder().encode(cp===43?" ":String.fromCodePoint(cp)));i+=cp>65535?2:1;}}
    hash.update(new Uint8Array(bytes));
  }
  const form = new URLSearchParams(fields); form.set("sign",hash.digest("hex")); return form;
}

export async function ellaixRequest(env: Env, action: string, payload: Row = {}): Promise<any> {
  if (!paths.has(action) && action !== "connect") throw new Error("无效的 ELLAIXSHOP 接口");
  const appId=env.ELLAIX_APP_ID?.trim(),appKey=env.ELLAIX_APP_KEY;
  if(!appId||!appKey)throw new Error("ELLAIXSHOP 商户 ID 或密钥未配置");
  const path=action==="connect"?"/shared/authentication/connect":`/shared/commodity/${action}`;
  const response=await fetch(`${ORIGIN}${path}`,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:ellaixSignedForm(payload,appId,appKey).toString(),redirect:"manual",signal:AbortSignal.timeout(20000)});
  if(response.status>=300&&response.status<400)throw new Error("ELLAIXSHOP 接口发生跳转，已停止请求，密钥不会转发到其他域名");
  const result=await response.json().catch(()=>null) as Row|null;
  if(!response.ok||Number(result?.code)!==200){
    // Upstream errors may echo request data. Never return credentials or signatures.
    const msg=String(result?.msg||`接口请求失败（${response.status}）`).slice(0,300);
    const safe=msg.includes(appKey)||msg.includes("sign=")?"上游拒绝请求，请核对接口配置或 IP 白名单":msg;
    throw new Error(`ELLAIXSHOP：${safe}`);
  }
  return result?.data;
}

export type EllaixRef = {code:string;race?:string;sku?:Record<string,string>};
export function ellaixRef(value: unknown): EllaixRef {
  const text=String(value||"").trim();
  let parsed: any={code:text};
  if(text.startsWith("{")){try{parsed=JSON.parse(text)}catch{throw new Error("ELLAIXSHOP 规格配置格式错误")}}
  if(!parsed||typeof parsed.code!=="string"||!/^[-a-zA-Z0-9_]{1,200}$/.test(parsed.code))throw new Error("请输入 ELLAIXSHOP 商品编码（不是数字商品 ID 或网页链接）");
  const out: EllaixRef={code:parsed.code};
  if(parsed.race!==undefined){if(typeof parsed.race!=="string"||parsed.race.length>100)throw new Error("商品种类无效");out.race=parsed.race;}
  if(parsed.sku!==undefined){if(!parsed.sku||Array.isArray(parsed.sku)||typeof parsed.sku!=="object"||Object.keys(parsed.sku).length>20)throw new Error("商品 SKU 无效");out.sku={};for(const [k,v] of Object.entries(parsed.sku)){if(!k||/[\[\]]/.test(k)||k.length>100||typeof v!=="string"||v.length>200)throw new Error("商品 SKU 无效");out.sku[k]=v;}}
  return out;
}
export function ellaixReference(value: unknown) { const r=ellaixRef(value); return r.race||r.sku?JSON.stringify(r):r.code; }
export async function validateEllaixSetup(env:Env,data:Row,external:string) {
  const primary=ellaixReference(external);
  const sources=Array.isArray(data.supplier_sources)&&data.supplier_sources.length?data.supplier_sources:[{supplier_code:"ellaix",external_product_id:primary}];
  if(sources.length>10||data.split_purchase_enabled===true||sources.some((s:Row)=>s.split_purchase_enabled===true))throw new Error("ELLAIXSHOP 最多配置 10 个等价货源，暂不支持跨货源拆单");
  const seen=new Set<string>();
  for(const [index,source] of sources.entries()) {
    if(source.supplier_code!=="ellaix")throw new Error("ELLAIXSHOP 商品不能混用其他平台的货源");
    const ref=ellaixReference(source.external_product_id);
    if(index===0&&ref!==primary)throw new Error("主货源与商品编码不一致，请重新检测商品");
    if(seen.has(ref))throw new Error("同一货源不能重复添加");seen.add(ref);
    if(index>0&&source.equivalence_confirmed!==true)throw new Error("请先确认备用货源的交付内容完全一致");
    await getEllaixProduct(env,ref);
  }
}
function assertConfiguration(item: Row,ref: EllaixRef) {
  const config=item.config||{};
  if(config.category&&Object.keys(config.category).length&&!ref.race)throw new Error("该商品有多个种类，请先选择种类后再检测");
  if(config.sku&&Object.keys(config.sku).length&&!ref.sku)throw new Error("该商品有多个 SKU，请先配置 SKU 后再检测");
  if(Array.isArray(item.widget)&&item.widget.length)throw new Error("该商品要求买家填写额外资料，当前不能作为固定卡密自动上架，请先使用其他无需填写资料的商品");
  if(![0,2].includes(Number(item.contact_type||0)))throw new Error("该商品要求手机或 QQ 联系方式，当前订单只收集邮箱，不能自动上架");
}
export function ellaixStock(raw:unknown) {
  if(raw===null||raw===undefined||String(raw).trim()===""||!/^\d+$/.test(String(raw)))throw new Error("ELLAIXSHOP 未返回明确的数量库存，不能按 0 或无限库存处理");
  const stock=Number(raw);if(!Number.isSafeInteger(stock)||stock<0)throw new Error("ELLAIXSHOP 库存格式异常");return stock;
}
export async function getEllaixProduct(env: Env, value: string) {
  const ref=ellaixRef(value),item=await ellaixRequest(env,"item",{code:ref.code});
  if(!item||typeof item!=="object")throw new Error("ELLAIXSHOP 商品详情格式异常");
  assertConfiguration(item,ref);
  const delivery=Number(item.delivery_way);
  if(![0,1].includes(delivery))throw new Error("ELLAIXSHOP 未返回可识别的交付方式");
  const stock=await ellaixRequest(env,"stock",ref);
  if(delivery===1)await ellaixRequest(env,"inventoryState",{shared_code:ref.code,num:Math.max(1,Number(item.minimum||1)),race:ref.race||"",card_id:0});
  const currency=ellaixCurrency(env),quantity=Math.max(1,Number(item.minimum||1));
  const quote=await ellaixRequest(env,"valuation",{...ref,num:quantity,card_id:0});
  const total=Number(quote?.price);
  if(!Number.isFinite(total)||total<=0)throw new Error("ELLAIXSHOP 返回的采购报价无效");
  if(quote?.currency_code && comparableCurrency(quote.currency_code)!==comparableCurrency(currency))throw new Error("ELLAIXSHOP 询价币种与服务端配置不一致");
  return {...item,id:ellaixReference(value),code:ref.code,price:total/quantity,currency,stock_raw:stock?.stock??null,stock_available:delivery===1?Math.min(Number(item.maximum)||5000,5000):ellaixStock(stock?.stock),delivery_type:delivery===0?"auto":"manual",minimum:quantity,maximum:Number(item.maximum||0),price_tiers:[],product_url:ORIGIN,short_description:"",updated_at:null};
}
export async function ellaixQuote(env:Env,reference:string,quantity:number,checkedItem?:Row) {
  const ref=ellaixRef(reference),item=checkedItem || await getEllaixProduct(env,reference);
  if(!Number.isSafeInteger(quantity)||quantity<item.minimum||item.maximum>0&&quantity>item.maximum)throw new Error(`ELLAIXSHOP 购买数量需在 ${item.minimum} 至 ${item.maximum||5000} 之间`);
  if(item.stock_available<quantity)throw new Error("ELLAIXSHOP 实时库存不足");
  await ellaixRequest(env,"inventoryState",{shared_code:ref.code,num:quantity,race:ref.race||"",card_id:0});
  const quote=quantity===item.minimum?{price:item.price*quantity,currency_code:item.currency}:await ellaixRequest(env,"valuation",{...ref,num:quantity,card_id:0});
  const total=Number(quote?.price);if(!Number.isFinite(total)||total<=0)throw new Error("ELLAIXSHOP 采购报价无效");
  if(quote?.currency_code&&comparableCurrency(quote.currency_code)!==comparableCurrency(item.currency))throw new Error("ELLAIXSHOP 询价币种不一致");
  return {item,total,currency:item.currency};
}
export function ellaixUsd(env:Env,amount:number,currency:string) {
  const rate=Number(env.CNY_PER_USDT);
  if(currency==="CNY"&&(!Number.isFinite(rate)||rate<=0))throw new Error("人民币兑 USDT 换算配置无效");
  const usd=amount/(currency==="CNY"?rate:1);
  return usdMicros((Math.ceil(usd*1e6)/1e6).toFixed(6));
}
export async function checkEllaixProduct(ctx:Context) {
  if(ctx.user?.role!=="ADMIN")return fail(10003,"无权访问",403);
  try {const d=await body<Row>(ctx.request),p=await getEllaixProduct(ctx.env,String(d.product_ref||""));return json({id:p.id,name:String(p.name||""),short_description:"",description:String(p.description||""),price:p.price,currency:p.currency,delivery_type:p.delivery_type,price_tiers:[],product_url:ORIGIN,updated_at:null,stock_raw:p.stock_raw,stock_available:p.delivery_type==="manual"?null:p.stock_available,integration_warning:p.delivery_type==="manual"?"人工交付商品，需确认允许付款后等待供应商发货":""});}
  catch(e){return fail(60001,e instanceof Error?e.message:"ELLAIXSHOP 商品检测失败",502)}
}
export async function ellaixCatalog(ctx:Context) {
  if(ctx.user?.role!=="ADMIN")return fail(10003,"无权访问",403);
  try{const data=await ellaixRequest(ctx.env,"items");if(!Array.isArray(data))throw new Error("商品目录格式异常");return json(data.map((c:Row)=>({id:String(c.id),name:String(c.name||""),children:(Array.isArray(c.children)?c.children:[]).map((p:Row)=>({code:String(p.code||""),name:String(p.name||""),price:p.user_price??p.price,stock:p.stock??null}))})));}
  catch(e){return fail(60001,e instanceof Error?e.message:"ELLAIXSHOP 商品目录读取失败",502)}
}

export async function purchaseEllaix(env:Env,item:Row,product:Row,idem:string) {
  const external=`ellaix-${await sha256(idem)}`,quantity=Number(item.quantity);
  let stored=await env.DB.prepare("SELECT * FROM ellaix_purchases WHERE external_order_id=?").bind(external).first<Row>();
  let order:Row;
  if(stored?.trade_no){order=await ellaixRequest(env,"query",{tradeNo:stored.trade_no});if(Number(order?.status)!==1)throw new HstoraPendingError(String(stored.trade_no));}
  else {
    if(await env.DB.prepare("SELECT external_order_id FROM supplier_spend_authorizations WHERE external_order_id=?").bind(external).first())throw new PurchaseSafetyBlocked("ELLAIXSHOP 采购结果待核对，不会再次扣款，请核对上游订单");
    const q=await ellaixQuote(env,String(product.external_product_id),quantity);
    if(q.item.delivery_type==="manual"&&Number(product.manual_delivery_confirmed)!==1)throw new Error("人工交付商品尚未确认上架");
    const micros=ellaixUsd(env,q.total,q.currency),sale=ellaixUsd(env,Number(item.unit_price)*quantity,String(item.currency||product.currency||"CNY"));
    if(micros>=sale)throw new Error("ELLAIXSHOP 实时采购价已达到或超过售价，已停止采购");
    const rate=q.currency==="CNY"?Number(env.CNY_PER_USDT):1;
    await env.DB.prepare("INSERT OR IGNORE INTO ellaix_purchases(external_order_id,reference,quantity,currency,conversion_rate,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(external,String(product.external_product_id),quantity,q.currency,String(rate),now(),now()).run();
    await authorizePurchase(env,item,external,String(product.external_product_id),micros,"ellaix");
    const ref=ellaixRef(product.external_product_id);
    try {
      await assertNewPurchaseEnabled(env);
      order=await ellaixRequest(env,"trade",{shared_code:ref.code,race:ref.race||"",sku:ref.sku,num:quantity,request_no:external,contact:`forest-${external.slice(-16)}@example.invalid`,password:await sha256(`${external}:${env.INVENTORY_SECRET}`),card_id:0,device:0});
      if(!order?.tradeNo||!Number.isFinite(Number(order.amount))||Number(order.amount)<=0)throw new Error("ELLAIXSHOP 采购响应缺少订单号或实际扣款金额，请核对上游订单");
      await env.DB.prepare("UPDATE ellaix_purchases SET trade_no=?,updated_at=? WHERE external_order_id=?").bind(String(order.tradeNo),now(),external).run();
      if(order.currency_code&&comparableCurrency(order.currency_code)!==comparableCurrency(q.currency))throw new Error("ELLAIXSHOP 实际扣款币种异常，已保留上游订单，请人工核对");
      await purchaseResult(env,external,{id:String(order.tradeNo),total_amount:(Math.ceil(Number(order.amount)/rate*1e6)/1e6).toFixed(6),currency:"USD"});
    } catch(e){await purchaseResult(env,external);throw e;}
    stored=await env.DB.prepare("SELECT * FROM ellaix_purchases WHERE external_order_id=?").bind(external).first<Row>();
  }
  const secret=typeof order.secret==="string"?order.secret.trim():"";
  if(!secret||/等待.{0,12}(发货|交付)|待发货|未发货|发货中|pending|processing/i.test(secret))throw new HstoraPendingError(String(stored?.trade_no||order.tradeNo||""));
  const items=quantity===1?[secret]:secret.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(items.length!==quantity)throw new Error("ELLAIXSHOP 交付内容与购买数量不匹配，已保留上游订单，请人工核对，系统不会重复采购");
  return {orderId:String(stored?.trade_no||order.tradeNo),items};
}
