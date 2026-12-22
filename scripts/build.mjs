import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseCatalogue} from '../catalogue.mjs';
const shared=await fs.readFile('catalogue.mjs','utf8');
const html=await fs.readFile('public/index.html','utf8');
const csv=await fs.readFile('catalogue.csv','utf8');
// Validate before producing deployable output; a bad CSV must never reach the storefront.
const catalogue=parseCatalogue(csv);
for(const warning of catalogue.warnings)console.warn(warning);
const bundledPython='/Users/benparker/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3';
if(!process.env.SKIP_IMAGE_OPTIMIZATION)execFileSync(process.env.IMAGE_PYTHON||(existsSync(bundledPython)?bundledPython:'python3'),['scripts/prepare-images.py'],{stdio:'inherit'});
const imageManifest=JSON.parse(await fs.readFile('public/images/manifest.json','utf8')),imageFiles={};
const displayProducts=catalogue.products;
for(const images of Object.values(imageManifest))for(const e of [images.cover,...images.gallery].filter(Boolean)){
 if(!imageFiles[e.url]){const bytes=await fs.readFile(e.path);imageFiles[e.url]={base64:bytes.toString('base64')};}
}
for(const p of displayProducts){const images=imageManifest[p.imageFolder];p.images=images?images.gallery.map(e=>e.url):[];p.cover=images?.cover?.url||p.images[0]||null;}
const revision=createHash('sha256').update(csv+JSON.stringify(imageManifest)).digest('hex');
const worker=await fs.readFile('worker/index.js','utf8');
const playlist=JSON.parse(await fs.readFile('public/audio/playlist.json','utf8'));
if(!Array.isArray(playlist)||!playlist.length)throw Error('Add at least one track to public/audio/playlist.json.');
const audioFiles={},audioTracks={};
for(const track of playlist){
 if(!track.title||!/^[a-z0-9_-]+\.mp3$/i.test(track.file))throw Error('Each track needs a title and a simple .mp3 filename.');
 const bytes=await fs.readFile('public/audio/'+track.file),hash=createHash('sha256').update(bytes).digest('hex');
 track.url='/audio/'+track.file.replace('.mp3','-'+hash.slice(0,12)+'.mp3');
 audioTracks[track.url]={file:track.file,size:bytes.length,sha256:hash};
}
const core=await fs.readFile('public/player.mjs','utf8'),ui=await fs.readFile('public/music.js','utf8');
const musicJS='const MUSIC_PLAYLIST='+JSON.stringify(playlist.map(t=>({title:t.title,url:t.url})))+';\n'+core.replace(/^export /gm,'')+'\n'+ui;
const font=await fs.readFile('public/fonts/hand-typewriter-2.ttf');
const logo=await fs.readFile('public/brand/cursive-logo.png');
const intro=await fs.readFile('public/brand/intro.gif');
const constants={INTRO_BASE64:intro.toString('base64'),LOGO_BASE64:logo.toString('base64'),FONT_BASE64:font.toString('base64'),DISPLAY_PRODUCTS:displayProducts,IMAGE_FILES:imageFiles,MUSIC_JS:musicJS,AUDIO_FILES:audioFiles,AUDIO_TRACKS:audioTracks,HTML:html,CATALOGUE_CSV:csv,CATALOGUE_REVISION:revision,CATALOGUE_UPDATED_AT:new Date().toISOString()};
await fs.rm('dist',{recursive:true,force:true});await fs.mkdir('dist/server',{recursive:true});await fs.mkdir('dist/.openai',{recursive:true});
await fs.writeFile('dist/server/index.js',shared.replace(/^export /gm,'')+'\n'+Object.entries(constants).map(([key,value])=>'const '+key+'='+JSON.stringify(value)+';').join('\n')+'\n'+worker);
// ChatGPT hosting metadata is optional for external deployments such as Cloudflare.
if(existsSync('.openai/hosting.json'))await fs.copyFile('.openai/hosting.json','dist/.openai/hosting.json');
console.log('Built '+catalogue.products.length+' products from catalogue.csv ('+revision.slice(0,12)+')');
