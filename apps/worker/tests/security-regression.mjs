// Node >=24: real handler code against SQLite, with D1 batch rollback semantics.
// Run: node --experimental-transform-types apps/worker/tests/security-regression.mjs
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier,context,nextResolve) {
  try { return nextResolve(specifier,context); }
  catch(error) { if(specifier.startsWith('.') && !/\.[a-z]+$/.test(specifier))return nextResolve(`${specifier}.ts`,context); throw error; }
}});
const {settlePayment}=await import('../src/payment.ts');
const {uniqueCryptoAmount}=await import('../src/payment-amount.ts');
const {createOrder,refreshStatus}=await import('../src/orders.ts');
const {strongGuestCredential,expirePendingOrders}=await import('../src/checkout-security.ts');
const {ownerOnly,adminActionGuard}=await import('../src/admin-actions.ts');
const {hashPassword}=await import('../src/auth.ts');
const {requestGuard}=await import('../src/guard.ts');
const {sha256}=await import('../src/utils.ts');
const db=new DatabaseSync(':memory:');
const root=new URL('../../../',import.meta.url);
db.exec(readFileSync(new URL('deploy/cloudflare/schema.sql',root),'utf8'));
for(const migration of ['0001_product_currency.sql','0002_order_item_currency.sql','0003_request_limits.sql','0006_inventory_reservation_time.sql','0008_split_supplier_purchases.sql','0012_order_query_name.sql','0013_secure_order_query.sql','0017_manual_delivery_confirmation.sql','0018_super_admin.sql','0019_checkout_security.sql'])
  db.exec(readFileSync(new URL(`deploy/cloudflare/migrations/${migration}`,root),'utf8'));
const D1={prepare(sql){let args=[];return {bind(...values){args=values;return this},async run(){const result=db.prepare(sql).run(...args);return {meta:{changes:Number(result.changes)}}},async first(){return db.prepare(sql).get(...args)||null},async all(){return {results:db.prepare(sql).all(...args)}}}},async batch(statements){db.exec('BEGIN');try{const values=[];for(const s of statements)values.push(await s.run());db.exec('COMMIT');return values}catch(error){db.exec('ROLLBACK');throw error}}};
const ts=Math.floor(Date.now()/1000);
const env={DB:D1,JWT_SECRET:'s'.repeat(64),INVENTORY_SECRET:'i'.repeat(64),CORS_ALLOWED_ORIGIN:'https://example.test'};
function ctx(path='/api/orders',method='POST',payload={}) {const url=new URL(`https://example.test${path}`);return {env,url,request:new Request(url,{method,headers:{'content-type':'application/json','CF-Connecting-IP':'192.0.2.1'},...(method==='GET'?{}:{body:JSON.stringify(payload)})}),params:{},user:null,sessionToken:'guest-one'};}
function order(id,status='EXPIRED',email=`${id}@example.test`,ip=null){db.prepare("INSERT INTO orders(id,order_no,idempotency_key,email,session_hash,status,payment_method,wallet_address,crypto_amount,fiat_amount,expires_at,created_at,updated_at,checkout_ip_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id,id,id,email,id,status,'usdt_bep20','0xwallet','1.000123','7.20',status==='EXPIRED'?ts-1:ts+1800,ts-100,ts,ip);return db.prepare('SELECT * FROM orders WHERE id=?').get(id);}
db.prepare("INSERT INTO categories(id,name,created_at,updated_at) VALUES('cat','cat',?,?)").run(ts,ts);
db.prepare("INSERT INTO products(id,title,base_price,category_id,delivery_type,created_at,updated_at) VALUES('local','local','1','cat','LOCAL',?,?)").run(ts,ts);
db.prepare("INSERT INTO products(id,title,base_price,category_id,delivery_type,created_at,updated_at) VALUES('api','api','1','cat','API',?,?)").run(ts,ts);
function item(oid,qty=2,product='local'){db.prepare("INSERT INTO order_items(id,order_id,product_id,product_title,quantity,unit_price,created_at) VALUES(?,?,?,?,?,'1',?)").run(`item-${oid}`,oid,product,product,qty,ts);}
function stock(id){db.prepare("INSERT INTO inventory(id,product_id,encrypted_content,content_iv,status,created_at) VALUES(?,'local','x','y','AVAILABLE',?)").run(id,ts);}
let count=0;function pass(name){count++;console.log(`PASS ${name}`);}

const late=order('late');item(late.id);stock('card1');stock('card2');
await settlePayment(ctx(),late,'0x'+'a'.repeat(64),10);
assert.equal(db.prepare("SELECT count(*) n FROM inventory WHERE order_id='late' AND status='RESERVED'").get().n,2);
assert.equal(db.prepare("SELECT status FROM orders WHERE id='late'").get().status,'PAID');pass('expired payment atomically reacquires stock');
const shortage=order('shortage');item(shortage.id);stock('card3');
await assert.rejects(()=>settlePayment(ctx(),shortage,'b'.repeat(64),11),/PAYMENT_STOCK_UNAVAILABLE/);
assert.equal(db.prepare("SELECT status FROM orders WHERE id='shortage'").get().status,'EXPIRED');
assert.equal(db.prepare("SELECT status FROM inventory WHERE id='card3'").get().status,'AVAILABLE');
assert.equal(db.prepare("SELECT count(*) n FROM payment_events WHERE order_id='shortage'").get().n,0);pass('stock shortage rolls back payment claim and partial reservations');
const stolen=order('stolen');item(stolen.id,1,'api');
await assert.rejects(()=>settlePayment(ctx(),stolen,'A'.repeat(64),10));
assert.equal(db.prepare("SELECT status FROM orders WHERE id='stolen'").get().status,'EXPIRED');pass('same TXID cannot be claimed with different casing or prefix');
await assert.rejects(()=>settlePayment(ctx(),late,'a'.repeat(64),10));pass('repeated settlement cannot change delivered/paid order or purchase again');
const expire=order('expire','PENDING');item(expire.id,1);db.prepare("UPDATE inventory SET status='RESERVED',order_id='expire' WHERE id='card3'").run();db.prepare("UPDATE orders SET expires_at=? WHERE id='expire'").run(ts-10);
await expirePendingOrders(ctx());assert.equal(db.prepare("SELECT status FROM inventory WHERE id='card3'").get().status,'AVAILABLE');
assert.equal(db.prepare("SELECT count(*) n FROM inventory WHERE order_id='late'").get().n,2);pass('expiry releases unpaid stock and preserves paid reservations');
for(let i=0;i<3;i++)order(`limit-${i}`,'PENDING','same@example.test');
assert.throws(()=>order('limit-4','PENDING','SAME@example.test'),/PENDING_ORDER_LIMIT/);pass('database caps pending orders across case variants and concurrent sessions');
for(let i=0;i<10;i++)order(`ip-${i}`,'PENDING',`ip-${i}@example.test`,'one-ip');
assert.throws(()=>order('ip-11','PENDING','other@example.test','one-ip'),/PENDING_ORDER_LIMIT/);pass('rotating emails and sessions cannot bypass pending IP cap');
const amounts=await Promise.all(['11111111-0000-0000-0000-123456780001','22222222-0000-0000-0000-123456780001'].map(id=>uniqueCryptoAmount(ctx(),2,'same-wallet',id,ts,ts+1800)));
assert.notEqual(amounts[0],amounts[1]);pass('parallel checkouts reserve distinct amounts even with identical suffix seeds');
assert(!strongGuestCredential('Twitter123'));assert(!strongGuestCredential('abcdefghijklmnop'));assert(strongGuestCredential('PrivateOrder987654'));pass('new guest credentials enforce length and character diversity');
const userPassword=await hashPassword('test-secret-password',env.JWT_SECRET);
db.prepare("INSERT INTO users(id,username,email,password_hash,password_salt,is_super_admin,role,created_at,updated_at) VALUES('owner','owner','owner@example.test',?,?,1,'ADMIN',?,?)").run(userPassword.hash,userPassword.salt,ts,ts);
const admin=ctx('/api/admin/site-config','POST');admin.user={id:'owner',username:'owner',role:'ADMIN',is_super_admin:1,session_id:'session'};
assert.equal(await adminActionGuard(admin),null);
assert.equal((await adminActionGuard({...admin,user:null})).status,403);pass('admin operations require login without a second password prompt');
const ownerActions=[['POST','payment-channels'],['PUT','site-config'],['PUT','risk-config'],['POST','administrators'],['DELETE','users/user1'],['POST','txid-reviews/review1/approve'],['PUT','security/purchase'],['POST','security/purchase/reset'],['POST','orders/order1/mark-paid'],['GET','card-keys/list'],['GET','card-keys/by-order/order1'],['DELETE','products/local'],['DELETE','products/local/specs/spec1'],['DELETE','categories/category1']];
for(const [method,path] of ownerActions){const action=ctx(`/api/admin/${path}`,method);action.user=admin.user;assert.equal(await adminActionGuard(action),null);assert.equal((await adminActionGuard({...action,user:{...admin.user,is_super_admin:0}})).status,403);}
pass('all formerly protected owner operations work without password tokens and still reject ordinary administrators');
const mfaSetup=ctx('/api/admin/security/mfa/setup','POST');mfaSetup.user=admin.user;assert.equal(await adminActionGuard(mfaSetup),null);pass('two-step verification setup no longer requires an extra password confirmation');
assert(ownerOnly('/api/admin/orders/order1/mark-paid','POST'));assert(ownerOnly('/api/admin/site-config','GET'));
const ordinary={...admin,user:{...admin.user,is_super_admin:0}};assert.equal((await adminActionGuard(ordinary)).status,403);pass('ordinary administrators cannot override finance permissions');
for(let i=0;i<10;i++){const c=ctx('/api/orders/deliver','POST',{email:'victim@example.test',query_name:`guess-${i}`});c.request.headers.set('CF-Connecting-IP',`192.0.2.${i+2}`);await requestGuard(c);}
db.prepare('UPDATE request_limits SET request_count=30 WHERE rate_key=?').run(await sha256('guest-query-email:victim@example.test'));
assert.equal((await requestGuard(ctx('/api/orders/deliver','POST',{email:'victim@example.test',query_name:'new-guess'}))).status,429);pass('delivery guessing shares email budget across guessed credentials and IPs');
const invalid=await createOrder(ctx('/api/orders','POST',{email:'a@example.test',query_name:'PrivateOrder987654',quantity:-1}));assert.equal(invalid.status,400);pass('negative quantity is rejected before inventory work');
const checkout=await createOrder(ctx('/api/orders','POST',{product_id:'local',payment_method:'usdt_bep20',email:'checkout@example.test',query_name:'PrivateOrder987654',quantity:1}));
assert.equal(checkout.status,201,await checkout.clone().text());const purchased=(await checkout.json()).data.order;
assert.equal(db.prepare('SELECT count(*) n FROM inventory WHERE order_id=?').get(purchased.id).n,1);pass('real direct checkout writes order, IP identity, amount and inventory together');
const {createCartOrder}=await import('../src/cart.ts');
stock('card4');
db.prepare("INSERT INTO carts(id,owner_key,product_id,quantity,created_at,updated_at) VALUES('cart-test','s:guest-cart','local',1,?,?)").run(ts,ts);
const cc=ctx('/api/orders/from-cart','POST',{payment_method:'usdt_bep20',email:'cart@example.test',query_name:'PrivateOrder987654'});cc.sessionToken='guest-cart';
const cartOrder=await createCartOrder(cc);assert.equal(cartOrder.status,201,await cartOrder.clone().text());
assert.equal(db.prepare("SELECT count(*) n FROM carts WHERE id='cart-test'").get().n,0);pass('real cart checkout preserves transactional limits and selective cart cleanup');
const rejected=order('rejected');item(rejected.id,1,'api');
db.prepare("INSERT INTO unmatched_transactions(id,txid,order_id,chain,reason,status,created_at) VALUES('review-rejected',?,'rejected','usdt_bep20','test','REJECTED',?)").run('c'.repeat(64),ts);
await assert.rejects(()=>settlePayment(ctx(),rejected,'c'.repeat(64),null,'review-rejected'));
assert.equal(db.prepare("SELECT count(*) n FROM payment_events WHERE order_id='rejected'").get().n,0);pass('rejected review cannot race into payment approval');
const {deliver}=await import('../src/orders.ts');
const foreign=ctx('/api/orders/deliver','POST',{order_ids:[late.id]});foreign.user={id:'owner',username:'owner',role:'ADMIN',is_super_admin:0};
assert.deepEqual((await (await deliver(foreign)).json()).data,[]);pass('customer delivery route cannot bypass admin secret-access permissions');
const {paymentChannels}=await import('../src/public.ts');
const {updatePayment}=await import('../src/admin-system.ts');
db.prepare("UPDATE payment_channels SET config_data=? WHERE id='pay-trc20'").run(JSON.stringify({key:'test-gateway-secret',wallet_address:'wallet',cny_per_usdt:'7.2'}));
const channels=(await (await paymentChannels(admin,true)).json()).data;
const masked=channels.find(c=>c.id==='pay-trc20').config_data.key;assert.notEqual(masked,'test-gateway-secret');
const edit=ctx('/api/admin/site-config/pay-trc20','PUT',{config_data:{key:masked},channel_name:'Updated'});edit.user=admin.user;edit.params.id='pay-trc20';
assert.equal((await updatePayment(edit)).status,200);
assert.equal(JSON.parse(db.prepare("SELECT config_data FROM payment_channels WHERE id='pay-trc20'").get().config_data).key,'test-gateway-secret');pass('gateway secrets are masked on reads and preserved on masked edits');
// Exercise the shipped browser client and Next proxy, not only the API guard.
const {createRequire}=await import('node:module');
const require=createRequire(import.meta.url),tsCompiler=require('../../web/node_modules/typescript');
function compile(file,dependencies={}){
 const source=readFileSync(new URL(file,root),'utf8');
 const code=tsCompiler.transpileModule(source,{compilerOptions:{module:tsCompiler.ModuleKind.CommonJS,target:tsCompiler.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const module={exports:{}};new Function('require','module','exports',code)(name=>{if(name in dependencies)return dependencies[name];throw new Error(`No dependency ${name} in isolated test`);},module,module.exports);return module.exports;
}
class ProxyResponse extends Response {
 cookieChanges=[];
 cookies={set:(name,value,options)=>{this.cookieChanges.push({name,value,...options})}};
 static json(value,options){return new ProxyResponse(JSON.stringify(value),options)}
}
const {createPayment}=await import('../src/admin-system.ts');
const {deleteProduct}=await import('../src/admin-catalog.ts');
const cookieJar=new Map();let approvalCookie=null,confirmations=0,stripApprovalHeader=false,proxyRequests=0;
db.prepare("UPDATE users SET totp_enabled=0 WHERE id='owner'").run();
const apiBinding={async fetch(input,init){
 const url=new URL(String(input)),request=new Request(url,init),c={...admin,url,request,params:{}};
 const block=await requestGuard(c);if(block)return block;
 if(init.method==='DELETE'&&/^\/api\/admin\/products\/[^/]+$/.test(url.pathname)){c.params.id=decodeURIComponent(url.pathname.split('/').at(-1));return deleteProduct(c);}
 if(url.pathname==='/api/admin/payment-channels')return createPayment(c);
 c.params.id=url.pathname.split('/').at(-1);return updatePayment(c);
}};
const proxy=compile('apps/web/app/api/[...path]/route.ts',{'next/server':{NextResponse:ProxyResponse},'@opennextjs/cloudflare':{getCloudflareContext:async()=>({env:{FOREST_API:apiBinding}})}});
const previousFetch=globalThis.fetch;
globalThis.localStorage={removeItem(){}};
globalThis.window={dispatchEvent(){confirmations++;throw new Error('Unexpected operation-password dialog');}};
globalThis.fetch=async(path,init={})=>{
 proxyRequests++;const url=new URL(path,'https://example.test');const headers=new Headers(init.headers);
 if(stripApprovalHeader)headers.delete('X-Admin-Action-Token');
 const request=new Request(url,{...init,headers});request.nextUrl=url;request.cookies={get:name=>cookieJar.has(name)?{value:cookieJar.get(name)}:undefined};
 const response=await proxy[(init.method||'GET').toUpperCase()](request,{params:Promise.resolve({path:url.pathname.slice(5).split('/')})});
 for(const cookie of response.cookieChanges){if(cookie.name==='forest_admin_action'&&cookie.value)approvalCookie=cookie;if(cookie.maxAge===0)cookieJar.delete(cookie.name);else cookieJar.set(cookie.name,cookie.value);}
 return response;
};
const browserApi=compile('apps/web/services/api.ts');
try {
 stripApprovalHeader=true;
 await browserApi.adminPaymentApi.update('pay-trc20',{channel_name:'Proxy verified edit'});
 assert.equal(db.prepare("SELECT channel_name FROM payment_channels WHERE id='pay-trc20'").get().channel_name,'Proxy verified edit');
 assert.equal(confirmations,0);assert.equal(proxyRequests,1);
 assert.equal(approvalCookie,null);assert.equal(cookieJar.has('forest_admin_action'),false);
 pass('payment edits keep the original signed-in owner workflow without a second password prompt');
 db.prepare("UPDATE payment_channels SET is_deleted=1 WHERE channel_code='usdt_bep20'").run();
 await browserApi.adminPaymentApi.create({channel_code:'usdt_bep20',channel_name:'Proxy verified add',provider_type:'usdt',config_data:{wallet_address:'0x'+'1'.repeat(40),cny_per_usdt:'7.2'},is_enabled:true});
 assert.equal(db.prepare("SELECT is_deleted FROM payment_channels WHERE channel_code='usdt_bep20'").get().is_deleted,0);assert.equal(confirmations,0);
 pass('real browser and Web proxy restore a deleted chain payment channel with MFA disabled');
 const unauthorized={...admin,url:new URL('https://example.test/api/admin/payment-channels'),request:new Request('https://example.test/api/admin/payment-channels',{method:'POST',body:'{}'}),user:{...admin.user,is_super_admin:0}};
 assert.equal((await adminActionGuard(unauthorized)).status,403);pass('payment changes still reject non-owner administrators');
 const beforeOrders=db.prepare('SELECT count(*) n FROM orders').get().n;
 const beforeItems=db.prepare('SELECT count(*) n FROM order_items').get().n;
 const beforeInventory=db.prepare('SELECT count(*) n FROM inventory').get().n;
 await browserApi.adminProductApi.delete('local');
 assert.deepEqual({...db.prepare("SELECT is_deleted,is_enabled FROM products WHERE id='local'").get()},{is_deleted:1,is_enabled:0});
 assert.equal(confirmations,0);pass('product delete works through the browser and proxy without another password confirmation');
 assert.equal(db.prepare('SELECT count(*) n FROM orders').get().n,beforeOrders);
 assert.equal(db.prepare('SELECT count(*) n FROM order_items').get().n,beforeItems);
 assert.equal(db.prepare('SELECT count(*) n FROM inventory').get().n,beforeInventory);
 pass('product soft delete preserves orders, order items and inventory records');
 const blockedDelete={...admin,url:new URL('https://example.test/api/admin/products/local'),request:new Request('https://example.test/api/admin/products/local',{method:'DELETE'}),user:{...admin.user,is_super_admin:0}};
 assert.equal((await adminActionGuard(blockedDelete)).status,403);pass('ordinary administrators still cannot delete products');
}finally{globalThis.fetch=previousFetch;delete globalThis.window;delete globalThis.localStorage;}
// Reference currency is display-only and failure must never reach checkout.
const rateHelpers=compile('apps/web/lib/reference-rate.ts');
const rateTime=Date.now(),ratePayload={result:'success',base_code:'USD',rates:{CNY:7},time_last_update_unix:Math.floor(rateTime/1000),time_next_update_unix:Math.floor(rateTime/1000)+86400};
const quote=rateHelpers.readReferenceRate(ratePayload,rateTime);
assert.equal(rateHelpers.referenceRmb(12.5,'USDT',quote,rateTime),'87.50');
assert.equal(rateHelpers.referenceRmb(12.5,'CNY',quote,rateTime),null);
assert.equal(rateHelpers.referenceRmb(12.5,'USDT',null,rateTime),null);
assert.equal(rateHelpers.referenceRmb(12.5,'USDT',quote,quote.expiresAt),null);
pass('RMB estimates apply only to USD or USDT and disappear without a fresh quote');
for(const broken of [null,{...ratePayload,result:'error'},{...ratePayload,rates:{CNY:0}},{...ratePayload,rates:{CNY:NaN}},{...ratePayload,rates:{CNY:'7'}},{...ratePayload,base_code:'EUR'},{...ratePayload,time_last_update_unix:Math.floor(rateTime/1000)-200000},{...ratePayload,time_next_update_unix:Math.floor(rateTime/1000)-1}])assert.equal(rateHelpers.readReferenceRate(broken,rateTime),null);
pass('invalid, failed and stale reference currency payloads are rejected');
const rateRoute=compile('apps/web/app/api/reference-rate/route.ts',{'next/server':{NextResponse:ProxyResponse},'@/lib/reference-rate':rateHelpers});
const savedFetch=globalThis.fetch;
try{
 globalThis.fetch=async(url,options)=>{assert.equal(url,'https://open.er-api.com/v6/latest/USD');assert.equal(options.redirect,'manual');return Response.json(ratePayload);};
 const result=await rateRoute.GET(),data=await result.json();assert.equal(data.available,true);assert.equal(data.rate,7);assert.match(result.headers.get('cache-control'),/s-maxage=/);
 pass('reference currency endpoint caches validated daily data for storefront display');
 for(const reply of [()=>{throw new Error('timeout')},()=>new Response(null,{status:302}),()=>Response.json({result:'error'}),()=>new Response('broken JSON')]){
  globalThis.fetch=async()=>reply();const response=await rateRoute.GET();assert.equal(response.status,200);assert.deepEqual(await response.json(),{available:false});assert.equal(response.headers.get('cache-control'),'no-store');
 }
 pass('rate timeout, redirect and invalid response hide optional estimates without failing the page');
}finally{globalThis.fetch=savedFetch;}
const {resolvePaymentRate,validPaymentRateConfig}=await import('../src/payment-rate.ts');
const fxFetch=globalThis.fetch;
try{
 globalThis.fetch=async()=>{throw new Error('Manual mode must not request rates')};
 assert.equal((await resolvePaymentRate(env,{cny_per_usdt:'6.7'})).rate,6.7);
 assert.equal((await resolvePaymentRate(env,{rate_mode:'auto',cny_per_usdt:'6.7'})).fallback,true);
 pass('legacy manual channels stay unchanged and automatic failures use the configured backup rate');
 assert.equal(validPaymentRateConfig({rate_mode:'auto',cny_per_usdt:'0'}),false);
 assert.equal(validPaymentRateConfig({rate_mode:'untrusted',cny_per_usdt:'7'}),false);
 assert.equal(validPaymentRateConfig({rate_mode:'auto',cny_per_usdt:'7'}),true);
 pass('invalid payment rate mode and backup rate are rejected');
 db.prepare("INSERT INTO products(id,title,base_price,currency,category_id,delivery_type,created_at,updated_at) VALUES('fx-product','fx-product','14','CNY','cat','LOCAL',?,?)").run(ts,ts);
 for(let n=0;n<3;n++)db.prepare("INSERT INTO inventory(id,product_id,encrypted_content,content_iv,status,created_at) VALUES(?,'fx-product','x','y','AVAILABLE',?)").run(`fx-stock-${n}`,ts);
 db.prepare("UPDATE payment_channels SET config_data=? WHERE id='pay-trc20'").run(JSON.stringify({rate_mode:'auto',cny_per_usdt:'6.7',wallet_address:'fx-wallet'}));
 globalThis.fetch=async()=>Response.json(ratePayload);
 const fxContext=ctx('/api/orders','POST',{product_id:'fx-product',payment_method:'usdt_trc20',email:'fx@example.test',query_name:'FxCheckout123456',quantity:1});fxContext.sessionToken='fx-direct';fxContext.request.headers.set('CF-Connecting-IP','198.51.100.20');
 const fxResult=await createOrder(fxContext);assert.equal(fxResult.status,201,await fxResult.clone().text());const fxOrder=(await fxResult.json()).data.order;
 const storedFx=db.prepare('SELECT * FROM orders WHERE id=?').get(fxOrder.id);
 assert.equal(Math.floor(Number(storedFx.crypto_amount)),2);assert.equal(Number(storedFx.fiat_amount),14);
 const logRate=JSON.parse(db.prepare("SELECT detail FROM operation_logs WHERE target_id=? AND action='ORDER_EXCHANGE_RATE'").get(fxOrder.id).detail);assert.equal(logRate.rate,7);assert.equal(logRate.fallback,false);
 pass('direct CNY checkout uses server automatic FX and atomically records its rate snapshot');
 db.prepare("INSERT INTO carts(id,owner_key,product_id,quantity,created_at,updated_at) VALUES('fx-cart','s:fx-cart-session','fx-product',1,?,?)").run(ts,ts);
 const fxCart=ctx('/api/orders/from-cart','POST',{payment_method:'usdt_trc20',email:'fx-cart@example.test',query_name:'FxCheckout123456'});fxCart.sessionToken='fx-cart-session';fxCart.request.headers.set('CF-Connecting-IP','198.51.100.21');
 const fxCartResult=await createCartOrder(fxCart);assert.equal(fxCartResult.status,201,await fxCartResult.clone().text());const fxCartOrder=(await fxCartResult.json()).data.order;
 assert.equal(Math.floor(Number(db.prepare('SELECT crypto_amount FROM orders WHERE id=?').get(fxCartOrder.id).crypto_amount)),2);
 pass('cart CNY checkout uses the same automatic payment exchange rate');
 globalThis.fetch=async()=>Response.json({...ratePayload,rates:{CNY:8}});assert.equal((await resolvePaymentRate(env,{rate_mode:'auto',cny_per_usdt:'6.7'})).rate,8);
 assert.equal(db.prepare('SELECT crypto_amount FROM orders WHERE id=?').get(fxOrder.id).crypto_amount,storedFx.crypto_amount);
 pass('later exchange rate updates never rewrite an existing order payment amount');
 db.prepare("UPDATE products SET base_price='2',currency='USDT' WHERE id='fx-product'").run();
 const usdtFx=ctx('/api/orders','POST',{product_id:'fx-product',payment_method:'usdt_trc20',email:'fx-usdt@example.test',query_name:'FxCheckout123456',quantity:1});usdtFx.sessionToken='fx-usdt';usdtFx.request.headers.set('CF-Connecting-IP','198.51.100.22');
 const usdtResult=await createOrder(usdtFx);assert.equal(usdtResult.status,201,await usdtResult.clone().text());const usdtOrder=(await usdtResult.json()).data.order;
 const usdtStored=db.prepare('SELECT crypto_amount,fiat_amount FROM orders WHERE id=?').get(usdtOrder.id);
 assert.equal(Math.floor(Number(usdtStored.crypto_amount)),2);assert.equal(Number(usdtStored.fiat_amount),16);
 pass('automatic FX never converts a USDT product price a second time');

}finally{globalThis.fetch=fxFetch;}
const {riskConfig,updateRisk}=await import('../src/admin-system.ts');
const riskContext=ctx('/api/admin/risk-config','PUT',{turnstile_enabled:true});riskContext.user=admin.user;
const missingResult=await updateRisk(riskContext),missingMessage=await missingResult.json();
assert.equal(missingResult.status,400);assert.match(missingMessage.message,/TURNSTILE_SITE_KEY/);assert.match(missingMessage.message,/TURNSTILE_SECRET/);
assert.notEqual(db.prepare("SELECT config_value FROM site_configs WHERE config_key='turnstile_enabled'").get()?.config_value,'true');
pass('missing Turnstile configuration reports the exact fields and does not enable a broken challenge');
const readyContext={...riskContext,env:{...env,TURNSTILE_SITE_KEY:'test-public-site-key',TURNSTILE_SECRET:'test-private-turnstile-secret'},request:new Request(riskContext.url,{method:'PUT',body:JSON.stringify({turnstile_enabled:true})})};
assert.equal((await updateRisk(readyContext)).status,200);assert.equal(db.prepare("SELECT config_value FROM site_configs WHERE config_key='turnstile_enabled'").get().config_value,'true');
const readiness=await(await riskConfig(readyContext)).json();assert.equal(readiness.data.turnstile_configured,true);assert.deepEqual(readiness.data.turnstile_missing,[]);assert.equal(JSON.stringify(readiness).includes('test-private-turnstile-secret'),false);
pass('configured Turnstile can be enabled and configuration status never exposes the secret');
const disableContext={...riskContext,request:new Request(riskContext.url,{method:'PUT',body:JSON.stringify({turnstile_enabled:false})})};
assert.equal((await updateRisk(disableContext)).status,200);assert.equal(db.prepare("SELECT config_value FROM site_configs WHERE config_key='turnstile_enabled'").get().config_value,'false');
pass('Turnstile can always be disabled even after a deployment loses its keys');
const wrongType={...riskContext,request:new Request(riskContext.url,{method:'PUT',body:JSON.stringify({turnstile_enabled:'true'})})};assert.equal((await updateRisk(wrongType)).status,400);pass('Turnstile rejects incorrectly typed switch values');
db.close();console.log(`${count} security regression checks passed`);
