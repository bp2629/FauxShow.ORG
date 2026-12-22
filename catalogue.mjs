export const SIZE_SETS={regular:['xs','s','m','l','xl'],jean:['28','29','30','31','32','33','34']};
export function readCSV(text){
 text=text.replace(/^\uFEFF/,'');
 const first=text.split(/\r?\n/)[0];
 const delimiter=[',',';','\t'].sort((a,b)=>first.split(b).length-first.split(a).length)[0];
 let rows=[],row=[],cell='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){
  let c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}
  if(c==='"'&&!cell&&!closed){quoted=true;continue}
  if(c===delimiter||c==='\n'||c==='\r'){row.push(cell.trim());cell='';closed=false;if(c!==delimiter){if(row.some(Boolean))rows.push(row);row=[];if(c==='\r'&&text[i+1]==='\n')i++}continue}
  if(closed&&!/\s/.test(c))throw Error('Unexpected text after a quoted CSV field.');
  cell+=c;
 }
 if(quoted)throw Error('The CSV contains an unclosed quotation mark.');
 row.push(cell.trim());if(row.some(Boolean))rows.push(row);return rows;
}
const unquote=s=>s.trim().replace(/^[‘’'“”"](.*)[‘’'“”"]$/u,'$1').trim();
export function parseCatalogue(text){
 const rows=readCSV(text);if(rows.length<2)throw Error('The CSV needs a header row and at least one product.');
 const headers=rows.shift().map(x=>x.toLowerCase().trim());
 for(const h of ['name','type','size breakdown','description'])if(!headers.includes(h))throw Error('Missing column: '+h);
 const warnings=[],ids=new Set();
 const products=rows.map((row,i)=>{
  if(row.length>headers.length)throw Error('Row '+(i+2)+': too many columns. Put comma-separated size lists inside quotes.');
  const get=h=>row[headers.indexOf(h)]?.trim()||'';
  const name=get('name');if(!name)throw Error('Row '+(i+2)+': Name is required.');
  const rawType=get('type').toLowerCase(),type=rawType==='jeans'?'jean':rawType;
  if(!SIZE_SETS[type])throw Error(name+': Type must be Regular or Jean.');
  const id=get('id')||name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  if(!id||id.length>100||!/^[a-z0-9_-]+$/i.test(id)||ids.has(id))throw Error(name+': use a unique ID (letters, numbers, hyphens).');ids.add(id);
  const sizes=[...SIZE_SETS[type],...(type==='regular'&&/\bxxl\b/i.test(get('size breakdown'))?['xxl']:[])],stock=Object.fromEntries(sizes.map(s=>[s,0]));
  for(const entry of get('size breakdown').split(/[,;\n]/).map(s=>s.trim().toLowerCase()).filter(Boolean)){
   const m=entry.match(/^(xs|s|m|l|xl|xxl|\d+)\s*(?:(?:x|:|=|×)\s*(\d+))?$/i);
   if(!m||!sizes.includes(m[1]))throw Error(name+': invalid size in Size Breakdown: '+entry);
   const qty=m[2]===undefined?1:Number(m[2]);if(!Number.isSafeInteger(qty)||qty>100000)throw Error(name+': invalid stock count.');stock[m[1]]+=qty;
  }
  const total=Object.values(stock).reduce((a,b)=>a+b,0),quantity=get('quantity');
  if(quantity!==''&&(!Number.isFinite(Number(quantity))||Number(quantity)<0))throw Error(name+': Quantity must be a nonnegative number.');
  if(quantity!==''&&Number(quantity)!==total)warnings.push(name+': Quantity is '+quantity+' but Size Breakdown contains '+total+' units. Size Breakdown is used.');
  const optionName=get('other option name'),options=get('other options').split(/[,;\n]/).map(unquote).filter(Boolean);
  if(Boolean(optionName)!==Boolean(options.length))throw Error(name+': fill both Other Option Name and Other Options, or leave both blank.');
  if(new Set(options.map(o=>o.toLowerCase())).size!==options.length)throw Error(name+': duplicate option values.');
  let variantStock=null;
  const breakdown=get('other options breakdown');
  if(breakdown){
   if(!options.length)throw Error(name+': Other Options Breakdown needs named options.');
   variantStock=Object.fromEntries(sizes.map(size=>[size,Object.fromEntries(options.map(o=>[o,0]))]));
   for(const entry of breakdown.split(/[,;\n]/).map(s=>s.trim()).filter(Boolean)){
    const m=entry.match(/^(xs|xl|xxl|s|m|l|\d+)\s*-\s*(.+)$/i);
    if(!m||!sizes.includes(m[1].toLowerCase()))throw Error(name+': invalid option breakdown entry: '+entry);
    const option=options.find(o=>o.toLowerCase()===unquote(m[2]).toLowerCase());
    if(!option)throw Error(name+': unknown option in breakdown: '+m[2]);
    variantStock[m[1].toLowerCase()][option]++;
   }
   for(const size of sizes)if(Object.values(variantStock[size]).reduce((a,b)=>a+b,0)!==stock[size])throw Error(name+': Other Options Breakdown does not match Size Breakdown for '+size+'.');
  }
  const rawPrice=get('price').replace(/^\$/,'');let price=null;
  if(rawPrice){price=Number(rawPrice);if(!Number.isFinite(price)||price<0||Math.abs(Math.round(price*100)-price*100)>0.000001)throw Error(name+': Price must be a nonnegative amount with up to two decimal places.');}
  return {id,name,type,imageFolder:get('image folder')||id,description:get('description'),sizes,stock,total,optionName,options,variantStock,price};
 });
 if(products.length>1000)throw Error('Please import at most 1,000 products.');
 return {products,warnings};
}
