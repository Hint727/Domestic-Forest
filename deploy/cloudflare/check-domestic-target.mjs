import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = fileURLToPath(new URL('../../', import.meta.url));
const read = p => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'));
const api = read('apps/worker/wrangler.jsonc'), web = read('apps/web/wrangler.jsonc');
const assert = (v, message) => { if (!v) throw Error(message); };
const remote = execFileSync('git', ['remote','get-url','origin'], {cwd:root,encoding:'utf8'}).trim();
// actions/checkout can omit the optional .git suffix.
assert(/^(?:https:\/\/github\.com\/|git@github\.com:)Hint727\/Domestic-Forest(?:\.git)?$/i.test(remote), 'Remote must be Hint727/Domestic-Forest');
if (process.env.GITHUB_ACTIONS === 'true') {
  assert(process.env.GITHUB_REPOSITORY?.toLowerCase() === 'hint727/domestic-forest', 'Actions must run in Hint727/Domestic-Forest');
}
assert(api.name === 'domestic-forest-api' && web.name === 'domestic-forest-web', 'Wrong Worker names');
assert(api.d1_databases[0].database_name === 'domestic-forest-db', 'Wrong D1 name');
assert(api.d1_databases[0].migrations_dir.endsWith('/domestic-migrations'), 'Wrong migration directory');
assert(web.services[0].service === api.name, 'Wrong service binding');
assert(api.workers_dev === false && api.preview_urls === false && !api.routes?.length, 'API must use internal service bindings only');
assert(web.routes.some(r => r.pattern === 'aitown.shop' && r.custom_domain), 'Wrong domain');
if (process.argv.includes('--remote')) {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || api.account_id;
  const database = process.env.CLOUDFLARE_D1_DATABASE_ID || api.d1_databases[0].database_id;
  assert(/^[a-f0-9]{32}$/i.test(account), 'Configure verified domestic Account ID');
  assert(/^[a-f0-9-]{36}$/i.test(database) && database !== '70845ce6-9b7f-4e96-bd2f-e82e1fb544b6', 'Configure NEW domestic D1 ID');
  assert((process.env.FOREST_WEB_URL || api.vars.CORS_ALLOWED_ORIGIN) === 'https://aitown.shop', 'Wrong storefront origin');
}
console.log('Domestic target checks passed; account ownership still requires Cloudflare verification.');
