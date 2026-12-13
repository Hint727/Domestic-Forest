// Runs only during deployment. Never initializes policy from a public request.
import { registerHooks } from 'node:module';
import { spawnSync } from 'node:child_process';
import { randomBytes, createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(error){if(specifier.startsWith('.')&&!/\.[a-z]+$/.test(specifier))return next(`${specifier}.ts`,context);throw error}}});
const {defaultPurchasePolicy}=await import('../../apps/worker/src/purchase-safety.ts');
const sign=(key,payload)=>createHmac('sha256',key).update(`purchase-policy-v1:${payload}`).digest('base64');
export function preparePolicy(row,names,env,generate=()=>randomBytes(48).toString('base64url')) {
  if(!row)throw new Error('Procurement migration is missing.');
  const existing=names.some(s=>s.name==='PURCHASE_AUTH_SECRET');
  let key=env.PURCHASE_AUTH_SECRET;
  const validate=()=>{if(!key||key.length<48||[env.JWT_SECRET,env.INVENTORY_SECRET,env.HSTORA_API_SECRET,env.ELLAIX_APP_KEY].includes(key))throw new Error('Invalid independent procurement key. Existing configuration was not changed.');};
  if(row.signature){
    if(key){validate();if(sign(key,row.config_json)!==row.signature)throw new Error('Key does not match the existing procurement configuration. Refusing to rotate it.');}
    else if(!existing)throw new Error('Existing procurement key is missing. Restore it rather than replacing it.');
    return {key,initialize:false,upload:Boolean(key),payload:null,signature:null};
  }
  if(row.config_json!=='{}'||row.tripped_at!==null)throw new Error('Existing procurement configuration needs review; refusing to overwrite it.');
  if(!key){if(existing)throw new Error('Supply the existing procurement key once to finish initial configuration. It will not be rotated.');key=generate();}
  validate();
  const payload=JSON.stringify({...defaultPurchasePolicy,enabled:true});
  return {key,initialize:true,upload:true,payload,signature:sign(key,payload)};
}
function cli(args,input){
  const result=spawnSync('pnpm',['wrangler',...args,'--config','wrangler.ci.jsonc'],{input,encoding:'utf8',env:process.env});
  if(result.status!==0)throw new Error(`Cloudflare ${args[0]} step failed. No procurement request was made.`);
  return result.stdout;
}
export function main(){
  const records=JSON.parse(cli(['d1','execute','domestic-forest-db','--remote','--json','--command','SELECT config_json,signature,tripped_at FROM purchase_control WHERE id=1']));
  const row=records.flatMap(r=>r.results||[])[0];
  const names=JSON.parse(cli(['secret','list']));
  const plan=preparePolicy(row,names,process.env);
  if(plan.key)console.log(`::add-mask::${plan.key}`);
  if(plan.upload)cli(['secret','bulk'],JSON.stringify({PURCHASE_AUTH_SECRET:plan.key}));
  if(plan.initialize){
    const quote=value=>"'"+value.replaceAll("'","''")+"'";
    const directory=mkdtempSync(join(tmpdir(),'forest-procurement-'));
    try{
      const file=join(directory,'initialize.sql');
      writeFileSync(file,`UPDATE purchase_control SET config_json=${quote(plan.payload)},signature=${quote(plan.signature)},updated_at=unixepoch() WHERE id=1 AND config_json='{}' AND signature IS NULL AND tripped_at IS NULL;`,{mode:0o600});
      cli(['d1','execute','domestic-forest-db','--remote','--file',file]);
    }finally{rmSync(directory,{recursive:true,force:true});}
  }
  console.log(plan.initialize?'Procurement protection initialized; automatic procurement enabled.':'Existing procurement settings and signing key preserved.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
