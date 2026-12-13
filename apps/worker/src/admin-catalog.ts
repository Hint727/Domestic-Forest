import { validateEllaixSetup } from "./ellaix";
import type { Context } from "./types";
import { syncProductSources } from "./supplier-inventory";
import { body, clientIp, decrypt, encrypt, fail, id, iso, json, now, page, paginated, sha256 } from "./utils";
type Row = Record<string, any>;
const admin = (ctx: Context) => ctx.user?.role === "ADMIN";
function deliveryType(value: unknown): "LOCAL" | "API" | null {
  const normalized = String(value || "LOCAL").toUpperCase();
  if (normalized === "AUTO" || normalized === "LOCAL") return "LOCAL";
  if (normalized === "API") return "API";
  return null;
}
function currencyType(value: unknown): "CNY" | "USDT" | null {
  const normalized = String(value || "CNY").toUpperCase();
  return normalized === "CNY" || normalized === "USDT" ? normalized : null;
}
const productPrice = (value: unknown) => Number(value).toFixed(6);
async function log(ctx: Context, action: string, type: string, target?: string, detail?: unknown) { await ctx.env.DB.prepare("INSERT INTO operation_logs(id,user_id,username,action,target_type,target_id,detail,ip_address,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id(), ctx.user?.id || null, ctx.user?.username || null, action, type, target || null, detail ? JSON.stringify(detail) : null, clientIp(ctx.request), now()).run(); }

const attributeKeys = new Set(["region","account_age","followers","email_type","email_access","phone_verified","two_factor","login_format","protocol","proxy_type","dedicated","traffic","duration","subscription_plan"]);
async function syncAttributes(ctx: Context, productId: string, input: unknown) {
  const values = Array.isArray(input) ? input.slice(0, 20).map((item: Row, index) => ({ key: String(item.key || "").trim().toLowerCase(), value: String(item.value || "").trim(), sort: index })).filter(item => attributeKeys.has(item.key) && item.value && item.value.length <= 100) : [];
  const unique = [...new Map(values.map(item => [item.key, item])).values()];
  const statements = [ctx.env.DB.prepare("DELETE FROM product_attributes WHERE product_id=?").bind(productId)];
  for (const item of unique) statements.push(ctx.env.DB.prepare("INSERT INTO product_attributes(id,product_id,attribute_key,attribute_value,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(id(),productId,item.key,item.value,item.sort,now(),now()));
  await ctx.env.DB.batch(statements);
}
async function parentDepth(ctx: Context, parentId: string | null, currentId?: string) {
  let depth=1,cursor=parentId;const seen=new Set<string>();
  while(cursor){if(cursor===currentId||seen.has(cursor))return 99;seen.add(cursor);const row=await ctx.env.DB.prepare("SELECT parent_id FROM categories WHERE id=? AND is_deleted=0").bind(cursor).first<Row>();if(!row)return 99;depth++;cursor=row.parent_id?String(row.parent_id):null;if(depth>3)return depth;}
  return depth;
}

function categoryIcon(value:unknown) {
  const icon=String(value||"").trim();
  if(!icon)return "";
  try { const url=new URL(icon); if(url.protocol==="https:" && icon.length<=2048)return icon; } catch {}
  return null;
}
export async function createCategory(ctx: Context) { if (!admin(ctx)) return fail(10003,"无权访问",403); const d=await body<Row>(ctx.request), cid=id(), ts=now(),label=String(d.name||"").trim(),parent=d.parent_id?String(d.parent_id):null; if(!label||label.length>40)return fail(10001,"分类名称为 1–40 个字符"); if(categoryIcon(d.icon_url)===null)return fail(10001,"图标必须为 HTTPS 图片链接"); if(await parentDepth(ctx,parent)>3)return fail(10001,"分类最多支持三级或上级分类不存在"); await ctx.env.DB.prepare("INSERT INTO categories(id,name,display_name,slug,parent_id,sort_order,created_at,updated_at,icon_url) VALUES(?,?,?,?,?,?,?,?,?)").bind(cid,cid,label,String(d.slug||label).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||cid,parent,Number(d.sort_order||0),ts,ts,categoryIcon(d.icon_url)).run(); await log(ctx,"CREATE","CATEGORY",cid,d); return json({id:cid},201); }
export async function updateCategory(ctx: Context) { if (!admin(ctx)) return fail(10003,"无权访问",403); const d=await body<Row>(ctx.request),current=await ctx.env.DB.prepare("SELECT * FROM categories WHERE id=? AND is_deleted=0").bind(ctx.params.id).first<Row>();if(!current)return fail(10001,"分类不存在",404);const label=String(d.name??current.display_name??current.name).trim(),parent=d.parent_id===undefined?current.parent_id:(d.parent_id||null);if(!label||label.length>40)return fail(10001,"分类名称无效");const level=await parentDepth(ctx,parent,ctx.params.id),descendants=await ctx.env.DB.prepare("WITH RECURSIVE tree(id,depth) AS (SELECT id,1 FROM categories WHERE parent_id=? AND is_deleted=0 UNION ALL SELECT c.id,t.depth+1 FROM categories c JOIN tree t ON c.parent_id=t.id WHERE c.is_deleted=0) SELECT COALESCE(MAX(depth),0) depth FROM tree").bind(ctx.params.id).first<Row>();if(level>3||level+Number(descendants?.depth||0)>3)return fail(10001,"调整后将超过三级分类或形成循环");if(categoryIcon(d.icon_url)===null)return fail(10001,"图标必须为 HTTPS 图片链接");await ctx.env.DB.prepare("UPDATE categories SET icon_url=COALESCE(?,icon_url),display_name=?,parent_id=?,sort_order=COALESCE(?,sort_order),updated_at=? WHERE id=?").bind(d.icon_url===undefined?null:categoryIcon(d.icon_url),label,parent,d.sort_order??null,now(),ctx.params.id).run(); await log(ctx,"UPDATE","CATEGORY",ctx.params.id,d); return json(null); }
export async function deleteCategory(ctx: Context) { if (!admin(ctx)) return fail(10003,"无权访问",403); const used=await ctx.env.DB.prepare("SELECT id FROM products WHERE category_id=? AND is_deleted=0 UNION SELECT id FROM categories WHERE parent_id=? AND is_deleted=0 LIMIT 1").bind(ctx.params.id,ctx.params.id).first(); if(used)return fail(10001,"分类下仍有商品或子分类"); await ctx.env.DB.prepare("UPDATE categories SET is_deleted=1,updated_at=? WHERE id=?").bind(now(),ctx.params.id).run(); await log(ctx,"DELETE","CATEGORY",ctx.params.id); return json(null); }

export async function createProduct(ctx: Context) { if (!admin(ctx)) return fail(10003,"无权访问",403); const d=await body<Row>(ctx.request), pid=id(),ts=now(),delivery=deliveryType(d.delivery_type),currency=currencyType(d.currency),supplier=String(d.supplier_code||"").toLowerCase(),external=String(d.external_product_id||"").trim(); if(!delivery)return fail(10001,"发货方式仅支持自动发货或 API 自动采购"); if(!currency)return fail(10001,"商品币种仅支持 CNY 或 USDT"); if(!(Number(d.base_price)>0))return fail(10001,"商品价格必须大于 0"); if(delivery==="API"&&(!supplier||!external))return fail(10001,"API 商品必须配置供应商和外部商品 ID"); if(delivery==="API"&&!["hstora","ellaix"].includes(supplier))return fail(10001,"请选择 HStora 或 ELLAIXSHOP 货源"); if(supplier==="hstora"&&!/^\d+$/.test(external))return fail(10001,"HStora 商品 ID 必须为数字"); if(delivery==="API"&&supplier==="ellaix"){try{await validateEllaixSetup(ctx.env,d,external)}catch(e){return fail(10001,e instanceof Error?e.message:"货源配置无效")}} await ctx.env.DB.prepare("INSERT INTO products(id,title,description,detail_md,cover_url,base_price,currency,category_id,delivery_type,supplier_code,external_product_id,low_stock_threshold,wholesale_enabled,is_enabled,initial_sales,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(pid,d.title,d.description||null,d.detail_md||null,d.cover_url||null,productPrice(d.base_price),currency,d.category_id,delivery,supplier||null,external||null,Number(d.low_stock_threshold||5),d.wholesale_enabled?1:0,d.is_enabled===false?0:1,Math.max(0,Number(d.initial_sales||0)),Number(d.sort_order||0),ts,ts).run(); await ctx.env.DB.prepare("UPDATE products SET manual_delivery_confirmed=? WHERE id=?").bind(d.manual_delivery_confirmed===true?1:0,pid).run(); await syncAttributes(ctx,pid,d.attributes); if(delivery==="API")await syncProductSources(ctx.env,pid,d.supplier_sources,supplier,external); await log(ctx,"CREATE","PRODUCT",pid,{...d,supplier_code:supplier,external_product_id:external}); return json({id:pid,...d,supplier_code:supplier,external_product_id:external,currency,delivery_type:delivery},201); }
export async function updateProduct(ctx: Context) { if (!admin(ctx)) return fail(10003,"无权访问",403); const d=await body<Row>(ctx.request),current=await ctx.env.DB.prepare("SELECT * FROM products WHERE id=? AND is_deleted=0").bind(ctx.params.id).first<Row>(); if(!current)return fail(30001,"商品不存在",404); const delivery=deliveryType(d.delivery_type??current.delivery_type),currency=currencyType(d.currency??current.currency),supplier=String(d.supplier_code??current.supplier_code??"").toLowerCase(),external=String(d.external_product_id??current.external_product_id??"").trim(); if(!delivery)return fail(10001,"发货方式仅支持自动发货或 API 自动采购"); if(!currency)return fail(10001,"商品币种仅支持 CNY 或 USDT"); if(!(Number(d.base_price??current.base_price)>0))return fail(10001,"商品价格必须大于 0"); if(delivery==="API"&&(!supplier||!external))return fail(10001,"API 商品必须配置供应商和外部商品 ID"); if(delivery==="API"&&!["hstora","ellaix"].includes(supplier))return fail(10001,"请选择 HStora 或 ELLAIXSHOP 货源"); if(supplier==="hstora"&&!/^\d+$/.test(external))return fail(10001,"HStora 商品 ID 必须为数字"); if(delivery==="API"&&supplier==="ellaix"){try{await validateEllaixSetup(ctx.env,d,external)}catch(e){return fail(10001,e instanceof Error?e.message:"货源配置无效")}} await ctx.env.DB.prepare("UPDATE products SET title=?,description=?,detail_md=?,cover_url=?,base_price=?,currency=?,category_id=?,delivery_type=?,supplier_code=?,external_product_id=?,low_stock_threshold=?,wholesale_enabled=?,is_enabled=?,initial_sales=?,sort_order=?,updated_at=? WHERE id=?").bind(d.title??current.title,d.description??current.description,d.detail_md??current.detail_md,d.cover_url??current.cover_url,productPrice(d.base_price??current.base_price),currency,d.category_id??current.category_id,delivery,supplier||null,external||null,Number(d.low_stock_threshold??current.low_stock_threshold),d.wholesale_enabled===undefined?current.wholesale_enabled:(d.wholesale_enabled?1:0),d.is_enabled===undefined?current.is_enabled:(d.is_enabled?1:0),Math.max(0,Number(d.initial_sales??current.initial_sales??0)),Number(d.sort_order??current.sort_order),now(),ctx.params.id).run(); if(d.manual_delivery_confirmed!==undefined)await ctx.env.DB.prepare("UPDATE products SET manual_delivery_confirmed=? WHERE id=?").bind(d.manual_delivery_confirmed===true?1:0,ctx.params.id).run(); if(d.attributes!==undefined)await syncAttributes(ctx,ctx.params.id,d.attributes); if(delivery==="API")await syncProductSources(ctx.env,ctx.params.id,d.supplier_sources,supplier,external); await log(ctx,"UPDATE","PRODUCT",ctx.params.id,{...d,supplier_code:supplier,external_product_id:external}); return json(null); }
export async function deleteProduct(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); await ctx.env.DB.prepare("UPDATE products SET is_deleted=1,is_enabled=0,updated_at=? WHERE id=?").bind(now(),ctx.params.id).run(); await log(ctx,"DELETE","PRODUCT",ctx.params.id); return json(null); }

export async function listSpecs(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const rows=await ctx.env.DB.prepare("SELECT s.*,(SELECT COUNT(*) FROM inventory i WHERE i.spec_id=s.id AND i.status='AVAILABLE') stock FROM product_specs s WHERE product_id=? AND is_deleted=0 ORDER BY sort_order").bind(ctx.params.id).all<Row>(); return json((rows.results||[]).map(s=>({id:s.id,name:s.name,price:Number(s.price),stock_available:Number(s.stock),card_key_count:Number(s.stock),is_visible:Boolean(s.is_visible),sort_order:s.sort_order}))); }
export async function createSpec(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const d=await body<Row>(ctx.request),name=String(d.name||"").trim(); if(!name||!(Number(d.price)>0))return fail(10001,"规格名称不能为空且价格必须大于 0"); const sid=id(),ts=now(); await ctx.env.DB.prepare("INSERT INTO product_specs(id,product_id,name,price,is_visible,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").bind(sid,ctx.params.id,name,productPrice(d.price),d.is_visible===false?0:1,Number(d.sort_order||0),ts,ts).run(); return json({id:sid,name,price:Number(d.price),stock_available:0,is_visible:d.is_visible!==false,sort_order:Number(d.sort_order||0)},201); }
export async function updateSpec(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const d=await body<Row>(ctx.request),s=await ctx.env.DB.prepare("SELECT * FROM product_specs WHERE id=? AND product_id=?").bind(ctx.params.specId,ctx.params.id).first<Row>(); if(!s)return fail(30003,"规格不存在",404); const name=String(d.name??s.name).trim(),price=Number(d.price??s.price); if(!name||!(price>0))return fail(10001,"规格名称不能为空且价格必须大于 0"); await ctx.env.DB.prepare("UPDATE product_specs SET name=?,price=?,is_visible=?,sort_order=?,updated_at=? WHERE id=?").bind(name,productPrice(price),d.is_visible===undefined?s.is_visible:(d.is_visible?1:0),Number(d.sort_order??s.sort_order),now(),s.id).run(); return json(null); }
export async function deleteSpec(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const used=await ctx.env.DB.prepare("SELECT id FROM inventory WHERE spec_id=? AND status IN('AVAILABLE','RESERVED') LIMIT 1").bind(ctx.params.specId).first(); if(used)return fail(30005,"规格仍有关联卡密"); await ctx.env.DB.prepare("UPDATE product_specs SET is_deleted=1,is_visible=0,updated_at=? WHERE id=? AND product_id=?").bind(now(),ctx.params.specId,ctx.params.id).run(); return json(null); }
export async function getRules(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const rows=await ctx.env.DB.prepare("SELECT min_quantity,unit_price FROM wholesale_rules WHERE product_id=? AND spec_id IS NULL ORDER BY min_quantity").bind(ctx.params.id).all<Row>(); return json((rows.results||[]).map(r=>({min_quantity:r.min_quantity,unit_price:Number(r.unit_price)}))); }
export async function setRules(ctx: Context) {
  if(!admin(ctx))return fail(10003,"无权访问",403);
  const d=await body<Row>(ctx.request),specId=d.spec_id||null,rules=(Array.isArray(d.rules)?d.rules:[]).map((r:Row)=>({min_quantity:Number(r.min_quantity),unit_price:Number(r.unit_price)})).sort((a:Row,b:Row)=>a.min_quantity-b.min_quantity);
  if(rules.length>10)return fail(10001,"每个商品最多设置 10 个价格阶梯");
  if(rules.some((r:Row)=>!Number.isInteger(r.min_quantity)||r.min_quantity<2||!(r.unit_price>0)))return fail(10001,"优惠数量必须是不小于 2 的整数，单价必须大于 0");
  if(new Set(rules.map((r:Row)=>r.min_quantity)).size!==rules.length)return fail(10001,"优惠数量不能重复");
  const baseline=specId
    ? await ctx.env.DB.prepare("SELECT price FROM product_specs WHERE id=? AND product_id=? AND is_deleted=0").bind(specId,ctx.params.id).first<Row>()
    : await ctx.env.DB.prepare("SELECT base_price price FROM products WHERE id=? AND is_deleted=0").bind(ctx.params.id).first<Row>();
  if(!baseline)return fail(30001,"商品或规格不存在",404);
  let previousPrice=Number(baseline.price);
  for(const rule of rules){if(rule.unit_price>=previousPrice)return fail(10001,"阶梯单价必须逐级降低，并低于商品原价");previousPrice=rule.unit_price;}
  const stmts=[ctx.env.DB.prepare("DELETE FROM wholesale_rules WHERE product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?)").bind(ctx.params.id,specId,specId)];
  for(const rule of rules)stmts.push(ctx.env.DB.prepare("INSERT INTO wholesale_rules(id,product_id,spec_id,min_quantity,unit_price,created_at) VALUES(?,?,?,?,?,?)").bind(id(),ctx.params.id,specId,rule.min_quantity,productPrice(rule.unit_price),now()));
  await ctx.env.DB.batch(stmts); return json(null);
}

export async function importCards(ctx: Context) {
  if (!admin(ctx)) return fail(10003, "无权访问", 403);
  const data = await body<Row>(ctx.request), lines = String(data.content || "").split(/\r?\n/).map(value => value.trim()).filter(Boolean).slice(0, 1000), unique = [...new Set(lines)], batchId = id(), ts = now(), specId = data.spec_id || null;
  const entries = await Promise.all(unique.map(async content => ({ content, hash: await sha256(content) })));
  const existing = new Set<string>();
  for (let offset = 0; offset < entries.length; offset += 90) {
    const hashes = entries.slice(offset, offset + 90).map(entry => entry.hash), placeholders = hashes.map(() => "?").join(",");
    if (!hashes.length) continue;
    const rows = await ctx.env.DB.prepare(`SELECT content_hash FROM inventory WHERE product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?) AND content_hash IN (${placeholders})`).bind(data.product_id, specId, specId, ...hashes).all<Row>();
    for (const row of rows.results || []) existing.add(String(row.content_hash));
  }
  const fresh = entries.filter(entry => !existing.has(entry.hash)), statements = [];
  for (const entry of fresh) {
    const encrypted = await encrypt(ctx.env.INVENTORY_SECRET, entry.content);
    statements.push(ctx.env.DB.prepare("INSERT OR IGNORE INTO inventory(id,product_id,spec_id,encrypted_content,content_iv,content_hash,status,import_batch_id,created_at) VALUES(?,?,?,?,?,?,'AVAILABLE',?,?)").bind(id(), data.product_id, specId, encrypted.encrypted, encrypted.iv, entry.hash, batchId, ts));
  }
  const duplicateCount = lines.length - fresh.length;
  statements.push(ctx.env.DB.prepare("INSERT INTO card_import_batches(id,product_id,spec_id,total_count,success_count,duplicate_count,created_at) VALUES(?,?,?,?,?,?,?)").bind(batchId, data.product_id, specId, lines.length, fresh.length, duplicateCount, ts));
  await ctx.env.DB.batch(statements);
  await log(ctx, "IMPORT", "CARD_KEY", batchId, { count: fresh.length, duplicates: duplicateCount });
  return json({ id: batchId, product_id: data.product_id, spec_id: specId, imported_by: ctx.user!.username, total_count: lines.length, success_count: fresh.length, fail_count: duplicateCount, fail_detail: duplicateCount ? "已跳过重复卡密" : null, created_at: iso(ts) }, 201);
}
export async function listCards(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const p=page(ctx.url),product=ctx.url.searchParams.get("product_id"),spec=ctx.url.searchParams.get("spec_id"),params:unknown[]=[product]; let where="product_id=?"; if(spec){where+=" AND spec_id=?";params.push(spec);} const c=await ctx.env.DB.prepare(`SELECT COUNT(*) n FROM inventory WHERE ${where}`).bind(...params).first<Row>(),rows=await ctx.env.DB.prepare(`SELECT * FROM inventory WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...params,p.pageSize,p.offset).all<Row>(),items=[]; for(const r of rows.results||[])items.push({id:r.id,content:await decrypt(ctx.env.INVENTORY_SECRET,r.encrypted_content,r.content_iv),status:r.status==="RESERVED"?"LOCKED":r.status,order_id:r.order_id,created_at:iso(r.created_at),sold_at:iso(r.sold_at)}); await log(ctx,"VIEW","CARD_KEY",product||undefined,{spec_id:spec,page:p.page,count:items.length}); return json(paginated(items,Number(c?.n||0),p.page,p.pageSize)); }
export async function stockSummary(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const rows=await ctx.env.DB.prepare("SELECT p.id product_id,p.title product_title,s.id spec_id,s.name spec_name,COUNT(i.id) total,SUM(CASE WHEN i.status='AVAILABLE' THEN 1 ELSE 0 END) available,SUM(CASE WHEN i.status='SOLD' THEN 1 ELSE 0 END) sold,SUM(CASE WHEN i.status='RESERVED' THEN 1 ELSE 0 END) locked,SUM(CASE WHEN i.status='INVALID' THEN 1 ELSE 0 END) invalid FROM products p LEFT JOIN product_specs s ON s.product_id=p.id AND s.is_deleted=0 LEFT JOIN inventory i ON i.product_id=p.id AND (i.spec_id=s.id OR (s.id IS NULL AND i.spec_id IS NULL)) WHERE p.is_deleted=0 GROUP BY p.id,s.id ORDER BY p.sort_order").all<Row>(); return json((rows.results||[]).map(r=>({...r,spec_enabled:Boolean(r.spec_id),total:Number(r.total),available:Number(r.available||0),sold:Number(r.sold||0),locked:Number(r.locked||0),invalid:Number(r.invalid||0)}))); }
export async function invalidateCard(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); await ctx.env.DB.prepare("UPDATE inventory SET status='INVALID' WHERE id=? AND status='AVAILABLE'").bind(ctx.params.id).run(); await log(ctx,"INVALIDATE","CARD_KEY",ctx.params.id); return json(null); }
export async function batchInvalidate(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const product=ctx.url.searchParams.get("product_id"),spec=ctx.url.searchParams.get("spec_id"); const before=await ctx.env.DB.prepare("SELECT COUNT(*) n FROM inventory WHERE product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?) AND status='AVAILABLE'").bind(product,spec,spec).first<Row>(); await ctx.env.DB.prepare("UPDATE inventory SET status='INVALID' WHERE product_id=? AND ((? IS NULL AND spec_id IS NULL) OR spec_id=?) AND status='AVAILABLE'").bind(product,spec,spec).run(); await log(ctx,"BATCH_INVALIDATE","CARD_KEY",product||undefined,{spec_id:spec,count:Number(before?.n||0)}); return json({invalidated_count:Number(before?.n||0)}); }
export async function importBatches(ctx: Context) { if(!admin(ctx))return fail(10003,"无权访问",403); const p=page(ctx.url),rows=await ctx.env.DB.prepare("SELECT * FROM card_import_batches ORDER BY created_at DESC LIMIT ? OFFSET ?").bind(p.pageSize,p.offset).all<Row>(),c=await ctx.env.DB.prepare("SELECT COUNT(*) n FROM card_import_batches").first<Row>(); return json(paginated((rows.results||[]).map(r=>({...r,imported_by:"admin",fail_count:r.duplicate_count,fail_detail:null,created_at:iso(r.created_at)})),Number(c?.n||0),p.page,p.pageSize)); }

function matchesImageSignature(type: string, bytes: Uint8Array) {
  if(type==="image/jpeg")return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(type==="image/png")return [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((value,index)=>bytes[index]===value);
  if(type==="image/gif")return new TextDecoder().decode(bytes.slice(0,6))==="GIF87a"||new TextDecoder().decode(bytes.slice(0,6))==="GIF89a";
  if(type==="image/webp")return new TextDecoder().decode(bytes.slice(0,4))==="RIFF"&&new TextDecoder().decode(bytes.slice(8,12))==="WEBP";
  return false;
}

export async function uploadImage(ctx: Context) {
  if(!admin(ctx))return fail(10003,"无权访问",403);
  const uid=ctx.env.IMGURL_UID?.trim(),token=ctx.env.IMGURL_TOKEN?.trim();
  if(!token)return fail(10010,"ImgURL 图片存储尚未配置，请先设置 API Token",503);
  const apiVersion=token.startsWith("sk-")?"v3":"v2";
  if(apiVersion==="v2"&&!uid)return fail(10010,"ImgURL v2 图片存储还需要配置 UID",503);
  let apiUrl: URL;
  try { apiUrl=new URL(ctx.env.IMGURL_API_URL||`https://www.imgurl.org/api/${apiVersion}/upload`); } catch { return fail(10010,"ImgURL API 地址配置无效",503); }
  if(apiUrl.protocol!=="https:")return fail(10010,"ImgURL API 必须使用 HTTPS",503);
  let input: FormData;
  try { input=await ctx.request.formData(); } catch { return fail(10001,"上传表单格式错误",400); }
  const file=input.get("file");
  if(!(file instanceof File))return fail(10001,"请选择需要上传的图片",400);
  const contentType=String(file.type||"").toLowerCase(),extension=uploadMimeExtensions[contentType];
  if(!extension)return fail(10001,"仅支持 JPG、PNG、GIF、WebP 图片",400);
  if(file.size<=0||file.size>5*1024*1024)return fail(10001,"图片大小必须在 5MB 以内",400);
  const fileBytes=new Uint8Array(await file.arrayBuffer());
  if(!matchesImageSignature(contentType,fileBytes.subarray(0,16)))return fail(10001,"图片内容与文件格式不匹配",400);
  const filename=`${crypto.randomUUID()}.${extension}`,forward=new FormData();
  // Own the bytes before creating the outbound multipart body. Reusing an
  // inbound request-backed File can fail on some storage/CDN combinations.
  forward.set("file",new Blob([fileBytes],{type:contentType}),filename);
  if(apiVersion==="v3")forward.set("params",JSON.stringify({album_id:0,dedup:false}));
  else { forward.set("uid",uid!);forward.set("token",token); }
  let response: Response;
  const headers: Record<string,string>={Accept:"application/json"};
  if(apiVersion==="v3")headers.Authorization=`Bearer ${token}`;
  try { response=await fetch(apiUrl.toString(),{method:"POST",body:forward,headers,signal:AbortSignal.timeout(30000)}); }
  catch { return fail(10006,"图片存储服务暂时无法连接，请稍后重试",502); }
  const result=await response.json().catch(()=>null) as Row|null,url=String(result?.data?.url||"").trim();
  if(!response.ok||Number(result?.code)!==200||!url){
    const providerMessage=String(result?.msg||result?.message||"").trim();
    console.error("ImgURL upload failed",{status:response.status,code:result?.code??null,message:providerMessage||null,api_version:apiVersion});
    const message=/failed to fetch/i.test(providerMessage)
      ? "ImgURL 存储节点处理失败，请稍后重试；若持续出现，请在 ImgURL 后台检查存储状态"
      : providerMessage||"图片存储服务上传失败";
    return fail(10006,message,502);
  }
  let publicUrl: URL;
  try { publicUrl=new URL(url); } catch { return fail(10006,"图片存储服务返回了无效地址",502); }
  if(publicUrl.protocol!=="https:")return fail(10006,"图片存储服务未返回 HTTPS 地址",502);
  await log(ctx,"CREATE","IMAGE_UPLOAD",publicUrl.toString(),{provider:"imgurl",api_version:apiVersion,content_type:contentType,size:file.size,filename});
  return json({url:publicUrl.toString(),provider:"imgurl"});
}
export async function serveUpload(_ctx: Context) { return new Response("R2 storage is disabled in zero-cost mode",{status:404}); }

const uploadMimeExtensions: Record<string,string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

function base64Url(value: ArrayBuffer | string) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_");
}

async function qiniuUploadToken(accessKey: string, secretKey: string, policy: Record<string,unknown>) {
  const encodedPolicy = base64Url(JSON.stringify(policy));
  const cryptoKey = await crypto.subtle.importKey("raw",new TextEncoder().encode(secretKey),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
  const signature = await crypto.subtle.sign("HMAC",cryptoKey,new TextEncoder().encode(encodedPolicy));
  return `${accessKey}:${base64Url(signature)}:${encodedPolicy}`;
}

export async function createUploadToken(ctx: Context) {
  if(!admin(ctx))return fail(10003,"无权访问",403);
  const { QINIU_ACCESS_KEY: accessKey, QINIU_SECRET_KEY: secretKey, QINIU_BUCKET: bucket, QINIU_PUBLIC_BASE_URL: baseUrl, QINIU_UPLOAD_URL: uploadUrl } = ctx.env;
  if(!accessKey||!secretKey||!bucket||!baseUrl||!uploadUrl)return fail(10010,"图片存储尚未配置，请先设置七牛云环境变量",503);
  let input: Row;
  try { input=await body<Row>(ctx.request); } catch { return fail(10001,"上传参数格式错误",400); }
  const contentType=String(input.content_type||"").toLowerCase(),size=Number(input.size||0),extension=uploadMimeExtensions[contentType];
  if(!extension)return fail(10001,"仅支持 JPG、PNG、GIF、WebP 图片",400);
  if(!Number.isFinite(size)||size<=0||size>10*1024*1024)return fail(10001,"图片大小必须在 10MB 以内",400);
  let publicBaseUrl: URL, directUploadUrl: URL;
  try { publicBaseUrl=new URL(baseUrl); directUploadUrl=new URL(uploadUrl); } catch { return fail(10010,"图片存储域名配置无效",503); }
  if(publicBaseUrl.protocol!=="https:"||directUploadUrl.protocol!=="https:")return fail(10010,"图片存储必须使用 HTTPS",503);
  const date=new Date(),key=`products/${date.getUTCFullYear()}/${String(date.getUTCMonth()+1).padStart(2,"0")}/${crypto.randomUUID()}.${extension}`;
  const deadline=Math.floor(Date.now()/1000)+600;
  const policy={scope:`${bucket}:${key}`,deadline,fsizeLimit:10*1024*1024,mimeLimit:"image/jpeg;image/png;image/gif;image/webp",insertOnly:1,returnBody:'{"key":$(key),"hash":$(etag)}'};
  const token=await qiniuUploadToken(accessKey,secretKey,policy);
  await log(ctx,"CREATE","UPLOAD_TOKEN",key,{content_type:contentType,size,expires_at:deadline});
  return json({token,key,upload_url:directUploadUrl.toString(),public_url:new URL(key,publicBaseUrl.toString().replace(/\/?$/,"/")).toString(),expires_in:600});
}
