// Isolated SQLite + mocked chain and supplier. Never makes real network calls.
// node --experimental-transform-types apps/worker/tests/purchase-safety-regression.mjs
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(specifier.startsWith('.')&&!/\.[a-z]+$/.test(specifier))return next(`${specifier}.ts`,context);throw e}}});
const safety=await import('../src/purchase-safety.ts');
const {purchaseHstora,HstoraPendingError,getHstoraProduct}=await import('../src/hstora.ts');
const {hmac}=await import('../src/utils.ts');
const root=new URL('../../../',import.meta.url),ts=Math.floor(Date.now()/1000);
const migrations=['0001_product_currency.sql','0002_order_item_currency.sql','0003_request_limits.sql','0004_inventory_dedup.sql','0006_inventory_reservation_time.sql','0007_product_supplier_sources.sql','0008_split_supplier_purchases.sql','0012_order_query_name.sql','0013_secure_order_query.sql','0017_manual_delivery_confirmation.sql','0018_super_admin.sql','0019_checkout_security.sql','0020_purchase_safety.sql','0021_ellaix_purchases.sql'];
let charges=0,chainValid=true,networkFailure=false,supplierProcessing=false,actualCost=1,existingLookup=false,tronResult='SUCCESS',tronMismatch=false,supplierRedirect=false;
const wallet='0x'+'1'.repeat(40),tx='0x'+'a'.repeat(64);
globalThis.fetch=async(input,init={})=>{
  const url=String(input);
  if(url.startsWith('https://hstora.com/')) {
    if(init.redirect==='error')throw new TypeError('Invalid redirect value. Use follow or manual.');
    assert.equal(init.redirect,'manual','supplier credentials must not follow redirects');
    if(supplierRedirect)return new Response(null,{status:302,headers:{location:'https://untrusted.invalid/'}});
  }
  if(url.startsWith('https://api.trongrid.io/v1/transactions/'))return Response.json({data:[{event_name:'Transfer',contract_address:'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',result:{to:'0x'+'0'.repeat(40),value:'10000000'},block_timestamp:(ts-10)*1000,block_number:1000}]});
  if(url==='https://api.trongrid.io/walletsolidity/gettransactioninfobyid')return Response.json({id:(tronMismatch?'b':'a').repeat(64),receipt:{result:tronResult}});
  if(url.includes('bsc-dataseed')||url.includes('bsc-rpc')){
    const body=JSON.parse(init.body),receipt={status:'0x1',blockNumber:'0xf00',logs:chainValid?[{address:'0x55d398326f99059ff775485246999027b3197955',topics:['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef','0x'+'0'.repeat(64),'0x'+wallet.slice(2).padStart(64,'0')],data:'0x'+(10n*10n**18n).toString(16)}]:[]};
    const result=body.method==='eth_getTransactionReceipt'?receipt:body.method==='eth_blockNumber'?'0x1000':{timestamp:'0x'+(ts-10).toString(16)};
    return Response.json({result});
  }
  if(url.startsWith('https://hstora.com/api/v1/orders/lookup'))return existingLookup?Response.json({success:true,data:{id:'existing-upstream',quantity:1,status:supplierProcessing?'processing':'delivered',delivery:{available:!supplierProcessing,items:supplierProcessing?[]:['mock-existing-delivery']}}}):Response.json({success:false},{status:404});
  if(url==='https://hstora.com/api/v1/products/9097')return Response.json({success:true,data:{id:9097,price:1,currency:'USD',stock_available:100,delivery_type:'auto'}});
  if(url==='https://hstora.com/api/v1/orders'&&init.method==='POST'){
    charges++;if(networkFailure)throw new Error('simulated response timeout after dispatch');
    const body=JSON.parse(init.body);
    return Response.json({success:true,data:{id:'supplier-1',external_order_id:body.external_order_id,quantity:body.quantity,status:supplierProcessing?'processing':'delivered',total_amount:actualCost,currency:'USD',delivery:{available:!supplierProcessing,items:supplierProcessing?[]:Array(body.quantity).fill('mock-delivery')}}});
  }
  throw new Error('Unexpected network destination in isolated test');
};
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('deploy/cloudflare/schema.sql',root),'utf8'));
 for(const m of migrations)db.exec(readFileSync(new URL(`deploy/cloudflare/migrations/${m}`,root),'utf8'));
 const DB={prepare(sql){let args=[];return{bind(...a){args=a;return this},async first(){return db.prepare(sql).get(...args)||null},async all(){return{results:db.prepare(sql).all(...args)}},async run(){const r=db.prepare(sql).run(...args);return{meta:{changes:Number(r.changes)}}}}},async batch(statements){db.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
 const env={DB,JWT_SECRET:'j'.repeat(64),INVENTORY_SECRET:'i'.repeat(64),PURCHASE_AUTH_SECRET:'p'.repeat(64),HSTORA_API_KEY:'mock-only',HSTORA_API_SECRET:'mock-only-secret',BSC_CONFIRMATIONS:'12'};
 db.prepare("INSERT INTO categories(id,name,created_at,updated_at) VALUES('c','c',?,?)").run(ts,ts);
 db.prepare("INSERT INTO products(id,title,base_price,currency,category_id,delivery_type,supplier_code,external_product_id,created_at,updated_at) VALUES('p','p','10','USDT','c','API','hstora','9097',?,?)").run(ts,ts);
 const order={id:crypto.randomUUID(),payment_method:'usdt_bep20',wallet_address:wallet,crypto_amount:'10.000000',created_at:ts-20,expires_at:ts+1800};
 db.prepare("INSERT INTO orders(id,order_no,idempotency_key,status,payment_method,wallet_address,crypto_amount,fiat_amount,expires_at,created_at,updated_at,txid) VALUES(?,?,?,'PAID',?,?,?,?,?,?,?,?)").run(order.id,order.id,order.id,order.payment_method,wallet,order.crypto_amount,'72',order.expires_at,order.created_at,ts,tx);
 const item={id:crypto.randomUUID(),order_id:order.id,product_id:'p',spec_id:null,quantity:1,unit_price:'10.000000',currency:'USDT'};
 db.prepare("INSERT INTO order_items(id,order_id,product_id,product_title,quantity,unit_price,currency,created_at) VALUES(?,?,?,'p',?,?,?,?)").run(item.id,item.order_id,'p',1,item.unit_price,item.currency,ts);
 db.prepare("INSERT INTO payment_events(txid,order_id,chain,verified_at) VALUES(?,?,'usdt_bep20',?)").run(tx,order.id,ts);
 const product={id:'p',external_product_id:'9097',currency:'USDT'};
 async function configure(overrides={}){const config={...safety.defaultPurchasePolicy,enabled:true,...overrides},payload=JSON.stringify(config),signature=await hmac(env.PURCHASE_AUTH_SECRET,`purchase-policy-v1:${payload}`);db.prepare('UPDATE purchase_control SET config_json=?,signature=?,tripped_at=NULL,trip_reason=NULL WHERE id=1').run(payload,signature);}
 async function seal(){await(await safety.sealCheckout(env,order,[item])).run();}
 return {db,env,order,item,product,configure,seal};
}
let passes=0;const pass=name=>{passes++;console.log(`PASS ${name}`)};
async function scenario(name,fn){charges=0;chainValid=true;networkFailure=false;supplierProcessing=false;actualCost=1;existingLookup=false;tronResult='SUCCESS';tronMismatch=false;supplierRedirect=false;const f=fixture();try{await fn(f);pass(name)}finally{f.db.close()}}
await scenario('PAID status alone cannot spend supplier funds',async f=>{await f.configure();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/原始订单签名/);assert.equal(charges,0)});
await scenario('disabled master switch blocks the actual POST',async f=>{await f.configure({enabled:false});await f.seal();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/暂停/);assert.equal(charges,0)});
await scenario('forged signature cannot authorize a purchase',async f=>{await f.configure();await f.seal();f.db.prepare("UPDATE purchase_order_snapshots SET signature='forged'").run();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'));assert.equal(charges,0)});
await scenario('changed paid order amount is detected',async f=>{await f.configure();await f.seal();f.db.prepare("UPDATE orders SET crypto_amount='1.000000'").run();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/快照/);assert.equal(charges,0)});
await scenario('changed order item quantity is detected',async f=>{await f.configure();await f.seal();f.db.prepare('UPDATE order_items SET quantity=100').run();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'));assert.equal(charges,0)});
await scenario('fake D1 payment receipt fails live chain verification',async f=>{await f.configure();await f.seal();chainValid=false;await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/链上付款/);assert.equal(charges,0)});
await scenario('valid evidence and budget permit exactly one charge',async f=>{await f.configure();await f.seal();const r=await purchaseHstora(f.env,f.item,f.product,'idem');assert.equal(charges,1);assert.equal(r.items.length,1);await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'));assert.equal(charges,1)});
await scenario('single purchase limit stops before POST',async f=>{await f.configure({single_micros:500000});await f.seal();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/单笔/);assert.equal(charges,0)});
await scenario('hour limit stops before POST',async f=>{await f.configure({hour_micros:500000});await f.seal();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/小时/);assert.equal(charges,0)});
await scenario('day limit stops before POST',async f=>{await f.configure({day_micros:500000});await f.seal();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/每日/);assert.equal(charges,0)});
await scenario('individual limit switches can be disabled without disabling proof checks',async f=>{await f.configure({single_enabled:false,single_micros:1,hour_enabled:false,hour_micros:1,day_enabled:false,day_micros:1});await f.seal();await purchaseHstora(f.env,f.item,f.product,'idem');assert.equal(charges,1)});
await scenario('uncertain timeout holds budget and cannot repeat POST',async f=>{await f.configure();await f.seal();networkFailure=true;await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'));assert.equal(charges,1);assert.equal(f.db.prepare('SELECT status FROM supplier_spend_authorizations').get().status,'UNCERTAIN');await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'));assert.equal(charges,1)});
await scenario('actual charge exceeding quote opens circuit and records alert',async f=>{await f.configure();await f.seal();actualCost=2;await purchaseHstora(f.env,f.item,f.product,'idem');assert(f.db.prepare('SELECT tripped_at FROM purchase_control').get().tripped_at);assert(f.db.prepare("SELECT count(*) n FROM purchase_security_alerts WHERE code='CIRCUIT_OPEN'").get().n)});
await scenario('manual delivery waiting does not become a failure',async f=>{await f.configure();await f.seal();supplierProcessing=true;await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),HstoraPendingError);assert.equal(f.db.prepare('SELECT status FROM supplier_spend_authorizations').get().status,'CONFIRMED');assert.equal(charges,1)});
await scenario('tampering with budget JSON invalidates its signature',async f=>{await f.configure();await f.seal();f.db.prepare("UPDATE purchase_control SET config_json=json_set(config_json,'$.hour_enabled',json('false'))").run();await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/签名/);assert.equal(charges,0)});
await scenario('parallel split authorizations cannot exceed paid quantity',async f=>{await f.configure();await f.seal();const r=await Promise.allSettled([safety.authorizePurchase(f.env,f.item,'part1','9097',1000000),safety.authorizePurchase(f.env,f.item,'part2','9097',1000000)]);assert.equal(r.filter(v=>v.status==='fulfilled').length,1)});
async function secondItem(f){const second={...f.item,id:crypto.randomUUID()};f.db.prepare("INSERT INTO order_items(id,order_id,product_id,product_title,quantity,unit_price,currency,created_at) VALUES(?,?,?,'p',?,?,?,?)").run(second.id,second.order_id,'p',1,second.unit_price,second.currency,ts);await(await safety.sealCheckout(f.env,f.order,[f.item,second])).run();return second;}
await scenario('parallel orders cannot overrun hourly budget',async f=>{await f.configure({hour_micros:1500000});const second=await secondItem(f);const r=await Promise.allSettled([safety.authorizePurchase(f.env,f.item,'part1','9097',1000000),safety.authorizePurchase(f.env,second,'part2','9097',1000000)]);assert.equal(r.filter(v=>v.status==='fulfilled').length,1);assert.equal(f.db.prepare('SELECT sum(cost_micros) n FROM supplier_spend_authorizations').get().n,1000000)});
await scenario('rapid repeated purchases open the circuit before excess charge',async f=>{await f.configure({burst_count:1});const second=await secondItem(f);await safety.authorizePurchase(f.env,f.item,'part1','9097',1000000);await assert.rejects(()=>safety.authorizePurchase(f.env,second,'part2','9097',1000000),/短时间/);assert(f.db.prepare('SELECT tripped_at FROM purchase_control').get().tripped_at);assert.equal(charges,0)});
await scenario('multiple failed supplier orders open the circuit',async f=>{await f.configure();await safety.recordSupplierFailure(f.env,'failed-1');await safety.recordSupplierFailure(f.env,'failed-2');await safety.recordSupplierFailure(f.env,'failed-3');assert(f.db.prepare('SELECT tripped_at FROM purchase_control').get().tripped_at)});
await scenario('failure circuit can be disabled explicitly',async f=>{await f.configure({breaker_enabled:false});await safety.recordSupplierFailure(f.env,'failed-1');await safety.recordSupplierFailure(f.env,'failed-2');await safety.recordSupplierFailure(f.env,'failed-3');assert.equal(f.db.prepare('SELECT tripped_at FROM purchase_control').get().tripped_at,null)});
await scenario('missing or reused signing key prevents procurement',async f=>{await f.configure();await f.seal();f.env.PURCHASE_AUTH_SECRET=f.env.JWT_SECRET;await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),/密钥/);assert.equal(charges,0)});
await scenario('paused procurement still retrieves already purchased delivery',async f=>{existingLookup=true;f.env.PURCHASE_AUTH_SECRET=undefined;const result=await purchaseHstora(f.env,f.item,f.product,'idem');assert.equal(result.orderId,'existing-upstream');assert.equal(charges,0)});
await scenario('paused procurement can still wait for manual delivery',async f=>{existingLookup=true;supplierProcessing=true;await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'),HstoraPendingError);assert.equal(charges,0)});
await scenario('scheduled retry uses the original order item rather than the job ID',async f=>{
 existingLookup=true;
 f.db.prepare("INSERT INTO product_supplier_sources(id,product_id,supplier_code,external_product_id,equivalence_confirmed,created_at,updated_at) VALUES('source1','p','hstora','9097',1,?,?)").run(ts,ts);
 f.db.prepare("INSERT INTO fulfillment_jobs(id,order_item_id,supplier_code,idempotency_key,supplier_source_id,status,created_at,updated_at) VALUES('job-id',?,'hstora','retry-key','source1','PROCESSING',?,?)").run(f.item.id,ts-600,ts-600);
 const {retryFulfillment}=await import('../src/supplier.ts');await retryFulfillment(f.env);
 assert.equal(f.db.prepare("SELECT status FROM fulfillment_jobs WHERE id='job-id'").get().status,'SUCCEEDED');assert.equal(f.db.prepare('SELECT count(*) n FROM fulfillment_jobs').get().n,1);assert.equal(charges,0);
});
async function tronOrder(f){f.order.payment_method='usdt_trc20';f.order.wallet_address='T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb';f.db.prepare("UPDATE orders SET payment_method=?,wallet_address=?,txid=?").run(f.order.payment_method,f.order.wallet_address,'a'.repeat(64));f.db.prepare("UPDATE payment_events SET chain='usdt_trc20',txid=?").run('a'.repeat(64));await f.configure();await f.seal();}
await scenario('successful solidified TRON evidence can authorize procurement',async f=>{await tronOrder(f);await purchaseHstora(f.env,f.item,f.product,'idem');assert.equal(charges,1)});
await scenario('failed solidified TRON receipt cannot be overridden by an event',async f=>{await tronOrder(f);tronResult='REVERT';await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'));assert.equal(charges,0)});
await scenario('TRON receipt must belong to the supplied transaction',async f=>{await tronOrder(f);tronMismatch=true;await assert.rejects(()=>purchaseHstora(f.env,f.item,f.product,'idem'));assert.equal(charges,0)});
const {refreshSource,cachedSupplierStock}=await import('../src/supplier-inventory.ts');
await scenario('Workers-compatible supplier refresh restores failed stock cache and clears the error',async f=>{
 f.db.prepare("INSERT INTO product_supplier_sources(id,product_id,supplier_code,external_product_id,is_enabled,equivalence_confirmed,cached_stock,last_error,created_at,updated_at) VALUES('source','p','hstora','9097',1,1,0,'Invalid redirect value',?,?)").run(ts,ts);
 const source=f.db.prepare("SELECT * FROM product_supplier_sources WHERE id='source'").get();
 await refreshSource(f.env,source);
 const updated=f.db.prepare("SELECT * FROM product_supplier_sources WHERE id='source'").get();
 assert.equal(updated.cached_stock,100);assert.equal(updated.last_error,null);assert.equal(await cachedSupplierStock(f.env,f.product),100);assert.equal(charges,0);
});
await scenario('supplier redirects are rejected without forwarding credentials or purchasing',async f=>{
 supplierRedirect=true;await assert.rejects(()=>getHstoraProduct(f.env,'9097'),/跳转/);assert.equal(charges,0);
});
// Deployment setup must restore normal first-run use without overriding an owner's choices.
const {preparePolicy}=await import('../../../deploy/cloudflare/prepare-procurement.mjs');
const initial={config_json:'{}',signature:null,tripped_at:null},setupKey='deployment-only-test-key-'.repeat(4);
const initialPlan=preparePolicy(initial,[],{},()=>setupKey);
assert.equal(JSON.parse(initialPlan.payload).enabled,true);assert.equal(initialPlan.upload,true);pass('first deployment automatically initializes enabled procurement with an independent key');
const policyRow={config_json:initialPlan.payload,signature:initialPlan.signature,tripped_at:null};
assert.equal(preparePolicy(policyRow,[{name:'PURCHASE_AUTH_SECRET'}],{}).initialize,false);pass('repeat deployment preserves the existing server key without exposing it');
assert.throws(()=>preparePolicy(policyRow,[],{}),/missing/);pass('a missing existing key is never silently replaced');
assert.throws(()=>preparePolicy(policyRow,[{name:'PURCHASE_AUTH_SECRET'}],{PURCHASE_AUTH_SECRET:'different-'.repeat(8)}),/does not match/);pass('deployment rejects accidental signing key rotation');
const disabledPayload=JSON.stringify({...safety.defaultPurchasePolicy,enabled:false});
const disabledRow={config_json:disabledPayload,signature:await hmac(setupKey,`purchase-policy-v1:${disabledPayload}`),tripped_at:123};
const preserved=preparePolicy(disabledRow,[{name:'PURCHASE_AUTH_SECRET'}],{PURCHASE_AUTH_SECRET:setupKey});
assert.equal(preserved.initialize,false);assert.equal(disabledRow.tripped_at,123);pass('owner-disabled procurement and active circuit remain unchanged during deployment');
assert.throws(()=>preparePolicy({...initial,config_json:'{"enabled":false}'},[],{},()=>setupKey),/refusing/);pass('unsigned edited configuration is not auto-enabled');
assert.throws(()=>preparePolicy(initial,[],{PURCHASE_AUTH_SECRET:setupKey,JWT_SECRET:setupKey}),/Invalid independent/);pass('deployment rejects a reused authentication key');
assert.throws(()=>preparePolicy(initial,[{name:'PURCHASE_AUTH_SECRET'}],{}),/existing procurement key once/);pass('existing uninitialized key is preserved instead of rotated');

// ELLAIXSHOP protocol + procurement tests. All upstream requests are mocked.
const {createHash}=await import('node:crypto');
const ellaix=await import('../src/ellaix.ts');
const signed=ellaix.ellaixSignedForm({z:'',sku:{地区:'美国 + 台湾'},num:2,code:'abc',sign:'ignored'},'7','secret');
const expectedSignature=createHash('md5').update('app_id=7&code=abc&num=2&sku[地区]=美国 + 台湾&key=secret').digest('hex');
assert.equal(signed.get('sign'),expectedSignature);assert.equal(signed.has('z'),false);assert.equal(signed.has('app_key'),false);
assert.equal(ellaix.ellaixSignedForm({code:'abc'},'7','a+b%21').get('sign'),createHash('md5').update('app_id=7&code=abc&key=a b!').digest('hex'));
pass('ELLAIXSHOP signature matches PHP sorting, nested UTF-8 SKU, empty fields and key urldecode semantics');
for(const stock of [null,undefined,'','infinite',-1,1.5])assert.throws(()=>ellaix.ellaixStock(stock));
assert.equal(ellaix.ellaixStock('15'),15);
assert.throws(()=>ellaix.ellaixRef('https://attacker.invalid/product'));
pass('ELLAIXSHOP unknown stock and arbitrary URLs are rejected rather than shown as available');
const previousFetch=globalThis.fetch;
let ellaixCharges=0,ellaixTimeout=false,ellaixManual=false,ellaixDelivered=true,ellaixActual=1,ellaixRedirect=false,ellaixStock=10,ellaixWidgets=null,ellaixMinimum=1,ellaixMaximum=0;
globalThis.fetch=async(input,init={})=>{
 if(!String(input).startsWith('https://ellaixshop.com/'))return previousFetch(input,init);
 assert.equal(init.redirect,'manual');assert.equal(init.method,'POST');
 const form=new URLSearchParams(init.body),sig=form.get('sign');assert.ok(sig);assert.equal(form.has('app_key'),false);
 if(ellaixRedirect)return new Response(null,{status:302,headers:{Location:'https://untrusted.invalid'}});
 const action=String(input).split('/').pop();
 const ok=data=>Response.json({code:200,data});
 if(action==='items')return ok([{id:1,name:'测试分类',children:[{code:'code-1',name:'中文商品',user_price:'1',stock:10}]}]);
 if(action==='item')return ok({code:'code-1',name:'中文商品',description:'详情',stock:ellaixStock,delivery_way:ellaixManual?1:0,minimum:ellaixMinimum,maximum:ellaixMaximum,widget:ellaixWidgets});
 if(action==='stock')return ok({stock:ellaixStock});
 if(action==='inventoryState')return ok([]);
 if(action==='valuation')return ok({price:String(Number(form.get('num'))),currency_code:'USDT'});
 if(action==='trade'){
  ellaixCharges++;assert.ok(form.get('request_no'));assert.equal(form.get('shared_code'),'code-1');
  if(ellaixTimeout)throw Error('simulated timeout after dispatch');
  return ok({tradeNo:'trade-test',amount:ellaixActual*Number(form.get('num')),secret:ellaixDelivered?'delivery-card':'等待发货'});
 }
 if(action==='query'){assert.equal(form.get('tradeNo'),'trade-test');return ok({status:1,secret:ellaixDelivered?'delivery-card':'等待发货'});}
 throw Error('Unexpected ELLAIXSHOP action');
};
async function ellaixScenario(name,fn){ellaixCharges=0;ellaixTimeout=false;ellaixManual=false;ellaixDelivered=true;ellaixActual=1;ellaixRedirect=false;ellaixStock=10;ellaixWidgets=null;ellaixMinimum=1;ellaixMaximum=0;await scenario(name,async f=>{
 Object.assign(f.env,{ELLAIX_APP_ID:'7',ELLAIX_APP_KEY:'mock-key',ELLAIX_CURRENCY:'USDT',CNY_PER_USDT:'7.2'});
 Object.assign(f.product,{supplier_code:'ellaix',external_product_id:'code-1',delivery_type:'API'});
 f.db.prepare("UPDATE products SET supplier_code='ellaix',external_product_id='code-1' WHERE id='p'").run();
 await f.configure();await fn(f);
});}
try{
 await ellaixScenario('ELLAIXSHOP PAID status alone cannot authorize a charge',async f=>{await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'));assert.equal(ellaixCharges,0)});
 await ellaixScenario('ELLAIXSHOP verified paid order buys once and repeated retrieval never buys again',async f=>{
  await f.seal();assert.equal((await ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem')).items[0],'delivery-card');
  assert.equal((await ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem')).orderId,'trade-test');assert.equal(ellaixCharges,1);
  assert.equal(f.db.prepare('SELECT supplier FROM supplier_spend_authorizations').get().supplier,'ellaix');
 });
 await ellaixScenario('ELLAIXSHOP forged chain payment cannot spend the supplier balance',async f=>{await f.seal();chainValid=false;await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'));assert.equal(ellaixCharges,0)});
 await ellaixScenario('ELLAIXSHOP uncertain POST holds its budget and never repeats the charge',async f=>{
  await f.seal();ellaixTimeout=true;await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'));
  ellaixTimeout=false;await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'));assert.equal(ellaixCharges,1);
  assert.equal(f.db.prepare('SELECT status FROM supplier_spend_authorizations').get().status,'UNCERTAIN');
 });
 await ellaixScenario('ELLAIXSHOP manual delivery waits and can finish while new procurement is paused',async f=>{
  await f.seal();ellaixManual=true;ellaixDelivered=false;f.product.manual_delivery_confirmed=1;
  await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'),HstoraPendingError);assert.equal(ellaixCharges,1);
  await f.configure({enabled:false});ellaixDelivered=true;
  assert.equal((await ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem')).items[0],'delivery-card');assert.equal(ellaixCharges,1);
 });
 await ellaixScenario('ELLAIXSHOP required buyer data and quantity limits fail before procurement',async f=>{
  await f.seal();ellaixWidgets=[{name:'account'}];await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'));
  ellaixWidgets=null;ellaixMinimum=2;await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'));assert.equal(ellaixCharges,0);
 });
 await ellaixScenario('ELLAIXSHOP redirects do not leak merchant credentials or dispatch a charge',async f=>{
  ellaixRedirect=true;await assert.rejects(()=>ellaix.getEllaixProduct(f.env,'code-1'));assert.equal(ellaixCharges,0);
 });
 await ellaixScenario('ELLAIXSHOP overcharge opens the shared procurement circuit',async f=>{
  await f.seal();ellaixActual=2;await ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem');assert.ok(f.db.prepare('SELECT tripped_at FROM purchase_control').get().tripped_at);
 });
 await ellaixScenario('ELLAIXSHOP single purchase limit blocks before an upstream charge',async f=>{
  await f.seal();await f.configure({single_micros:500000});await assert.rejects(()=>ellaix.purchaseEllaix(f.env,f.item,f.product,'ellaix-idem'));assert.equal(ellaixCharges,0);
 });
 await ellaixScenario('ELLAIXSHOP stock cache and the real fulfillment pipeline work without changing HStora',async f=>{
  await f.seal();const snapshot=await refreshSource(f.env,{id:'legacy-p',supplier_code:'ellaix',external_product_id:'code-1'});assert.equal(snapshot.cached_stock,10);
  const {fulfillItem}=await import('../src/supplier.ts');await fulfillItem(f.env,f.item,f.product);
  assert.equal(f.db.prepare('SELECT status FROM fulfillment_jobs').get().status,'SUCCEEDED');assert.equal(ellaixCharges,1);
 });
}finally{globalThis.fetch=previousFetch;}

console.log(`${passes} procurement safety checks passed (all network mocked)`);
