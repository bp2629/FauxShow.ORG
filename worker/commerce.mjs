import Stripe from 'stripe';

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const now=()=>Math.floor(Date.now()/1000);
class CheckoutError extends Error {constructor(message,status=400){super(message);this.status=status;}}
const stripeClient=env=>new Stripe(env.STRIPE_SECRET_KEY,{httpClient:Stripe.createFetchHttpClient(),maxNetworkRetries:2,timeout:15000});
export function checkoutSetupIssues(env){
  const issues=[],mode=env.CHECKOUT_MODE||'test';
  if(!env.DB)issues.push('DB binding is missing');
  if(!env.STRIPE_SECRET_KEY)issues.push('STRIPE_SECRET_KEY is missing');
  else if(!new RegExp('^(sk|rk)_'+mode+'_').test(env.STRIPE_SECRET_KEY))issues.push('STRIPE_SECRET_KEY does not match checkout mode');
  if(!env.STRIPE_WEBHOOK_SECRET)issues.push('STRIPE_WEBHOOK_SECRET is missing');
  try{if(new URL(env.STORE_URL).protocol!=='https:')throw Error();}catch{issues.push('STORE_URL must be a valid HTTPS address');}
  if(!['test','live'].includes(mode))issues.push('CHECKOUT_MODE must be test or live');
  if((env.STORE_CURRENCY||'usd').toLowerCase()!=='usd')issues.push('STORE_CURRENCY must be usd');
  if(env.SHIPPING_CENTS===undefined||!Number.isSafeInteger(Number(env.SHIPPING_CENTS))||Number(env.SHIPPING_CENTS)<0)issues.push('SHIPPING_CENTS must be a nonnegative integer');
  if(env.STRIPE_AUTOMATIC_TAX==='true'&&!/^txcd_[0-9]{8}$/.test(env.PRODUCT_TAX_CODE||''))issues.push('PRODUCT_TAX_CODE must be configured before automatic tax is enabled');
  if(mode==='live'&&env.TAX_SETUP_CONFIRMED!=='true')issues.push('Live tax setup has not been confirmed');
  return issues;
}
function settings(env){
  const mode=env.CHECKOUT_MODE||'test',currency=(env.STORE_CURRENCY||'usd').toLowerCase();
  let origin;try{origin=new URL(env.STORE_URL).origin;}catch{return null;}
  if(mode==='live'&&env.TAX_SETUP_CONFIRMED!=='true')return null;
  if(env.STRIPE_AUTOMATIC_TAX==='true'&&!/^txcd_[0-9]{8}$/.test(env.PRODUCT_TAX_CODE||''))return null;
  if(!env.DB||!env.STRIPE_WEBHOOK_SECRET||!new RegExp('^(sk|rk)_'+mode+'_').test(env.STRIPE_SECRET_KEY||'')||!['test','live'].includes(mode)||currency!=='usd'||!/^https:\/\//.test(origin))return null;
  const shipping=Number(env.SHIPPING_CENTS);
  if(env.SHIPPING_CENTS===undefined||!Number.isSafeInteger(shipping)||shipping<0)return null;
  let alternateOrigin;try{alternateOrigin=new URL(env.STORE_ALTERNATE_ORIGIN).origin;}catch{}
  return {mode,currency,origin,alternateOrigin,shipping,taxCode:env.PRODUCT_TAX_CODE||null,automaticTax:env.STRIPE_AUTOMATIC_TAX==='true'};
}
export function validateCart(cart,products){
  if(!Array.isArray(cart)||!cart.length||cart.length>30)throw new CheckoutError('Your cart must contain between 1 and 30 selections.');
  const grouped=new Map();
  for(const item of cart){
    const p=products.find(p=>p.id===item?.id),option=item?.option||'';
    if(!p||!p.sizes.includes(item.size)||!Number.isSafeInteger(item.qty)||item.qty<1||item.qty>100||(p.options.length?!p.options.includes(option):option!==''))throw new CheckoutError('A cart selection is invalid. Refresh your cart and try again.');
    if(p.price===null||!Number.isSafeInteger(Math.round(p.price*100))||p.price<=0)throw new CheckoutError(p.name+' is not available for checkout.');
    const key=JSON.stringify([p.id,item.size,option]),existing=grouped.get(key);
    if(existing)existing.qty+=item.qty;
    else grouped.set(key,{id:p.id,name:p.name,size:item.size,option,optionName:p.optionName,qty:item.qty,unitAmount:Math.round(p.price*100),sizeLimit:p.stock[item.size],variantLimit:p.variantStock?p.variantStock[item.size][option]:null});
  }
  const result=[...grouped.values()].sort((a,b)=>JSON.stringify([a.id,a.size,a.option]).localeCompare(JSON.stringify([b.id,b.size,b.option])));
  for(const item of result){
    const total=result.filter(i=>i.id===item.id&&i.size===item.size).reduce((sum,i)=>sum+i.qty,0);
    if(total>item.sizeLimit||(item.variantLimit!==null&&item.qty>item.variantLimit))throw new CheckoutError(item.name+' is no longer available in that quantity.',409);
  }
  return result;
}
// Hosted Checkout uses Stripe's supported typography and shape controls.
const CHECKOUT_BRANDING={display_name:'Faux Show',background_color:'#FEFBE6',button_color:'#111111',border_style:'rectangular',font_family:'inconsolata'};
function checkoutParams(id,items,config,expires){
  return {mode:'payment',allowed_payment_method_types:['card'],branding_settings:{...CHECKOUT_BRANDING,logo:{type:'url',url:config.origin+'/brand/cursive-logo.png'}},client_reference_id:id,metadata:{order_id:id,store:'fauxshow'},
    line_items:items.map(i=>({quantity:i.qty,price_data:{currency:config.currency,tax_behavior:'exclusive',unit_amount:i.unitAmount,product_data:{...(config.taxCode?{tax_code:config.taxCode}:{}),name:i.name,description:'Size: '+i.size+(i.option?' | '+i.optionName+': '+i.option:''),metadata:{product_id:i.id,size:i.size,option:i.option}}}})),
    shipping_address_collection:{allowed_countries:['US']},shipping_options:[{shipping_rate_data:{display_name:config.shipping===0?'Free US shipping':'US shipping',type:'fixed_amount',fixed_amount:{amount:config.shipping,currency:config.currency}}}],
    custom_text:{submit:{message:'Orders prepared in 1–2 business days. Returns are not currently accepted. [Shipping]('+config.origin+'/#shipping) · [Returns]('+config.origin+'/#returns) · [Privacy]('+config.origin+'/#privacy)'}},
    automatic_tax:{enabled:config.automaticTax},billing_address_collection:'required',expires_at:expires,
    success_url:config.origin+'/?checkout=success#order/'+id,cancel_url:config.origin+'/?checkout=cancel&order='+id+'#cart'};
}
async function readBody(request){
  if(!request.headers.get('Content-Type')?.includes('application/json'))throw new CheckoutError('Expected JSON.',415);
  const text=await request.text();if(text.length>16000)throw new CheckoutError('Cart is too large.',413);
  try{return JSON.parse(text);}catch{throw new CheckoutError('Invalid cart data.');}
}
function sameOrigin(request,config){const origin=request.headers.get('Origin');if(origin!==config.origin&&(!config.alternateOrigin||origin!==config.alternateOrigin))throw new CheckoutError('Please check out from '+config.origin+'.',403);config.origin=origin;}
const findOrder=(db,id)=>db.prepare('SELECT * FROM orders WHERE id=?').bind(id).first();
async function attachSession(db,order,session){
  await db.prepare("UPDATE orders SET session_id=?,checkout_url=?,state=CASE WHEN state='creating' THEN 'pending' ELSE state END WHERE id=? AND (session_id IS NULL OR session_id=?)").bind(session.id,session.url,order.id,session.id).run();
}
async function recordSession(db,order,session){
  if(session.client_reference_id!==order.id||session.metadata?.order_id!==order.id||session.livemode!==(order.mode==='live')||(order.session_id&&order.session_id!==session.id))throw Error('Order/session mismatch');
  if(session.status==='complete'&&session.payment_status==='paid'){
    if(session.amount_subtotal!==order.subtotal||session.currency!==order.currency)throw Error('Order amount mismatch');
    await db.prepare("UPDATE orders SET state='paid',session_id=?,paid_at=COALESCE(paid_at,?) WHERE id=? AND state IN ('creating','pending','paid')").bind(session.id,now(),order.id).run();
  }else if(session.status==='expired'){
    await db.prepare("UPDATE orders SET state='expired',session_id=? WHERE id=? AND state IN ('creating','pending')").bind(session.id,order.id).run();
  }
}
async function createSession(stripe,db,order){
  try{
    const session=await stripe.checkout.sessions.create(JSON.parse(order.params),{idempotencyKey:'fauxshow-'+order.mode+'-'+order.id});
    await attachSession(db,order,session);
    await recordSession(db,order,session);
    return session;
  }catch(error){
    // Only a definitive rejection can release stock. A network timeout may still have created a Session.
    if(['StripeInvalidRequestError','StripeAuthenticationError','StripePermissionError'].includes(error.type))await db.prepare("UPDATE orders SET state='failed' WHERE id=? AND state='creating'").bind(order.id).run();
    throw error;
  }
}
async function inventory(db,mode,products){
  const {results}=await db.prepare("SELECT i.product_id,i.size,i.option,SUM(i.quantity) quantity FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.mode=? AND o.state IN ('creating','pending','paid') GROUP BY i.product_id,i.size,i.option").bind(mode).all();
  return products.map(p=>{
    const copy=structuredClone(p),rows=results.filter(r=>r.product_id===p.id);
    for(const size of p.sizes){
      copy.stock[size]=Math.max(0,p.stock[size]-rows.filter(r=>r.size===size).reduce((sum,r)=>sum+r.quantity,0));
      if(copy.variantStock)for(const option of p.options)copy.variantStock[size][option]=Math.max(0,p.variantStock[size][option]-rows.filter(r=>r.size===size&&r.option===option).reduce((sum,r)=>sum+r.quantity,0));
    }
    copy.total=Object.values(copy.stock).reduce((a,b)=>a+b,0);return copy;
  });
}
async function rateLimit(request,db){
  const ip=request.headers.get('CF-Connecting-IP')||'local',window=Math.floor(now()/600);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip+':'+window));
  const key=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const row=await db.prepare('INSERT INTO checkout_limits(key,count,until_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(key,now()+600).first();
  await db.prepare('DELETE FROM checkout_limits WHERE until_at<?').bind(now()).run();
  if(row.count>10)throw new CheckoutError('Too many checkout attempts. Please wait a few minutes.',429);
}
export function createCommerce({makeStripe=stripeClient}={}){
  return {
    async fetch(request,env,products,revision,updatedAt){
      const url=new URL(request.url),path=url.pathname;
      if(!['/api/catalogue','/api/checkout','/api/checkout/cancel','/api/stripe/webhook'].includes(path)&&!path.startsWith('/api/orders/'))return null;
      try{
        const config=settings(env);
        if(path==='/api/catalogue'&&request.method==='GET'){
          const current=env.DB?await inventory(env.DB,env.CHECKOUT_MODE||'test',products):products;
          return reply({products:current,revision:revision+':'+JSON.stringify(current.map(p=>[p.stock,p.variantStock])),updatedAt,checkout:{available:!!config,mode:env.CHECKOUT_MODE||'test',currency:'usd',freeShipping:env.SHIPPING_CENTS==='0',setupIssues:config?[]:checkoutSetupIssues(env)}});
        }
        if(!config)throw new CheckoutError('Checkout is being set up. Please try again later.',503);
        const stripe=makeStripe(env),db=env.DB;
        if(path==='/api/stripe/webhook'&&request.method==='POST'){
          let event;
          try{event=await stripe.webhooks.constructEventAsync(await request.text(),request.headers.get('Stripe-Signature'),env.STRIPE_WEBHOOK_SECRET,300,Stripe.createSubtleCryptoProvider());}catch{return reply({error:'Invalid webhook signature.'},400);}
          if(event.livemode!==(config.mode==='live'))return reply({received:true});
          if(['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded'].includes(event.type)){
            const session=event.data.object,id=session.metadata?.order_id;
            if(uuid.test(id||'')){const order=await findOrder(db,id);if(order&&order.mode===config.mode)await recordSession(db,order,session);}
          }
          return reply({received:true});
        }
        if(path==='/api/checkout'&&request.method==='POST'){
          sameOrigin(request,config);
          const body=await readBody(request);
          if(!uuid.test(body.requestId||''))throw new CheckoutError('Please refresh your cart and try again.');
          await rateLimit(request,db);
          const items=validateCart(body.items,products),id=body.requestId;
          let order=await findOrder(db,id);
          if(order){
            const selections=a=>a.map(i=>[i.id,i.size,i.option,i.qty]);
            if(order.mode!==config.mode||JSON.stringify(selections(JSON.parse(order.items)))!==JSON.stringify(selections(items)))throw new CheckoutError('This checkout has changed. Please start a new checkout.',409);
          }else{
            const created=now(),expires=created+1860,params=checkoutParams(id,items,config,expires);
            try{
              await db.batch([
                db.prepare("INSERT INTO orders(id,mode,state,items,params,subtotal,currency,created_at,expires_at) VALUES(?,?,'creating',?,?,?,?,?,?)").bind(id,config.mode,JSON.stringify(items),JSON.stringify(params),items.reduce((s,i)=>s+i.unitAmount*i.qty,0),config.currency,created,expires),
                ...items.map(i=>db.prepare('INSERT INTO order_items(order_id,product_id,size,option,quantity,size_limit,variant_limit) VALUES(?,?,?,?,?,?,?)').bind(id,i.id,i.size,i.option,i.qty,i.sizeLimit,i.variantLimit))
              ]);
            }catch(error){
              if(String(error).includes('OUT_OF_STOCK'))throw new CheckoutError('An item has just sold out or is reserved by another customer. Refresh your cart.',409);
              order=await findOrder(db,id);if(!order)throw error;
            }
            order=await findOrder(db,id);
          }
          const selections=a=>a.map(i=>[i.id,i.size,i.option,i.qty]);
          if(order.mode!==config.mode||JSON.stringify(selections(JSON.parse(order.items)))!==JSON.stringify(selections(items)))throw new CheckoutError('This checkout has changed. Please start a new checkout.',409);
          if(order.state==='paid')return reply({orderId:id,paid:true});
          if(['expired','failed'].includes(order.state))throw new CheckoutError('This checkout has ended. Please start a new checkout.',409);
          if(order.checkout_url)return reply({orderId:id,url:order.checkout_url});
          const session=await createSession(stripe,db,order);
          return reply({orderId:id,url:session.url});
        }
        if(path==='/api/checkout/cancel'&&request.method==='POST'){
          sameOrigin(request,config);const {orderId}=await readBody(request);
          if(!uuid.test(orderId||''))throw new CheckoutError('Invalid order.');
          let order=await findOrder(db,orderId);
          if(!order||order.mode!==config.mode)throw new CheckoutError('Order not found.',404);
          if(['creating','pending'].includes(order.state)){
            let session=order.session_id?await stripe.checkout.sessions.retrieve(order.session_id):await createSession(stripe,db,order);
            if(session.status==='open'){
              try{session=await stripe.checkout.sessions.expire(session.id);}catch{session=await stripe.checkout.sessions.retrieve(session.id);}
            }
            await recordSession(db,order,session);order=await findOrder(db,orderId);
          }
          return reply({state:order.state});
        }
        if(path.startsWith('/api/orders/')&&request.method==='GET'){
          const id=path.slice('/api/orders/'.length);if(!uuid.test(id))throw new CheckoutError('Order not found.',404);
          let order=await findOrder(db,id);
          if(!order||order.mode!==config.mode)throw new CheckoutError('Order not found.',404);
          if(order.session_id&&['pending','creating'].includes(order.state)){
            await recordSession(db,order,await stripe.checkout.sessions.retrieve(order.session_id));order=await findOrder(db,id);
          }
          return reply({id,state:order.state,mode:order.mode});
        }
        return reply({error:'Method not allowed.'},405);
      }catch(error){
        if(error instanceof CheckoutError)return reply({error:error.message},error.status);
        console.error('Checkout operation failed',{type:error.type||error.name,code:error.code||null,param:error.param||null,requestId:error.requestId||null});
        return reply({error:'Checkout could not be completed. Please try again. Your cart is saved.'},503);
      }
    },
    async scheduled(env){
      const config=settings(env);if(!config)return;
      const stripe=makeStripe(env),db=env.DB;
      // Recover ambiguous API failures and missed webhooks without ever releasing a payable Session.
      const {results}=await db.prepare("SELECT * FROM orders WHERE mode=? AND state IN ('creating','pending') AND created_at<? ORDER BY created_at LIMIT 40").bind(config.mode,now()-120).all();
      for(const order of results){try{
        const session=order.session_id?await stripe.checkout.sessions.retrieve(order.session_id):await createSession(stripe,db,order);
        await recordSession(db,order,session);
      }catch(error){console.error('Checkout reconciliation failed',error.type||error.name);}}
    }
  };
}
export const commerce=createCommerce();
