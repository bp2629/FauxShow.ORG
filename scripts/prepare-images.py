from pathlib import Path
from PIL import Image, ImageOps
import hashlib,json,re
root=Path('public/images');out=Path('.site-cache/images');out.mkdir(parents=True,exist_ok=True)
previous=json.loads((root/'manifest.json').read_text()) if (root/'manifest.json').exists() else {}
manifest={}
for folder in sorted(p for p in root.iterdir() if p.is_dir()):
 files=sorted([p for p in folder.iterdir() if p.suffix.lower() in ['.png','.jpg','.jpeg','.webp']],key=lambda p:[int(x) if x.isdigit() else x.lower() for x in re.split('(\\d+)',p.name)])
 if not files:
  if folder.name in previous:
   manifest[folder.name]=previous[folder.name]
   if manifest[folder.name]['gallery']: manifest[folder.name]['cover']=manifest[folder.name]['gallery'][0]
  continue
 entries=[]
 for f in files:
  key=hashlib.sha256(f.read_bytes()+b'webp-1400-82-v1').hexdigest()[:20];target=out/(key+'.webp')
  if target.exists() and target.stat().st_size==0: target.unlink()
  if not target.exists():
   with Image.open(f) as im:
    im=ImageOps.exif_transpose(im);im.thumbnail((1400,1750));temp=target.with_suffix('.tmp');im.save(temp,'WEBP',quality=82,method=2);temp.replace(target)
  key=hashlib.sha256(target.read_bytes()).hexdigest()[:20]
  delivered=folder/'.web'/(key+'.webp');delivered.parent.mkdir(exist_ok=True)
  if not delivered.exists() or delivered.stat().st_size==0: delivered.write_bytes(target.read_bytes())
  entries.append({'name':f.name,'path':str(delivered),'url':'/images/'+folder.name+'/'+key+'.webp'})
 cover=next((e for e in entries if Path(e['name']).stem.lower()=='cover'),None)
 gallery=[e for e in entries if e is not cover]
 if not gallery and cover:gallery=[cover]
 manifest[folder.name]={'cover':gallery[0] if gallery else None,'gallery':gallery}
Path('.site-cache/images.json').write_text(json.dumps(manifest))
(root/'manifest.json').write_text(json.dumps(manifest,indent=2))
print('Prepared',sum(len(v['gallery']) for v in manifest.values()),'gallery images')
