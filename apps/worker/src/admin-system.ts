import { turnstileSceneDefaults, turnstileScenes } from "./turnstile-policy";
import { validPaymentRateConfig } from "./payment-rate";
import { settlePayment, recordPaymentFailure } from "./payment";
import { hashPassword, PASSWORD_STORAGE_ITERATIONS } from "./auth";
import type { Context } from "./types";
import { body, clientIp, decrypt, fail, id, iso, json, now, page, paginated } from "./utils";
type Row=Record<string,any>; const allowed=(c:Context)=>c.user?.role==="ADMIN";
async function audit(c:Context,a:string,t:string,target?:string,d?:unknown){await c.env.DB.prepare("INSERT INTO operation_logs(id,user_id,username,action,target_type,target_id,detail,ip_address,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id(),c.user?.id||null,c.user?.username||null,a,t,target||null,d?JSON.stringify(d):null,clientIp(c.request),now()).run();}
const secretField=(key:string)=>/(secret|private|password|api_v3_key|merchant_key|key|token)$/i.test(key);
export function maskConfig(value:unknown){const config=(value&&typeof value==="object"?value:{}) as Row;return Object.fromEntries(Object.entries(config).map(([key,item])=>[key,secretField(key)&&item?"••••••••":item]));}
function safeDetail(value:unknown){if(!value||typeof value!=="object")return value;return Object.fromEntries(Object.entries(value as Row).map(([key,item])=>[key,secretField(key)?"[REDACTED]":key==="config_data"?maskConfig(item):item]));}
function orderBrief(o:Row){return{id:o.id,order_no:o.order_no,total_amount:Number(o.fiat_amount),actual_amount:Number(o.fiat_amount),status:o.status,order_type:o.order_type,payment_method:o.payment_method,created_at:iso(o.created_at),email:o.email||"",points_deducted:0,points_discount:0,expires_at:iso(o.expires_at),paid_at:iso(o.paid_at),delivered_at:iso(o.delivered_at),user_id:o.owner_id,username:o.username||null,is_risk_flagged:Boolean(o.is_risk_flagged),usdt_tx_id:o.txid||undefined};}
async function orderFull(c:Context,o:Row){const items=await c.env.DB.prepare("SELECT * FROM order_items WHERE order_id=?").bind(o.id).all<Row>();return{...orderBrief(o),items:(items.results||[]).map(i=>({id:i.id,product_id:i.product_id,product_title:i.product_title,spec_name:i.spec_name,quantity:i.quantity,currency:i.currency||"CNY",unit_price:Number(i.unit_price),subtotal:Number(i.unit_price)*i.quantity}))};}

export async function dashboard(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const start=new Date();start.setHours(0,0,0,0);const month=new Date(start.getFullYear(),start.getMonth(),1);const q=async(s:number)=>c.env.DB.prepare("SELECT COALESCE(SUM(CAST(fiat_amount AS REAL)),0) sales,COUNT(*) orders FROM orders WHERE created_at>=? AND status IN('PAID','DELIVERED')").bind(s).first<Row>();const today=await q(Math.floor(start.getTime()/1000)),mon=await q(Math.floor(month.getTime()/1000)),all=await c.env.DB.prepare("SELECT COUNT(*) total,SUM(CASE WHEN status IN('PAID','DELIVERED') THEN 1 ELSE 0 END) paid FROM orders").first<Row>(),low=await c.env.DB.prepare("SELECT p.id,p.title,(SELECT COUNT(*) FROM inventory i WHERE i.product_id=p.id AND i.status='AVAILABLE') stock_available,p.low_stock_threshold FROM products p WHERE p.is_deleted=0 AND p.delivery_type='LOCAL' LIMIT 20").all<Row>(),todo=await c.env.DB.prepare("SELECT SUM(CASE WHEN status='PAID' THEN 1 ELSE 0 END) paid_pending_delivery,SUM(CASE WHEN is_risk_flagged=1 THEN 1 ELSE 0 END) risk_orders FROM orders").first<Row>(),tx=await c.env.DB.prepare("SELECT COUNT(*) n FROM unmatched_transactions WHERE status='PENDING'").first<Row>(),supplier=await c.env.DB.prepare("SELECT COUNT(*) n FROM product_supplier_sources WHERE is_enabled=1 AND (last_error IS NOT NULL OR last_checked_at IS NULL OR last_checked_at<?)").bind(now()-1800).first<Row>();return json({today_sales:Number(today?.sales||0),month_sales:Number(mon?.sales||0),today_orders:Number(today?.orders||0),month_orders:Number(mon?.orders||0),order_payment_rate:Number(all?.total?Number(all.paid||0)*100/Number(all.total):0),today_pv:null,today_uv:null,low_stock_products:(low.results||[]).filter(x=>Number(x.stock_available)<=Number(x.low_stock_threshold)),operational_todos:{paid_pending_delivery:Number(todo?.paid_pending_delivery||0),risk_orders:Number(todo?.risk_orders||0),txid_pending:Number(tx?.n||0),supplier_issues:Number(supplier?.n||0)}});}
export async function salesTrend(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const days=Math.min(90,Math.max(7,Number(c.url.searchParams.get("period")||30))),since=now()-days*86400,rows=await c.env.DB.prepare("SELECT date(created_at,'unixepoch') date,COALESCE(SUM(CAST(fiat_amount AS REAL)),0) sales_amount,COUNT(*) order_count FROM orders WHERE created_at>=? AND status IN('PAID','DELIVERED') GROUP BY date ORDER BY date").bind(since).all<Row>();return json((rows.results||[]).map(r=>({...r,sales_amount:Number(r.sales_amount),order_count:Number(r.order_count)})));}
export async function adminOrders(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const p=page(c.url),status=c.url.searchParams.get("status"),keyword=c.url.searchParams.get("keyword"),payment=c.url.searchParams.get("payment_method"),orderType=c.url.searchParams.get("order_type"),risk=c.url.searchParams.get("is_risk_flagged"),params:unknown[]=[];let where="1=1";if(status){where+=" AND o.status=?";params.push(status)}if(payment){where+=" AND o.payment_method=?";params.push(payment)}if(orderType){where+=" AND o.order_type=?";params.push(orderType)}if(risk!==null&&risk!==""){where+=" AND o.is_risk_flagged=?";params.push(Number(risk)?1:0)}if(keyword){where+=" AND (o.id LIKE ? OR o.order_no LIKE ? OR o.email LIKE ? OR o.txid LIKE ? OR EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=o.id AND oi.product_title LIKE ?))";for(let i=0;i<5;i++)params.push(`%${keyword}%`)}const count=await c.env.DB.prepare(`SELECT COUNT(*) n FROM orders o WHERE ${where}`).bind(...params).first<Row>(),rows=await c.env.DB.prepare(`SELECT o.*,u.username FROM orders o LEFT JOIN users u ON u.id=o.owner_id WHERE ${where} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`).bind(...params,p.pageSize,p.offset).all<Row>(),items=[];for(const o of rows.results||[])items.push(await orderFull(c,o));return json(paginated(items,Number(count?.n||0),p.page,p.pageSize));}
export async function adminOrder(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const o=await c.env.DB.prepare("SELECT o.*,u.username FROM orders o LEFT JOIN users u ON u.id=o.owner_id WHERE o.id=?").bind(c.params.id).first<Row>();return o?json(await orderFull(c,o)):fail(40001,"订单不存在",404);}
export async function markPaid(c:Context){
 if(!allowed(c)||!c.user?.is_super_admin)return fail(10003,"Forbidden",403);
 const d=await body<Row>(c.request),reason=String(d.reason||"").trim();
 if(reason.length<4)return fail(10001,"请填写至少 4 个字的手动确认原因");
 const updated=await c.env.DB.prepare("UPDATE orders SET status='PAID',paid_at=?,updated_at=? WHERE id=? AND status IN('PENDING','EXPIRED')").bind(now(),now(),c.params.id).run();
 if(!Number(updated.meta?.changes))return fail(40005,"订单状态已变化，请刷新后查看",409);
 await audit(c,"MARK_PAID","ORDER",c.params.id,{reason});return json(null);
}
export async function cardsByOrder(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const rows=await c.env.DB.prepare("SELECT i.*,p.title product_title,s.name spec_name FROM inventory i JOIN products p ON p.id=i.product_id LEFT JOIN product_specs s ON s.id=i.spec_id WHERE i.order_id=?").bind(c.params.id).all<Row>(),out=[];for(const r of rows.results||[])out.push({card_key_id:r.id,content:await decrypt(c.env.INVENTORY_SECRET,r.encrypted_content,r.content_iv),product_title:r.product_title,spec_name:r.spec_name,status:r.status==="RESERVED"?"LOCKED":r.status});await audit(c,"VIEW","CARD_KEY",c.params.id,{count:out.length,source:"ORDER"});return json(out);}

export async function users(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const p=page(c.url),k=c.url.searchParams.get("keyword"),where=k?"WHERE username LIKE ? OR email LIKE ?":"",params=k?[`%${k}%`,`%${k}%`]:[],count=await c.env.DB.prepare(`SELECT COUNT(*) n FROM users ${where}`).bind(...params).first<Row>(),rows=await c.env.DB.prepare(`SELECT id,username,email,role,points,is_deleted,created_at FROM users ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...params,p.pageSize,p.offset).all<Row>();return json(paginated((rows.results||[]).map(u=>({...u,created_at:iso(u.created_at)})),Number(count?.n||0),p.page,p.pageSize));}
export async function toggleUser(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);if(c.params.id===c.user!.id)return fail(10001,"不能停用当前管理员");const target=await c.env.DB.prepare("SELECT role,is_super_admin FROM users WHERE id=?").bind(c.params.id).first<Row>();
if(target?.is_super_admin || (target?.role==="ADMIN" && !c.user?.is_super_admin))return fail(10003,"仅超级管理员可管理其他管理员，超级管理员不可停用",403);
const d=await body<Row>(c.request);await c.env.DB.prepare("UPDATE users SET is_deleted=?,updated_at=? WHERE id=?").bind(Number(d.is_deleted)?1:0,now(),c.params.id).run();await audit(c,"TOGGLE","USER",c.params.id,d);return json(null);}

export async function listPayments(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const rows=await c.env.DB.prepare("SELECT * FROM payment_channels WHERE is_deleted=0 ORDER BY sort_order").all<Row>();return json((rows.results||[]).map(r=>({id:r.id,channel_code:r.channel_code,channel_name:r.channel_name,provider_type:r.provider_type,config_data:maskConfig(JSON.parse(r.config_data||"{}")),is_enabled:Boolean(r.is_enabled),sort_order:r.sort_order,created_at:iso(r.created_at)})));}
export async function createPayment(c:Context) {
  if(!allowed(c))return fail(10003,"无权访问",403);
  const d=await body<Row>(c.request),pid=id(),ts=now();
  const code=String(d.channel_code||"").trim(),name=String(d.channel_name||"").trim();
  if(!code || !name)return fail(10001,"请选择支付方式并填写渠道名称");
  const config=d.config_data && typeof d.config_data==="object" ? d.config_data : {};
  if(["usdt_trc20","usdt_bep20"].includes(code)) {
    if(!String(config.wallet_address||"").trim())return fail(10001,"请填写收款钱包地址");
    if(!validPaymentRateConfig(config))return fail(10001,"请选择自动或手动汇率，并填写大于 0 的备用汇率");
    const rate=Number(config.cny_per_usdt);
    if(!Number.isFinite(rate)||rate<=0)return fail(10001,"人民币兑 USDT 汇率必须大于 0");
  }
  const saved=await c.env.DB.prepare("INSERT INTO payment_channels(id,channel_code,channel_name,provider_type,config_data,is_enabled,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(channel_code) DO UPDATE SET channel_name=excluded.channel_name,provider_type=excluded.provider_type,config_data=excluded.config_data,is_enabled=excluded.is_enabled,sort_order=excluded.sort_order,is_deleted=0,updated_at=excluded.updated_at WHERE payment_channels.is_deleted=1").bind(pid,code,name,d.provider_type||"usdt",JSON.stringify(config),d.is_enabled===false?0:1,Number(d.sort_order||0),ts,ts).run();
  if(!Number(saved.meta?.changes))return fail(10001,"该支付方式已存在，请编辑已有渠道，或先删除后重新添加",409);
  const actual=await c.env.DB.prepare("SELECT id FROM payment_channels WHERE channel_code=?").bind(code).first<Row>();
  await audit(c,"CREATE","PAYMENT",actual?.id||pid,safeDetail(d));
  return json(null,201);
}
export async function updatePayment(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const d=await body<Row>(c.request),r=await c.env.DB.prepare("SELECT * FROM payment_channels WHERE id=?").bind(c.params.id).first<Row>();if(!r)return fail(10004,"支付渠道不存在",404);const before=JSON.parse(r.config_data||"{}") as Row,incoming=(d.config_data&&typeof d.config_data==="object"?d.config_data:{}) as Row,merged={...before};for(const[key,value]of Object.entries(incoming))if(value!=="••••••••"&&value!=="")merged[key]=value;if(["usdt_trc20","usdt_bep20"].includes(r.channel_code)&&!validPaymentRateConfig(merged))return fail(10001,"请选择自动或手动汇率，并填写大于 0 的备用汇率");await c.env.DB.prepare("UPDATE payment_channels SET channel_name=?,provider_type=?,config_data=?,is_enabled=?,sort_order=?,updated_at=? WHERE id=?").bind(d.channel_name??r.channel_name,d.provider_type??r.provider_type,JSON.stringify(merged),d.is_enabled===undefined?r.is_enabled:(d.is_enabled?1:0),Number(d.sort_order??r.sort_order),now(),r.id).run();await audit(c,"UPDATE","PAYMENT",r.id,safeDetail({...d,config_data:incoming}));return json(null);}
export async function deletePayment(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);await c.env.DB.prepare("UPDATE payment_channels SET is_deleted=1,is_enabled=0,updated_at=? WHERE id=?").bind(now(),c.params.id).run();await audit(c,"DELETE","PAYMENT",c.params.id);return json(null);}

export async function siteConfigs(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const rows=await c.env.DB.prepare("SELECT config_key,config_value,config_group FROM site_configs ORDER BY config_group,config_key").all<Row>();return json(rows.results||[]);}
export async function updateConfigs(c:Context){
  if(!allowed(c))return fail(10003,"无权访问",403);
  const d=await body<Row>(c.request),configs=Array.isArray(d.configs)?d.configs.slice(0,100):[];
  const color=configs.find((x:Row)=>String(x.config_key)==="default_color_scheme");
  if(color&&!new Set(["orange","coral","emerald","blue","pink","purple"]).has(String(color.config_value)))return fail(10001,"默认主题色无效",400);
  const afterSales=configs.find((x:Row)=>String(x.config_key)==="after_sales_hours"),afterSalesHours=Number(afterSales?.config_value);
  if(afterSales&&(!Number.isInteger(afterSalesHours)||afterSalesHours<1||afterSalesHours>168))return fail(10001,"售后时间必须是 1–168 小时的整数",400);
  const stmts=configs.map((x:Row)=>c.env.DB.prepare("INSERT INTO site_configs(config_key,config_value,config_group,updated_at) VALUES(?,?,COALESCE(?,'site'),?) ON CONFLICT(config_key) DO UPDATE SET config_value=excluded.config_value,updated_at=excluded.updated_at").bind(String(x.config_key),String(x.config_value),x.config_group||null,now()));
  if(stmts.length)await c.env.DB.batch(stmts);await audit(c,"UPDATE","SITE_CONFIG",undefined,{keys:configs.map((item:Row)=>item.config_key)});return json(null);
}
export async function maintenance(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const d=await body<Row>(c.request);await c.env.DB.prepare("INSERT INTO site_configs(config_key,config_value,config_group,updated_at) VALUES('maintenance_enabled',?,'site',?) ON CONFLICT(config_key) DO UPDATE SET config_value=excluded.config_value,updated_at=excluded.updated_at").bind(d.enabled?"true":"false",now()).run();await audit(c,"UPDATE","MAINTENANCE",undefined,{enabled:Boolean(d.enabled)});return json(null);}

export async function logs(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const p=page(c.url),action=c.url.searchParams.get("action"),target=c.url.searchParams.get("target_type"),params:unknown[]=[];let where="1=1";if(action){where+=" AND (lower(action)=lower(?) OR lower(target_type)=lower(?))";params.push(action,action)}if(target){where+=" AND lower(target_type)=lower(?)";params.push(target)}const rows=await c.env.DB.prepare(`SELECT * FROM operation_logs WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...params,p.pageSize,p.offset).all<Row>(),count=await c.env.DB.prepare(`SELECT COUNT(*) n FROM operation_logs WHERE ${where}`).bind(...params).first<Row>();return json(paginated((rows.results||[]).map(r=>({...r,created_at:iso(r.created_at)})),Number(count?.n||0),p.page,p.pageSize));}
const riskDefaults:Row={...turnstileSceneDefaults,turnstile_enabled:false,device_rate_limit_enabled:true,device_order_limit_per_hour:20,device_txid_limit_per_hour:10,txid_submit_limit_per_order:5,device_query_limit_per_hour:60,device_login_limit_per_hour:20,device_register_limit_per_hour:10,rate_limit_per_second:10,login_attempt_limit:10,max_purchase_per_user:100,max_pending_orders_per_ip:10,max_pending_orders_per_user:10,order_expire_minutes:30};
function turnstileReadiness(c:Context) {
  const missing=[];
  if(!c.env.TURNSTILE_SITE_KEY?.trim())missing.push("TURNSTILE_SITE_KEY");
  if(!c.env.TURNSTILE_SECRET?.trim())missing.push("TURNSTILE_SECRET");
  return {turnstile_configured:missing.length===0,turnstile_missing:missing};
}
export async function riskConfig(c:Context){
  if(!allowed(c))return fail(10003,"无权访问",403);
  const rows=await c.env.DB.prepare("SELECT config_key,config_value FROM site_configs WHERE config_group='risk' OR config_key='order_expire_minutes'").all<Row>(),out={...riskDefaults};
  for(const r of rows.results||[])if(r.config_key in riskDefaults)out[r.config_key]=r.config_value==="true"?true:r.config_value==="false"?false:Number(r.config_value);
  return json({...out,...turnstileReadiness(c)});
}
export async function updateRisk(c:Context){
  if(!allowed(c))return fail(10003,"无权访问",403);
  const d=await body<Row>(c.request),readiness=turnstileReadiness(c);
  for(const key of ["turnstile_enabled",...Object.values(turnstileScenes)])if(d[key]!==undefined&&typeof d[key]!=="boolean")return fail(10001,"人机验证开关必须为开启或关闭");
  if(d.turnstile_enabled===true&&!readiness.turnstile_configured)return fail(10001,`人机验证尚未配置完整，缺少 ${readiness.turnstile_missing.join("、")}。请完成 Cloudflare Turnstile 配置后再开启。`,400);
  const stmts=[];for(const[k,v]of Object.entries(d))if(k in riskDefaults)stmts.push(c.env.DB.prepare("INSERT INTO site_configs(config_key,config_value,config_group,updated_at) VALUES(?,?,'risk',?) ON CONFLICT(config_key) DO UPDATE SET config_value=excluded.config_value,updated_at=excluded.updated_at").bind(k,String(v),now()));
  if(stmts.length)await c.env.DB.batch(stmts);await audit(c,"UPDATE","RISK_CONFIG",undefined,d);return json(null);
}
export async function flagged(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const p=page(c.url),rows=await c.env.DB.prepare("SELECT o.*,u.username FROM orders o LEFT JOIN users u ON u.id=o.owner_id WHERE o.is_risk_flagged=1 ORDER BY o.created_at DESC LIMIT ? OFFSET ?").bind(p.pageSize,p.offset).all<Row>(),count=await c.env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE is_risk_flagged=1").first<Row>(),items=[];for(const o of rows.results||[])items.push(await orderFull(c,o));return json(paginated(items,Number(count?.n||0),p.page,p.pageSize));}

export async function txReviews(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const p=page(c.url),status=c.url.searchParams.get("status"),where=status?"WHERE u.status=?":"",params=status?[status]:[],rows=await c.env.DB.prepare(`SELECT u.*,o.crypto_amount FROM unmatched_transactions u LEFT JOIN orders o ON o.id=u.order_id ${where} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`).bind(...params,p.pageSize,p.offset).all<Row>(),count=await c.env.DB.prepare(`SELECT COUNT(*) n FROM unmatched_transactions u ${where}`).bind(...params).first<Row>();return json(paginated((rows.results||[]).map(r=>({id:r.id,order_id:r.order_id,txid:r.txid,chain:r.chain,on_chain_from:null,on_chain_to:null,on_chain_amount:null,expected_amount:Number(r.crypto_amount||0),amount_diff:null,source:"USER_SUBMIT",status:r.status==="PENDING"?"AUTO_REJECTED":r.status,verify_reason:r.reason,reviewer_id:null,reviewed_at:iso(r.reviewed_at),submitted_at:iso(r.created_at),created_at:iso(r.created_at)})),Number(count?.n||0),p.page,p.pageSize));}
export async function approveTx(c:Context){
 if(!allowed(c))return fail(10003,"Forbidden",403);
 const r=await c.env.DB.prepare("SELECT * FROM unmatched_transactions WHERE id=?").bind(c.params.id).first<Row>();
 if(!r || r.status!=="PENDING")return fail(40005,"Review is not pending",409);
 const order=await c.env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(r.order_id).first<Row>();
 if(!order || !["PENDING","EXPIRED"].includes(order.status))return fail(40005,"Order status changed",409);
 try{await settlePayment(c,order,r.txid,null,r.id);}catch(error){const reason=await recordPaymentFailure(c,order,r.txid,error);return fail(50004,reason,409);}
 await audit(c,"APPROVE_TXID","ORDER",r.order_id);return json(null);
}
export async function rejectTx(c:Context){if(!allowed(c))return fail(10003,"无权访问",403);const d=await body<Row>(c.request),reason=String(d.reason||"管理员拒绝");await c.env.DB.prepare("UPDATE unmatched_transactions SET status='REJECTED',review_reason=?,reviewed_at=? WHERE id=? AND status='PENDING'").bind(reason,now(),c.params.id).run();await audit(c,"REJECT_TXID","TXID",c.params.id,{reason});return json(null);}

export async function createAdministrator(c:Context) {
  if(c.user?.role!=="ADMIN" || !c.user.is_super_admin)return fail(10003,"仅超级管理员可创建管理员",403);
  const data=await body<Row>(c.request);
  const username=String(data.username||"").trim(),email=String(data.email||"").trim().toLowerCase(),password=String(data.password||"");
  if(!/^[A-Za-z0-9_]{3,32}$/.test(username))return fail(10001,"用户名需为 3–32 位英文字母、数字或下划线");
  if(email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return fail(10001,"请输入有效邮箱");
  if(password.length<8 || password.length>128)return fail(10001,"密码长度需为 8–128 位");
  const exists=await c.env.DB.prepare("SELECT id FROM users WHERE username=? OR email=?").bind(username,email).first();
  if(exists)return fail(10001,"用户名或邮箱已存在");
  const uid=id(),ts=now(),hashed=await hashPassword(password,c.env.JWT_SECRET);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO users(id,username,email,password_hash,password_salt,password_iterations,role,is_super_admin,created_at,updated_at) VALUES(?,?,?,?,?,?,'ADMIN',0,?,?)").bind(uid,username,email,hashed.hash,hashed.salt,PASSWORD_STORAGE_ITERATIONS,ts,ts),
      c.env.DB.prepare("INSERT INTO operation_logs(id,user_id,username,action,target_type,target_id,detail,created_at) VALUES(?,?,?,'CREATE','ADMIN',?,?,?)").bind(id(),c.user.id,c.user.username,uid,JSON.stringify({username,email}),ts)
    ]);
  } catch(error) {
    if(await c.env.DB.prepare("SELECT id FROM users WHERE username=? OR email=?").bind(username,email).first())return fail(10001,"用户名或邮箱已存在");
    throw error;
  }
  return json({id:uid},201);
}
