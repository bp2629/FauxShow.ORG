import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import Stripe from 'stripe';
import {createCommerce} from '../worker/commerce.mjs';

const schema=await fs.readFile('migrations/0001_orders.sql','utf8');
function database(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 const db={prepare(query){return {args:[],bind(...args){this.args=args;return this},async first(){return sql.prepare(query).get(...this.args)||null},async all(){return {results:sql.prepare(query).all(...this.args)}},async run(){return {success:true,meta:sql.prepare(query).run(...this.args)}},execute(){return sql.prepare(query).run(...this.args)}}},async batch(statements){sql.exec('BEGIN');try{const result=statements.map(s=>s.execute());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}};
 return {db,sql};
}
function setup(){
 const {db,sql}=database(),sessions=new Map(),keys=new Map(),calls=[];
 const sdk=new Stripe('sk_test_fixture');
 const stripe={webhooks:sdk.webhooks,checkout:{sessions:{
   async create(params,options){calls.push(params);if(keys.has(options.idempotencyKey))return sessions.get(keys.get(options.idempotencyKey));
     const id='cs_test_'+crypto.randomUUID(),session={id,url:'https://checkout.stripe.com/c/pay/'+id,status:'open',payment_status:'unpaid',livemode:env.CHECKOUT_MODE==='live',metadata:params.metadata,client_reference_id:params.client_reference_id,amount_subtotal:params.line_items.reduce((s,i)=>s+i.quantity*i.price_data.unit_amount,0),currency:'usd'};
     keys.set(options.idempotencyKey,id);sessions.set(id,session);return session;
   },async retrieve(id){assert.ok(sessions.has(id));return sessions.get(id)},async expire(id){const s=sessions.get(id);if(s.status!=='open')throw Error('Already completed');s.status='expired';return s}
 }}};
 const env={DB:db,STORE_URL:'https://fauxshow.org',CHECKOUT_MODE:'test',STORE_CURRENCY:'usd',SHIPPING_CENTS:'0',PRODUCT_TAX_CODE:'txcd_30011000',STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture'};
 const products=[{id:'tee',name:'Tee',price:58,sizes:['s'],stock:{s:1},total:1,options:[],optionName:'',variantStock:null}];
 const commerce=createCommerce({makeStripe:()=>stripe});
 const request=(path,body)=>new Request('https://fauxshow.org'+path,body?{method:'POST',headers:{Origin:'https://fauxshow.org','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify(body)}:{});
 const fetch=(path,body)=>commerce.fetch(request(path,body),env,products,'revision','date');
 const checkout=(overrides={})=>({requestId:crypto.randomUUID(),items:[{id:'tee',size:'s',option:'',qty:1}],...overrides});
 const webhook=async(session,type='checkout.session.completed',valid=true)=>{
   const payload=JSON.stringify({id:'evt_'+crypto.randomUUID(),type,livemode:session.livemode,data:{object:session}});
   const signature=await sdk.webhooks.generateTestHeaderStringAsync({payload,secret:valid?'whsec_fixture':'whsec_wrong',cryptoProvider:Stripe.createSubtleCryptoProvider()});
   return commerce.fetch(new Request('https://fauxshow.org/api/stripe/webhook',{method:'POST',body:payload,headers:{'Stripe-Signature':signature}}),env,products,'revision','date');
 };
 return {db,sql,env,products,stripe,sessions,calls,fetch,checkout,webhook};
}
test('checkout uses catalogue prices, USD, free US-only shipping and the selected size',async()=>{
 const t=setup(),body=t.checkout();body.items[0].price=0.01;
 const response=await t.fetch('/api/checkout',body);assert.equal(response.status,200);
 const params=t.calls[0];assert.equal(params.line_items[0].price_data.unit_amount,5800);
 assert.deepEqual(params.allowed_payment_method_types,['card']);assert.equal('payment_method_types' in params,false);
 assert.equal(params.line_items[0].price_data.product_data.description,'Size: s');
 assert.deepEqual(params.shipping_address_collection.allowed_countries,['US']);assert.equal(params.shipping_options[0].shipping_rate_data.fixed_amount.amount,0);
 assert.ok(params.expires_at>=Math.floor(Date.now()/1000)+1800);
 assert.equal((await (await t.fetch('/api/catalogue')).json()).products[0].stock.s,0);
});
test('atomic reservations prevent simultaneous purchases of the last unit and roll back rejected orders',async()=>{
 const t=setup(),responses=await Promise.all([t.fetch('/api/checkout',t.checkout()),t.fetch('/api/checkout',t.checkout())]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);assert.equal(t.sql.prepare('SELECT count(*) n FROM orders').get().n,1);
});
test('a repeated checkout request returns the same Session without reserving twice',async()=>{
 const t=setup(),body=t.checkout(),a=await(await t.fetch('/api/checkout',body)).json(),b=await(await t.fetch('/api/checkout',body)).json();
 assert.equal(a.url,b.url);assert.equal(t.sessions.size,1);assert.equal(t.sql.prepare('SELECT count(*) n FROM order_items').get().n,1);
});
test('payment signatures are required; duplicate and late expiry notifications cannot restock a paid order',async()=>{
 const t=setup(),body=t.checkout();await t.fetch('/api/checkout',body);const session=[...t.sessions.values()][0];
 session.status='complete';session.payment_status='paid';
 assert.equal((await t.webhook(session,'checkout.session.completed',false)).status,400);
 assert.equal(t.sql.prepare('SELECT state FROM orders').get().state,'pending');
 assert.equal((await t.webhook(session)).status,200);assert.equal((await t.webhook(session)).status,200);
 assert.equal((await t.webhook({...session,status:'expired'},'checkout.session.expired')).status,200);
 assert.equal(t.sql.prepare('SELECT state FROM orders').get().state,'paid');
 assert.equal((await(await t.fetch('/api/catalogue')).json()).products[0].stock.s,0);
});
test('cancelling expires the Stripe Session before releasing inventory',async()=>{
 const t=setup(),body=t.checkout();await t.fetch('/api/checkout',body);
 assert.equal((await(await t.fetch('/api/checkout/cancel',{orderId:body.requestId})).json()).state,'expired');
 assert.equal([...t.sessions.values()][0].status,'expired');assert.equal((await(await t.fetch('/api/catalogue')).json()).products[0].stock.s,1);
});
test('browser success redirects never establish payment; Stripe confirms the order',async()=>{
 const t=setup(),body=t.checkout();await t.fetch('/api/checkout',body);
 assert.equal((await(await t.fetch('/api/orders/'+body.requestId)).json()).state,'pending');
 const session=[...t.sessions.values()][0];session.status='complete';session.payment_status='paid';
 assert.equal((await(await t.fetch('/api/orders/'+body.requestId)).json()).state,'paid');
});
test('invalid sizes, quantities, options, cross-origin requests and incomplete configuration are rejected',async()=>{
 const t=setup();for(const item of [{id:'tee',size:'xl',qty:1},{id:'tee',size:'s',qty:-1},{id:'tee',size:'s',qty:1,option:'fake'}])assert.equal((await t.fetch('/api/checkout',t.checkout({items:[item]}))).status,400);
 const handler=createCommerce();assert.equal((await handler.fetch(new Request('https://fauxshow.org/api/checkout',{method:'POST',headers:{Origin:'https://evil.example'}}),t.env,t.products,'r','d')).status,403);
 delete t.env.STRIPE_WEBHOOK_SECRET;assert.equal((await t.fetch('/api/checkout',t.checkout())).status,503);
});
test('size and graphic limits are both enforced across distinct selections',async()=>{
 const t=setup();Object.assign(t.products[0],{stock:{s:2},total:2,options:['A','B'],optionName:'Graphic',variantStock:{s:{A:1,B:1}}});
 assert.equal((await t.fetch('/api/checkout',t.checkout({items:[{id:'tee',size:'s',option:'A',qty:1}]}))).status,200);
 assert.equal((await t.fetch('/api/checkout',t.checkout({items:[{id:'tee',size:'s',option:'A',qty:1}]}))).status,409);
 assert.equal((await t.fetch('/api/checkout',t.checkout({items:[{id:'tee',size:'s',option:'B',qty:1}]}))).status,200);
});
test('scheduled reconciliation recovers missed expiry notifications',async()=>{
 const t=setup(),body=t.checkout();await t.fetch('/api/checkout',body);[...t.sessions.values()][0].status='expired';
 t.sql.prepare('UPDATE orders SET created_at=0').run();await createCommerce({makeStripe:()=>t.stripe}).scheduled(t.env);
 assert.equal(t.sql.prepare('SELECT state FROM orders').get().state,'expired');
});
test('test reservations never consume live inventory',async()=>{
 const t=setup();await t.fetch('/api/checkout',t.checkout());t.env.CHECKOUT_MODE='live';
 assert.equal((await(await t.fetch('/api/catalogue')).json()).products[0].stock.s,1);
});
test('an ambiguous Stripe timeout keeps stock reserved and reconciliation reuses the same Session',async()=>{
 const t=setup(),body=t.checkout(),original=t.stripe.checkout.sessions.create;
 t.stripe.checkout.sessions.create=async(...args)=>{await original(...args);const error=Error('Connection lost');error.type='StripeConnectionError';throw error};
 assert.equal((await t.fetch('/api/checkout',body)).status,503);
 assert.equal(t.sql.prepare('SELECT state FROM orders').get().state,'creating');
 assert.equal((await(await t.fetch('/api/catalogue')).json()).products[0].stock.s,0);
 t.stripe.checkout.sessions.create=original;t.sql.prepare('UPDATE orders SET created_at=0').run();
 await createCommerce({makeStripe:()=>t.stripe}).scheduled(t.env);
 assert.equal(t.sessions.size,1);assert.equal(t.sql.prepare('SELECT state FROM orders').get().state,'pending');
});
test('signed but mismatched payment totals do not confirm an order',async()=>{
 const t=setup();await t.fetch('/api/checkout',t.checkout());const session=[...t.sessions.values()][0];
 Object.assign(session,{status:'complete',payment_status:'paid',amount_subtotal:1});
 assert.equal((await t.webhook(session)).status,503);assert.equal(t.sql.prepare('SELECT state FROM orders').get().state,'pending');
});
test('live payments remain unavailable until tax setup is explicitly confirmed',async()=>{
 const t=setup();Object.assign(t.env,{CHECKOUT_MODE:'live',STRIPE_SECRET_KEY:'sk_live_fixture'});
 assert.equal((await t.fetch('/api/checkout',t.checkout())).status,503);
});
test('restricted test keys are accepted while live and publishable keys stay blocked in test mode',async()=>{
 const t=setup();t.env.STRIPE_SECRET_KEY='rk_test_fixture';
 assert.equal((await t.fetch('/api/checkout',t.checkout())).status,200);
 for(const key of ['rk_live_fixture','sk_live_fixture','pk_test_fixture']){
   t.env.STRIPE_SECRET_KEY=key;
   assert.equal((await t.fetch('/api/checkout',t.checkout())).status,503);
 }
});
test('setup diagnostics identify missing configuration without exposing secret values',async()=>{
 const t=setup();delete t.env.STRIPE_WEBHOOK_SECRET;
 t.env.STRIPE_WEBHOOK_SECRE='whsec_do_not_expose';
 const data=await(await t.fetch('/api/catalogue')).json();
 assert.equal(data.checkout.available,false);
 assert.deepEqual(data.checkout.setupIssues,['STRIPE_WEBHOOK_SECRET is missing']);
 assert.ok(!JSON.stringify(data).includes('whsec_do_not_expose'));
 assert.ok(!JSON.stringify(data).includes('sk_test_fixture'));
});
test('prepared clothing tax settings keep catalogue prices tax-exclusive and respect the tax enable switch',async()=>{
 const t=setup();t.env.STRIPE_AUTOMATIC_TAX='true';
 assert.equal((await t.fetch('/api/checkout',t.checkout())).status,200);
 const params=t.calls[0];assert.equal(params.automatic_tax.enabled,true);
 assert.equal(params.line_items[0].price_data.tax_behavior,'exclusive');
 assert.equal(params.line_items[0].price_data.product_data.tax_code,'txcd_30011000');
 assert.equal(params.line_items[0].price_data.unit_amount,5800);
 assert.ok(params.custom_text.submit.message.includes('https://fauxshow.org/#privacy'));
});
test('automatic tax cannot be enabled without a configured product tax code',async()=>{
 const t=setup();t.env.STRIPE_AUTOMATIC_TAX='true';delete t.env.PRODUCT_TAX_CODE;
 const data=await(await t.fetch('/api/catalogue')).json();
 assert.equal(data.checkout.available,false);
 assert.ok(data.checkout.setupIssues.includes('PRODUCT_TAX_CODE must be configured before automatic tax is enabled'));
 assert.equal((await t.fetch('/api/checkout',t.checkout())).status,503);
});
test('a configured live checkout uses tax and its own inventory and confirms only live payment notifications',async()=>{
 const t=setup();await t.fetch('/api/checkout',t.checkout());
 const testSession=[...t.sessions.values()][0];Object.assign(testSession,{status:'complete',payment_status:'paid'});
 await t.webhook(testSession);
 Object.assign(t.env,{CHECKOUT_MODE:'live',STRIPE_SECRET_KEY:'sk_live_fixture',STRIPE_AUTOMATIC_TAX:'true',TAX_SETUP_CONFIRMED:'true'});
 const body=t.checkout();assert.equal((await t.fetch('/api/checkout',body)).status,200);
 assert.equal(t.calls.at(-1).automatic_tax.enabled,true);
 const liveSession=[...t.sessions.values()].find(s=>s.livemode);assert.ok(liveSession);
 Object.assign(liveSession,{status:'complete',payment_status:'paid'});
 assert.equal((await t.webhook(liveSession)).status,200);
 assert.equal(t.sql.prepare('SELECT state FROM orders WHERE id=?').get(body.requestId).state,'paid');
 assert.equal(t.sql.prepare("SELECT COUNT(*) n FROM orders WHERE state='paid'").get().n,2);
 assert.equal((await(await t.fetch('/api/catalogue')).json()).checkout.mode,'live');
 assert.equal((await(await t.fetch('/api/catalogue')).json()).products[0].stock.s,0);
});
