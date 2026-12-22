const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
// catalogue.csv is bundled at build time. Stored uploads never override source files.
const catalogue=parseCatalogue(CATALOGUE_CSV);
async function serveStoredAudio(request,env,path){
 const key='music/'+path.slice('/audio/'.length),meta=await env.BUCKET.head(key);
 if(!meta)return new Response('Track not found',{status:404});
 const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Cache-Control':'public,max-age=31536000,immutable','ETag':meta.httpEtag};
 if(request.headers.get('If-None-Match')===meta.httpEtag)return new Response(null,{status:304,headers});
 let start=0,end=meta.size-1,status=200;const range=request.headers.get('Range');
 if(range&&(!request.headers.get('If-Range')||request.headers.get('If-Range')===meta.httpEtag)){
  const m=range.match(/^bytes=(\d*)-(\d*)$/);
  if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+meta.size}});
  if(!m[1]){if(!Number(m[2]))return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+meta.size}});start=Math.max(0,meta.size-Number(m[2]));}else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
  if(start>=meta.size||start>end)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+meta.size}});
  status=206;headers['Content-Range']='bytes '+start+'-'+end+'/'+meta.size;
 }
 headers['Content-Length']=String(end-start+1);
 if(request.method==='HEAD')return new Response(null,{status,headers});
 const object=await env.BUCKET.get(key,status===206?{range:{offset:start,length:end-start+1}}:undefined);
 return new Response(object.body,{status,headers});
}
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path==='/brand/intro.gif')return new Response(Uint8Array.from(atob(INTRO_BASE64),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/gif','Cache-Control':'public,max-age=86400'}});
 if(path.startsWith('/api/music-upload/')&&request.method==='PUT'){
  if(!env.MUSIC_UPLOAD_KEY||request.headers.get('X-Music-Upload-Key')!==env.MUSIC_UPLOAD_KEY)return new Response('Forbidden',{status:403});
  const audioPath='/audio/'+path.slice('/api/music-upload/'.length),track=AUDIO_TRACKS[audioPath];
  if(!track)return new Response('Unknown track',{status:404});
  if(Number(request.headers.get('Content-Length'))!==track.size)return new Response('Wrong size',{status:400});
  const saved=await env.BUCKET.put('music/'+audioPath.slice(7),request.body,{httpMetadata:{contentType:'audio/mpeg'}});
  return json({size:saved.size});
 }

 if(path==='/brand/cursive-logo.png')return new Response(Uint8Array.from(atob(LOGO_BASE64),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':'public,max-age=86400'}});
 if(path==='/fonts/hand-typewriter-2.ttf')return new Response(Uint8Array.from(atob(FONT_BASE64),c=>c.charCodeAt(0)),{headers:{'Content-Type':'font/ttf','Cache-Control':'public,max-age=86400'}});
 if(path.startsWith('/images/')){const file=IMAGE_FILES[path];return file?new Response(request.method==='HEAD'?null:Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/webp','Cache-Control':'public,max-age=31536000,immutable'}}):new Response('Not found',{status:404});}
 if(path==='/music.js')return new Response(MUSIC_JS,{headers:{'Content-Type':'text/javascript;charset=utf-8','Cache-Control':'no-cache'}});
 if(path.startsWith('/audio/'))return AUDIO_TRACKS[path]&&['GET','HEAD'].includes(request.method)?serveStoredAudio(request,env,path):new Response('Not found',{status:404});
 if(path==='/api/catalogue'&&request.method==='GET')return json({products:DISPLAY_PRODUCTS,revision:CATALOGUE_REVISION,updatedAt:CATALOGUE_UPDATED_AT});
 if(path.startsWith('/api/'))return json({error:'Not found'},404);
 return new Response(HTML,{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
}};
