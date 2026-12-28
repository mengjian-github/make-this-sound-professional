import { stripeCall, STRIPE_TIERS, paymentKey, payMode, tierCatalog } from "./api.mjs";

function check(ok){ if(!ok)throw new Error("payment_not_verified"); }
const id=x=>typeof x==="string"?x:x?.id;
const norm=v=>typeof v==="string"?v.trim().toLowerCase():"";
const same=(a,b)=>typeof a==="string" && !!a && a===b;
function mode(env){
  const live=env.SHIPSITE_ENVIRONMENT==="production";
  check(env.DB && env.SHIPSITE_PROJECT_ID && paymentKey(env) && (live||env.SHIPSITE_ENVIRONMENT==="preview") &&
    payMode(env)===(live?"live":"test"));
  return live;
}
async function read(env,path,key){
  check(typeof key==="string" && /^[a-zA-Z0-9_]{3,200}$/.test(key));
  const res=await stripeCall(env,path+"/"+key);
  check(!res.error && res.data?.id===key && res.data?.livemode===mode(env));
  return res.data;
}
async function batch(env,statements) {
  const results=await env.DB.batch(statements);
  check(results?.length===statements.length && results.every(r=>r.success===true));
}
async function chargeFor(env,inv) {
  let ch = id(inv.charge), pi = id(inv.payment_intent);
  if (!ch && !pi) {
    const payments = inv.payments?.data?.filter(p=>p.status==="paid");
    check(!inv.payments?.has_more && payments?.length===1 && payments[0].amount_paid===inv.amount_paid);
    pi = id(payments[0].payment?.payment_intent);
    ch = id(payments[0].payment?.charge);
  }
  if (!ch) {
    const payment = await read(env,"payment_intents",pi);
    check(payment.status==="succeeded" && payment.amount_received===inv.amount_paid && id(payment.customer)===id(inv.customer) && payment.currency===inv.currency);
    ch = id(payment.latest_charge);
  }
  const charge = await read(env,"charges",ch);
  check(charge.paid===true && charge.status==="succeeded" && charge.amount===inv.amount_paid &&
    id(charge.customer)===id(inv.customer) && (!charge.invoice || id(charge.invoice)===inv.id) &&
    (!pi || id(charge.payment_intent)===pi) && charge.currency===inv.currency);
  check(Number.isSafeInteger(charge.amount_refunded) && charge.amount_refunded>=0 && charge.amount_refunded<charge.amount &&
    charge.refunded===false && !charge.disputed);
  return charge;
}

async function schema(env) {
  await batch(env,[
    env.DB.prepare("CREATE TABLE IF NOT EXISTS mp_sources (order_id TEXT PRIMARY KEY,project TEXT NOT NULL,owner TEXT NOT NULL,claimed_by TEXT,trial INTEGER NOT NULL,checkout_ref TEXT UNIQUE NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS mp_periods (invoice TEXT PRIMARY KEY,order_id TEXT NOT NULL,sub TEXT NOT NULL,charge TEXT UNIQUE,customer TEXT NOT NULL,cents INTEGER NOT NULL,until_ms INTEGER NOT NULL,reversed INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS mp_commits (event_id TEXT PRIMARY KEY,order_id TEXT NOT NULL)"),
    env.DB.prepare("CREATE VIEW IF NOT EXISTS shipsite_plans AS SELECT s.id AS client_ref,e.plan AS tier,'active' AS status,MAX(p.until_ms) AS current_period_end FROM shipsite_sessions s JOIN shipsite_entitlements e ON e.user_sub=s.user_sub JOIN shipsite_orders o ON o.order_id=e.order_id AND o.user_sub=s.user_sub JOIN mp_periods p ON p.order_id=o.order_id AND o.subscription_id=p.sub AND o.customer_id=p.customer WHERE e.subscription=1 AND o.provider='stripe' AND p.reversed=0 AND ((o.status='paid' AND p.cents>0) OR (o.status='trialing' AND p.cents=0 AND o.tier_id='pro')) GROUP BY s.id,e.plan")
  ]);
}
export async function recordCheckout(env,order,subject,trial,session){
  check(session?.livemode===mode(env) && session.id && /^https:\/\/checkout\.stripe\.com\//.test(session.url));
  await schema(env);
  await batch(env,[
    env.DB.prepare("UPDATE shipsite_orders SET checkout_ref=?,updated_at=datetime('now') WHERE order_id=? AND user_sub=? AND livemode=? AND status='pending' AND checkout_ref IS NULL")
      .bind(session.id,order,subject,+mode(env)),
    env.DB.prepare("INSERT INTO mp_sources(order_id,project,owner,trial,checkout_ref) VALUES(?,?,?,?,(SELECT checkout_ref FROM shipsite_orders WHERE order_id=? AND user_sub=? AND checkout_ref=?))")
      .bind(order,env.SHIPSITE_PROJECT_ID,subject,trial,order,subject,session.id)
  ]);
}
const find=(env,order)=>env.DB.prepare("SELECT * FROM shipsite_orders WHERE order_id=?").bind(order).first();
function meta(m,env,row,source){
  check(same(m?.shipsite_project_id,env.SHIPSITE_PROJECT_ID) && m.order_id===row.order_id && m.shipsite_tier_id===row.tier_id);
  if(source||m.buyer_user_sub)check(same(m.buyer_user_sub,source?.owner||row.user_sub));
}
function matches(session,env,row,source) {
  check(session?.mode==="subscription" && session.id===row.checkout_ref && session.status==="complete" &&
    session.livemode===mode(env) && same(session.client_reference_id,row.order_id) && session.currency==="usd");
  meta(session.metadata,env,row,source);
}
async function evidence(env,row,event,restore) {
  check(row && row.provider==="stripe" && row.livemode===+mode(env) && row.mode==="subscription" && Object.hasOwn(STRIPE_TIERS,row.tier_id));
  check(["pending","paid","trialing"].includes(row.status));
  const source=await env.DB.prepare("SELECT * FROM mp_sources WHERE order_id=?").bind(row.order_id).first();
  if(source)check(source.project===env.SHIPSITE_PROJECT_ID && same(source.checkout_ref,row.checkout_ref) && same(source.claimed_by || source.owner,row.user_sub));
  check(row.user_sub && (source || !row.user_sub.startsWith("guest:")));
  const tier=row.tier_id.split("-")[0],year=row.tier_id.endsWith("-annual");
  const price=tierCatalog().find(x=>x.id===tier)?.price;
  const cents=100*(year?price?.annualUsd:price?.monthlyUsd);
  check(row.price_id && cents>0 && price.currency==="USD");
  const session=await read(env,"checkout/sessions",row.checkout_ref);
  matches(session,env,row,source);
  const customer=id(session.customer),subId=id(session.subscription);
  check(customer && subId && (!row.subscription_id||row.subscription_id===subId)&&(!row.customer_id||row.customer_id===customer));
  if(event?.type.startsWith("checkout.session.")) {
    const notice=event.data.object;
    matches(notice,env,row,source);
    check(notice.payment_status===session.payment_status && id(notice.customer)===customer && id(notice.subscription)===subId &&
      notice.amount_total===session.amount_total);
  }
  const buyer=norm(session.customer_details?.email);
  if(restore)check(buyer && buyer===norm(restore.email) && buyer===norm(row.user_email) && row.user_sub.startsWith("guest:"));
  const sub=await read(env,"subscriptions",subId);
  meta(sub.metadata,env,row,source);
  check(id(sub.customer)===customer && !sub.items?.has_more && sub.items?.data?.length===1);
  const item=sub.items.data[0];
  check(same(id(item.price),row.price_id) && item.quantity===1 && item.price.currency==="usd" && item.price.unit_amount===cents &&
    item.price.recurring?.interval===(year?"year":"month") && item.price.recurring?.interval_count===1);
  const bill=await read(env,"invoices",id(sub.latest_invoice));
  check(bill.status==="paid" && bill.paid!==false && !bill.paid_out_of_band && id(bill.customer)===customer &&
    id(bill.subscription||bill.parent?.subscription_details?.subscription)===subId && bill.currency==="usd");
  const initial=bill.billing_reason==="subscription_create";
  check(initial||bill.billing_reason==="subscription_cycle");
  if(initial && session.invoice)check(id(session.invoice)===bill.id);
  const until=(item.current_period_end??sub.current_period_end)*1000;
  const line=bill.lines?.data?.[0];
  check(Number.isSafeInteger(until) && until>Date.now() && line?.period?.end*1000===until && !bill.lines?.has_more &&
    bill.lines?.data?.length===1 && id(line?.price||line?.pricing?.price_details?.price)===row.price_id);
  if(event?.type==="invoice.paid"){
    const inv=event.data.object;
    check(inv.id===bill.id && inv.amount_paid===bill.amount_paid && inv.currency==="usd" && inv.status==="paid" && id(inv.customer)===customer);
  }
  // Only the first monthly Pro period may be a trial. A free period is
  // never a payment. Its first paid renewal has independent proof below.
  const isIntro=session.payment_status==="no_payment_required";
  const trial=isIntro&&initial;
  if(initial && source?.trial===7)check(isIntro);
  if(isIntro){
    check(source?.trial===7 && row.tier_id==="pro" && session.amount_total===0 &&
      Number.isSafeInteger(sub.trial_start) && sub.trial_end-sub.trial_start===7*86400);
  }else check(session.payment_status==="paid" && session.amount_total===cents);
  let charge=null;
  if(trial){
    check(sub.status==="trialing" && bill.amount_paid===0 && sub.trial_end*1000===until && row.status!=="paid");
  }else{
    check(sub.status==="active" && bill.amount_paid===cents);
    charge=(await chargeFor(env,bill)).id;
  }
  return {tier,customer,subId,period:bill.id,amount:bill.amount_paid,until,charge,trial,buyer};
}
async function commit(env,key,kind,order,commands,guard,args) {
  const stmt=s=>env.DB.prepare(s);
  commands.push(
    stmt("INSERT INTO shipsite_stripe_events (event_id,kind,livemode) VALUES(?,?,?) ON CONFLICT(event_id) DO NOTHING").bind(key,kind,+mode(env)),
    stmt("INSERT INTO mp_commits (event_id,order_id) SELECT ?,CASE WHEN ("+guard+") THEN ? ELSE NULL END ON CONFLICT(event_id) DO NOTHING").bind(key,...args,order));
  await batch(env,commands);
}
export async function settle(env,row,{event,restore}={}) {
  await schema(env);
  const ev=await evidence(env,row,event,restore);
  const {tier,customer,subId,period,amount,until,charge,trial,buyer}=ev;
  const account=restore?.subject||row.user_sub;
  const order=row.order_id, state=trial?"trialing":"paid";
  const key=event?.id|| (restore?"restore:":"return:")+period;
  const stmt=s=>env.DB.prepare(s);
  const cmds=[
    stmt("INSERT INTO mp_periods (invoice,order_id,sub,charge,customer,cents,until_ms) VALUES(?,?,?,?,?,?,?) ON CONFLICT(invoice) DO NOTHING")
      .bind(period,order,subId,charge,customer,amount,until),
    stmt("UPDATE shipsite_orders SET customer_id=?,subscription_id=?,currency='usd',amount_usd_cents=?,status=?,event_id=COALESCE(?,event_id),user_sub=?,user_email=?,updated_at=datetime('now') WHERE order_id=? AND user_sub=? AND status IN ('pending','trialing','paid') AND checkout_ref=? AND provider='stripe' AND livemode=? AND NOT EXISTS(SELECT 1 FROM mp_periods WHERE order_id=? AND until_ms>?)")
      .bind(customer,subId,amount,state,event?.id||null,account,buyer||row.user_email,order,row.user_sub,row.checkout_ref,+mode(env),order,until)
  ];
  if(restore)cmds.push(stmt("UPDATE mp_sources SET claimed_by=? WHERE order_id=? AND owner=? AND claimed_by IS NULL").bind(account,order,row.user_sub),
    stmt("DELETE FROM shipsite_entitlements WHERE order_id=? AND user_sub=?").bind(order,row.user_sub));
  cmds.push(stmt("INSERT INTO shipsite_entitlements (user_sub,user_email,plan,subscription,order_id,updated_at) SELECT user_sub,user_email,?,1,order_id,datetime('now') FROM shipsite_orders WHERE order_id=? AND user_sub=? AND status=? ON CONFLICT(user_sub) DO UPDATE SET plan=excluded.plan,subscription=1,order_id=excluded.order_id,user_email=excluded.user_email,updated_at=excluded.updated_at WHERE shipsite_entitlements.order_id=excluded.order_id OR shipsite_entitlements.subscription=0 OR EXISTS(SELECT 1 FROM mp_periods p WHERE p.order_id=shipsite_entitlements.order_id) AND NOT EXISTS(SELECT 1 FROM mp_periods p WHERE p.order_id=shipsite_entitlements.order_id AND p.until_ms>? AND p.reversed=0)")
    .bind(tier,order,account,state,Date.now()));
  await commit(env,key,event?.type||(restore?"restore":"return"),order,cmds,
    "EXISTS(SELECT 1 FROM mp_periods p JOIN shipsite_orders o ON o.order_id=p.order_id JOIN shipsite_entitlements e ON e.order_id=o.order_id AND e.user_sub=o.user_sub WHERE p.invoice=? AND p.sub=? AND p.charge IS ? AND p.customer=? AND p.cents=? AND p.reversed=0 AND p.until_ms=? AND o.status=? AND o.order_id=? AND o.user_sub=? AND e.subscription=1 AND e.plan=? AND o.subscription_id=p.sub AND o.customer_id=p.customer AND o.amount_usd_cents=p.cents AND NOT EXISTS(SELECT 1 FROM mp_sources s WHERE s.order_id=o.order_id AND coalesce(s.claimed_by,s.owner)<>o.user_sub))",
    [period,subId,charge,customer,amount,until,state,order,account,tier]);
  return {received:true,status:state,paid:!trial,plan:tier};
}

async function reverse(env,event,obj,cancel=false){
  const k=obj.id;
  check(k && id(obj.customer));
  const row=await env.DB.prepare(
    "SELECT p.*,o.user_sub FROM mp_periods p JOIN shipsite_orders o ON p.order_id=o.order_id AND p.sub=o.subscription_id AND p.customer=o.customer_id LEFT JOIN mp_sources s ON s.order_id=o.order_id WHERE o.provider='stripe' AND o.livemode=? AND (s.project IS NULL OR s.project=?) AND "+
    (cancel?"p.sub=? ORDER BY p.until_ms DESC LIMIT 1":"p.charge=?")
  ).bind(+mode(env),env.SHIPSITE_PROJECT_ID,k).first();
  if(!row)return {received:true,unmatched:true};
  check(id(obj.customer)===row.customer);
  if(cancel)check(obj.status==="canceled");
  else {
    if(!obj.refunded || obj.amount_refunded<obj.amount)return {received:true};
    check(obj.paid && obj.currency==="usd" && obj.amount===row.cents && row.cents>0 && obj.amount_refunded===row.cents);
  }
  const stmt=q=>env.DB.prepare(q);
  const cmds=[
   stmt("UPDATE mp_periods SET reversed=1 WHERE "+(cancel?"sub=?":"charge=?")).bind(k),
   stmt("UPDATE shipsite_orders SET status=?,updated_at=datetime('now') WHERE order_id=? AND NOT EXISTS(SELECT 1 FROM mp_periods WHERE order_id=? AND until_ms>? AND reversed=0)")
     .bind(cancel?"canceled":"refunded",row.order_id,row.order_id,row.until_ms),
   stmt("UPDATE shipsite_entitlements SET subscription=0,plan='free',updated_at=datetime('now') WHERE order_id=? AND EXISTS(SELECT 1 FROM shipsite_orders WHERE order_id=? AND status IN ('canceled','refunded'))")
     .bind(row.order_id,row.order_id)
  ];
  await commit(env,event.id,event.type,row.order_id,cmds,
    "EXISTS(SELECT 1 FROM mp_periods WHERE invoice=? AND reversed=1) AND NOT EXISTS(SELECT 1 FROM shipsite_entitlements e JOIN shipsite_orders o ON o.order_id=e.order_id WHERE o.order_id=? AND e.subscription=1 AND o.status IN ('canceled','refunded'))",
    [row.invoice,row.order_id]);
  return {received:true};
}
export async function fulfillStripeEvent(event,env){
  const object=event?.data?.object,kind=event?.type;
  check(object && event.livemode===mode(env) && /^evt_[a-zA-Z0-9]+$/.test(event.id));
  if(object.livemode!==undefined)check(object.livemode===event.livemode);
  if(object.metadata?.shipsite_project_id && object.metadata.shipsite_project_id!==env.SHIPSITE_PROJECT_ID)return {received:true,foreign:true};
  await schema(env);
  // A prior attempt to claim an event is not a delivery receipt.
  if(await env.DB.prepare("SELECT order_id FROM mp_commits WHERE event_id=?").bind(event.id).first())return {received:true,duplicate:true};
  if(kind==="charge.refunded"||kind==="refund.created"||kind==="refund.updated")
    return reverse(env,event,kind==="charge.refunded"?object:await read(env,"charges",id(object.charge)));
  if(kind==="customer.subscription.deleted")return reverse(env,event,object,true);
  if(kind==="checkout.session.completed"||kind==="checkout.session.async_payment_succeeded"){
    if(object.payment_status==="unpaid")return {received:true,pending:true};
    check(kind!=="checkout.session.async_payment_succeeded"||object.payment_status==="paid");
    return settle(env,await find(env,object.metadata?.order_id||""),{event});
  }
  if(kind==="invoice.paid" && ["subscription_create","subscription_cycle"].includes(object.billing_reason)){
    const sub=await read(env,"subscriptions",id(object.subscription||object.parent?.subscription_details?.subscription));
    if(sub.metadata?.shipsite_project_id!==env.SHIPSITE_PROJECT_ID || id(sub.latest_invoice)!==object.id)return {received:true,ignored:true};
    return settle(env,await find(env,sub.metadata?.order_id||""),{event});
  }
  return {received:true,ignored:true};
}

export async function grantOf(env,buyer,sid) {
  if(!buyer||!env.DB)return null;
  const known=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mp_periods'").first();
  if(!known)return null;
  return env.DB.prepare(
    "SELECT e.plan,o.status FROM shipsite_entitlements e JOIN shipsite_orders o ON o.order_id=e.order_id AND o.user_sub=e.user_sub JOIN mp_periods p ON p.order_id=o.order_id AND p.sub=o.subscription_id AND p.customer=o.customer_id WHERE e.subscription=1 AND e.user_sub=? AND o.provider='stripe' AND o.livemode=? AND p.until_ms>? AND p.reversed=0 AND (? IS NULL OR o.checkout_ref=?) AND ((o.status='paid' AND p.cents>0) OR (o.status='trialing' AND p.cents=0 AND o.tier_id='pro')) ORDER BY p.until_ms DESC LIMIT 1"
  ).bind(buyer.subject,+mode(env),Date.now(),sid,sid).first();
}
