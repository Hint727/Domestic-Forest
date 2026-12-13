import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(e){if(s.startsWith('.')&&!/\.[a-z]+$/.test(s))return next(`${s}.ts`,c);throw e}}});
const {updateConfigs}=await import('../src/admin-system.ts');
const db=new DatabaseSync(':memory:');
const dir=new URL('../../../deploy/cloudflare/domestic-migrations/',import.meta.url);
const files=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
for(const file of files.filter(f=>!f.startsWith('0022_')))db.exec(readFileSync(new URL(file,dir),'utf8'));
assert(!db.prepare('PRAGMA table_info(operation_logs)').all().some(c=>c.name==='ip_address'));
db.exec("INSERT INTO operation_logs(id,action,created_at) VALUES('existing','UPDATE',1)");
db.exec(readFileSync(new URL('0022_operation_log_ip.sql',dir),'utf8'));
assert.equal(db.prepare("SELECT count(*) AS n FROM operation_logs WHERE id='existing'").get().n,1);
const DB={prepare(sql){let args=[];return{bind(...v){args=v;return this},async first(){return db.prepare(sql).get(...args)||null},async all(){return{results:db.prepare(sql).all(...args)}},async run(){const r=db.prepare(sql).run(...args);return{meta:{changes:Number(r.changes)}}}}},async batch(stmts){db.exec('BEGIN');try{for(const s of stmts)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}};
const payload={configs:[{config_key:'default_color_scheme',config_value:'emerald',config_group:'site'}]};
const context=()=>({env:{DB},user:{id:'test-admin',username:'test-admin',role:'ADMIN'},request:new Request('https://aitown.shop/api/admin/site-config',{method:'PUT',headers:{'content-type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify(payload)})});
const response=await updateConfigs(context());
assert.equal(response.status,200);
assert.equal(db.prepare("SELECT config_value FROM site_configs WHERE config_key='default_color_scheme'").get().config_value,'emerald');
assert.equal(db.prepare("SELECT ip_address FROM operation_logs WHERE target_type='SITE_CONFIG'").get().ip_address,'192.0.2.1');
assert.equal((await updateConfigs({...context(),user:null})).status,403);
console.log('PASS domestic upgrade preserves audit records; real theme save and audit succeed; unauthorized save rejected');
// Exercise dynamic filters and audit-writing handlers against the deployment schema.
globalThis.fetch=()=>{throw Error('Network forbidden in domestic schema smoke test')};
const system=await import('../src/admin-system.ts');
const catalog=await import('../src/admin-catalog.ts');
const publicApi=await import('../src/public.ts');
const security=await import('../src/admin-security.ts');
const cart=await import('../src/cart.ts');
const user={id:'smoke-owner',username:'smoke-owner',role:'ADMIN',is_super_admin:1};
db.prepare("INSERT INTO users(id,username,email,password_hash,password_salt,role,is_super_admin,created_at,updated_at) VALUES(?,?,?,'mock','mock','ADMIN',1,1,1)").run(user.id,user.username,'smoke@example.test');
function ctx(path='/',method='GET',data={},params={}){
 const url=new URL(path,'https://aitown.shop');
 return{env:{DB,JWT_SECRET:'j'.repeat(64),INVENTORY_SECRET:'i'.repeat(64)},user,sessionToken:'smoke-session',url,params,request:new Request(url,{method,headers:{'content-type':'application/json','CF-Connecting-IP':'192.0.2.1'},...(method==='GET'?{}:{body:JSON.stringify(data)})})};
}
let checks=0;
async function ok(handler,c,expected=200){const r=await handler(c);assert.equal(r.status,expected,`${handler.name}: ${await r.clone().text()}`);checks++;return(await r.json()).data;}
const category=await ok(catalog.createCategory,ctx('/','POST',{name:'Local category'}),201);
await ok(catalog.updateCategory,ctx('/','PUT',{name:'Renamed category'},{id:category.id}));
const product=await ok(catalog.createProduct,ctx('/','POST',{title:'Local product',base_price:12.34,currency:'CNY',category_id:category.id,delivery_type:'LOCAL',attributes:[{key:'region',value:'CN'}]}),201);
await ok(catalog.updateProduct,ctx('/','PUT',{title:'Updated product',base_price:15.5},{id:product.id}));
for(const [handler,path] of [
 [system.dashboard,'/'],[system.salesTrend,'/?period=7'],[system.users,'/?keyword=smoke'],
 [system.adminOrders,'/?status=PENDING&keyword=test&payment_method=usdt_trc20&order_type=DIRECT&is_risk_flagged=1'],
 [system.logs,'/?action=UPDATE&target_type=CATEGORY'],[system.txReviews,'/?status=PENDING'],
 [system.flagged,'/'],[system.siteConfigs,'/'],[system.riskConfig,'/'],[system.listPayments,'/'],
 [publicApi.categories,'/'],[publicApi.siteConfig,'/'],[publicApi.paymentChannels,'/'],
 [security.mfaStatus,'/'],[security.listSessions,'/'],[cart.getCart,'/'],[cart.points,'/']
])await ok(handler,ctx(path));
await ok(publicApi.productList,ctx(`/?category_id=${category.id}&keyword=Updated&attribute_key=region&attribute_value=CN`));
await ok(c=>publicApi.productList(c,true),ctx('/?is_enabled=1'));
await ok(publicApi.productDetail,ctx('/','GET',{}, {id:product.id}));
await ok(system.updateRisk,ctx('/','PUT',{device_rate_limit_enabled:true,device_order_limit_per_hour:20}));
await ok(system.maintenance,ctx('/','POST',{enabled:false}));
await ok(security.revokeOtherSessions,ctx('/','POST'));
await ok(cart.addCart,ctx('/','POST',{product_id:product.id,quantity:2}));
await ok(cart.getCart,ctx('/'));
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
console.log(`PASS ${checks} domestic handler calls: catalog, dynamic search, settings, risk, audit, sessions, cart and points; network forbidden`);
