import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
execFileSync(process.execPath,['scripts/build.mjs'],{env:{...process.env,SKIP_IMAGE_OPTIMIZATION:'1'},stdio:'inherit'});
const root='.cloudflare-build',assets=root+'/assets';
await fs.rm(root,{recursive:true,force:true});await fs.mkdir(assets,{recursive:true});
async function copy(source,url){const target=assets+url;await fs.mkdir(path.dirname(target),{recursive:true});await fs.copyFile(source,target);}
const manifest=JSON.parse(await fs.readFile('public/images/manifest.json','utf8'));
for(const group of Object.values(manifest))for(const e of [group.cover,...group.gallery].filter(Boolean))await copy(e.path,e.url);
for(const t of JSON.parse(await fs.readFile('public/audio/playlist.json','utf8'))){const bytes=await fs.readFile('public/audio/'+t.file),hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);await copy('public/audio/'+t.file,'/audio/'+t.file.replace('.mp3','-'+hash+'.mp3'));}
for(const name of ['cursive-logo.png','intro.gif','evendotpattern.png'])await copy('public/brand/'+name,'/brand/'+name);
await copy('public/fonts/hand-typewriter-2.ttf','/fonts/hand-typewriter-2.ttf');
let source=await fs.readFile('dist/server/index.js','utf8');
const jsLine=source.split('\n').find(l=>l.startsWith('const MUSIC_JS='));await fs.writeFile(assets+'/music.js',JSON.parse(jsLine.slice('const MUSIC_JS='.length,-1)));
for(const key of ['IMAGE_FILES','AUDIO_FILES'])source=source.replace(new RegExp('^const '+key+'=.*;$','m'),'const '+key+'={};');
for(const key of ['INTRO_BASE64','LOGO_BASE64','FONT_BASE64','MUSIC_JS'])source=source.replace(new RegExp('^const '+key+'=.*;$','m'),'const '+key+'="";');
source=source.replace('export default {async fetch','const storefront={async fetch');
source="import {commerce} from '../worker/commerce.mjs';\n"+source;
source+='\nexport default {async scheduled(event,env,ctx){ctx.waitUntil(commerce.scheduled(env));},async fetch(request,env,ctx){const p=new URL(request.url).pathname;const checkoutResponse=await commerce.fetch(request,env,DISPLAY_PRODUCTS,CATALOGUE_REVISION,CATALOGUE_UPDATED_AT);if(checkoutResponse)return checkoutResponse;if(p.startsWith("/api/music-upload/"))return new Response("Not found",{status:404});if(["/audio/","/images/","/brand/","/fonts/"].some(prefix=>p.startsWith(prefix))||p==="/music.js")return env.ASSETS.fetch(request);return storefront.fetch(request,env,ctx);}};\n';
await fs.writeFile(root+'/worker.js',source);console.log('Cloudflare deployment prepared; Worker size: '+Buffer.byteLength(source)+' bytes');
