import fs from 'node:fs/promises';
const id=process.argv[2];
if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id||''))throw Error('Usage: node scripts/configure-d1.mjs DATABASE_UUID');
const config=JSON.parse(await fs.readFile('wrangler.jsonc','utf8'));
config.d1_databases=[{binding:'DB',database_name:'faux-show-orders',database_id:id,migrations_dir:'migrations'}];
await fs.writeFile('wrangler.jsonc',JSON.stringify(config,null,2)+'\n');
console.log('D1 configured. Run: npx wrangler d1 migrations apply faux-show-orders --remote');
