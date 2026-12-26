// Stripe checkout + fulfillment for this site, shared by /api/pay/checkout,
// /api/pay/return, /api/pay/webhook (Stripe-Signature verified there) and the
// platform's /api/pay/relay (verified by lib/shipsite-relay.mjs). Fulfillment
// takes an ALREADY VERIFIED Stripe event. The schema is migrations/0001
// (sessions), 0002 (orders/entitlements) and 0003 (refund dedupe).
//
// Environment split: the preview Worker runs with [env.preview] vars
// (PAYMENT_TEST_* price ids) and charges with the PAYMENT_TEST_SECRET_KEY;
// production runs with the live PAYMENT_* price ids and the live
// PAYMENT_SECRET_KEY. The mode comes from the declared environment, never
// from whichever key happens to be present.

const PROJECT_META = "shipsite_project_id";
const TIER_META = "shipsite_tier_id";
const ORDER_META = "shipsite_order_id";

// The tiers for sale, exactly as the pricing page states them. `amount` is the
// charged amount in USD cents (the renewal amount for subscriptions; the
// prices on the payment platform were created at these amounts).
export const TIER_CATALOG = {
  pro: { plan: "pro", amount: 900, interval: "month", priceVar: "PAYMENT_PRICE_PRO", trialDays: 7 },
  "pro-annual": { plan: "pro", amount: 9000, interval: "year", priceVar: "PAYMENT_PRICE_PRO_ANNUAL" },
  team: { plan: "team", amount: 1900, interval: "month", priceVar: "PAYMENT_PRICE_TEAM" },
  "team-annual": { plan: "team", amount: 19000, interval: "year", priceVar: "PAYMENT_PRICE_TEAM_ANNUAL" },
};

export function paymentMode(env) {
  return env?.SHIPSITE_ENVIRONMENT === "production" ? "live" : "test";
}

export function paymentKey(env) {
  return paymentMode(env) === "live" ? env?.PAYMENT_SECRET_KEY : env?.PAYMENT_TEST_SECRET_KEY;
}

export function priceIdFor(env, tierId) {
  const tier = TIER_CATALOG[tierId];
  if (!tier) return null;
  const id = env?.[tier.priceVar];
  return typeof id === "string" && id.startsWith("price_") ? id : null;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function stripeApi(env, path, params) {
  const key = paymentKey(env);
  if (!key) return { error: "keys_unbound", status: 503 };
  const method = params ? "POST" : "GET";
  const init = { method, headers: { Authorization: `Bearer ${key}` } };
  if (params) {
    init.headers["Content-Type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams(params).toString();
  }
  const res = await fetch(`https://api.stripe.com/v1${path}`, init);
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON */ }
  return { ok: res.ok, status: res.status, body };
}

function form(event, name, value) {
  if (value !== undefined && value !== null && value !== "") event.append(name, String(value));
}

// ---------------------------------------------------------------------------
// /api/pay/checkout — create a hosted Checkout Session for one tier.
// ---------------------------------------------------------------------------

export async function payCheckout(request, env) {
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }
  const url = new URL(request.url);
  let plan = url.searchParams.get("plan");
  if (!plan && request.method === "POST") {
    try {
      const body = await request.json();
      plan = typeof body?.plan === "string" ? body.plan : null;
    } catch { /* stay null */ }
  }
  if (!TIER_CATALOG[plan]) {
    return json({ error: "unknown_plan", detail: "That plan is not for sale on this site.", plansHref: "/pricing/" }, 400);
  }
  const key = paymentKey(env);
  if (!key) {
    return json({ error: "checkout_unavailable", reason: "keys_unbound", detail: "Checkout is not connected yet. Nothing is charged.", plansHref: "/pricing/" }, 503);
  }
  const tier = TIER_CATALOG[plan];
  const priceId = priceIdFor(env, plan);
  if (!priceId) {
    return json({ error: "missing_price", detail: "This plan has no price configured. Nothing is charged.", plansHref: "/pricing/" }, 509);
  }
  const db = env.DB;
  if (!db) return json({ error: "checkout_unavailable", reason: "storage_unavailable" }, 503);

  // Bind the order to the signed-in buyer, or to an opaque guest session the
  // return visit can present again.
  let userSub = null;
  let userEmail = null;
  let sessionToken = null;
  try {
    sessionToken = cookieValue(request, "shipsite_session");
    if (sessionToken) {
      const row = await db
        .prepare("SELECT user_sub, user_email FROM shipsite_sessions WHERE token_hash = ?1 AND expires_at > ?2 ORDER BY expires_at DESC LIMIT 1")
        .bind(await sha256Hex(sessionToken), new Date().toISOString())
        .first();
      if (row) { userSub = row.user_sub; userEmail = row.user_email; }
    }
  } catch { /* guest checkout */ }
  const guestSub = userSub ? null : `guest_${crypto.randomUUID()}`;

  // First-time only intro: the 7-day trial applies only to a buyer with no
  // prior paid order on this site.
  let trialDays = tier.trialDays ?? null;
  if (trialDays && userSub) {
    try {
      const prior = await db
        .prepare("SELECT order_id FROM shipsite_orders WHERE user_sub = ?1 AND status = 'paid' LIMIT 1")
        .bind(userSub)
        .first();
      if (prior) trialDays = null;
    } catch { /* keep the trial */ }
  }

  const orderId = crypto.randomUUID();
  const origin = url.origin;
  const projectId = String(env.SHIPSITE_PROJECT_ID || "").trim();
  const form = new URLSearchParams();
  form.set("mode", "subscription");
  form.set("success_url", `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}&order=${orderId}`);
  form.set("cancel_url", `${origin}/pricing/?checkout=cancelled`);
  form.set("client_reference_id", orderId);
  form.set("line_items[0][price]", priceId);
  form.set("line_items[0][quantity]", "1");
  if (trialDays) form.set("subscription_data[trial_period_days]", String(trialDays));
  const meta = { [ORDER_META]: orderId, [TIER_META]: plan };
  if (projectId) meta[PROJECT_META] = projectId;
  for (const [k, v] of Object.entries(meta)) form.set(`metadata[${k}]`, v);
  if (userEmail) form.set("customer_email", userEmail);

  // Persist the order BEFORE the redirect: pending, bound to project, tier,
  // period, amount and buyer (or guest session).
  await db
    .prepare(
      `INSERT INTO shipsite_orders (order_id, provider, livemode, tier_id, price_id, mode, status, amount_usd_cents, currency, user_sub, user_email)
       VALUES (?1, 'stripe', ?2, ?3, ?4, 'subscription', 'pending', ?5, 'usd', ?6, ?7)`
    )
    .bind(orderId, paymentMode(env) === "live" ? 1 : 0, plan, priceId, tier.amount, userSub, userEmail)
    .run();

  const created = await stripeApi(env, "/checkout/sessions", form);
  if (!created.ok || !created.body?.url) {
    return json({ error: "checkout_failed", detail: created.body?.error?.message || "The payment provider refused the session." }, 502);
  }
  await db
    .prepare("UPDATE shipsite_orders SET customer_id = ?1, provider_session_id = ?2 WHERE order_id = ?3")
    .bind(created.body.customer || null, created.body.id, orderId)
    .run();

  const headers = [["Cache-Control", "private, no-store"], ["Location", created.body.url]];
  if (guestSub) {
    headers.push(["Set-Cookie", `shipsite_guest=${guestSub}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`]);
    await db
      .prepare("UPDATE shipsite_orders SET user_sub = ?1 WHERE order_id = ?2")
      .bind(guestSub, orderId)
      .run();
  }
  return new Response(null, { status: 303, headers });
}

// ---------------------------------------------------------------------------
// /api/pay/return — the buyer is back. Retrieve the exact original session
// server-side and grant through the same idempotent path as the webhook.
// ---------------------------------------------------------------------------

export async function payReturn(request, env) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id");
  if (!sessionId || !/^cs_(test|live)_/.test(sessionId)) {
    return json({ ok: false, reason: "bad_request" }, 400);
  }
  const key = paymentKey(env);
  if (!key) return json({ ok: false, reason: "keys_unbound" }, 503);
  const session = await stripeApi(env, `/checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (!session.ok) return json({ ok: false, reason: "session_lookup_failed" }, 502);
  const data = session.body;
  const settled = data.payment_status === "paid" || data.payment_status === "no_payment_required";
  if (!settled) return redirect(url.origin, "/pricing/?checkout=pending");
  // Grant through the shared, order-keyed idempotent path (also used by the
  // webhook and the relay, so a duplicate delivery changes nothing).
  const event = {
    id: `evt_return_${data.id}`,
    type: "checkout.session.completed",
    livemode: data.livemode === true,
    data: { object: data },
  };
  const result = await fulfillStripeEvent(event, env);
  if (!result) return redirect(url.origin, "/pricing/?checkout=unverified");
  return redirect(url.origin, "/pricing/?checkout=thanks");
}

function redirect(origin, path) {
  return new Response(null, { status: 303, headers: { Location: `${origin}${path}`, "Cache-Control": "private, no-store" } });
}

// ---------------------------------------------------------------------------
// /api/pay/portal — the signed-in buyer manages or cancels their subscription.
// ---------------------------------------------------------------------------

export async function payPortal(request, env) {
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const key = paymentKey(env);
  const db = env.DB;
  if (!key || !db) return json({ error: "portal_unavailable", reason: "keys_unbound" }, 503);
  const token = cookieValue(request, "shipsite_session");
  if (!token) return json({ error: "sign_in_required" }, 401);
  let buyer = null;
  try {
    buyer = await db
      .prepare("SELECT user_sub, user_email FROM shipsite_sessions WHERE token_hash = ?1 AND expires_at > ?2 ORDER BY expires_at DESC LIMIT 1")
      .bind(await sha256Hex(token), new Date().toISOString())
      .first();
  } catch { /* fall through */ }
  if (!buyer) return json({ error: "sign_in_required" }, 401);
  let customer = null;
  try {
    const row = await db
      .prepare("SELECT customer_id FROM shipsite_orders WHERE (user_sub = ?1 OR user_email = ?2) AND status = 'paid' AND customer_id LIKE 'cus_%' ORDER BY rowid DESC LIMIT 1")
      .bind(buyer.user_sub, buyer.user_email)
      .first();
    customer = row?.customer_id || null;
  } catch { /* fall through */ }
  if (!customer) return json({ error: "portal_unavailable", reason: "no_subscription", detail: "No subscription found for this account." }, 404);
  const portal = await stripeApi(env, "/billing_portal/sessions", {
    customer,
    return_url: `${new URL(request.url).origin}/pricing/`,
  });
  if (!portal.ok || !portal.body?.url) {
    return json({ error: "portal_unavailable", detail: portal.body?.error?.message || "The payment provider refused the portal session." }, 502);
  }
  return new Response(null, { status: 303, headers: { Location: portal.body.url, "Cache-Control": "private, no-store" } });
}

// ---------------------------------------------------------------------------
// Fulfillment: purchase, refund, subscription and entitlement effects,
// exactly once per event and per order.
// ---------------------------------------------------------------------------

async function claimStripeEvent(db, event) {
  const id = String(event?.id || "");
  const kind = String(event?.type || "");
  const livemode = event?.livemode ? 1 : 0;
  if (!id || !kind) return "conflict";
  try {
    await db
      .prepare("INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, livemode) VALUES (?1, ?2, ?3)")
      .bind(id, kind, livemode)
      .run();
    const row = await db
      .prepare("SELECT kind, livemode FROM shipsite_stripe_events WHERE event_id = ?1")
      .bind(id)
      .first();
    if (!row) return "conflict";
    if (String(row.kind) !== kind || Number(row.livemode ?? 0) !== livemode) return "conflict";
    const seen = await db
      .prepare("SELECT 1 AS done FROM shipsite_stripe_events WHERE event_id = ?1 AND processed_at IS NOT NULL")
      .bind(id)
      .first();
    return seen ? "claimed" : "first";
  } catch {
    return "first";
  }
}

async function completeStripeEvent(db, event) {
  if (!db || !event?.id) return;
  try {
    await db
      .prepare("UPDATE shipsite_stripe_events SET processed_at = ?1 WHERE event_id = ?2 AND processed_at IS NULL")
      .bind(new Date().toISOString(), String(event.id))
      .run();
  } catch { /* best effort */ }
}

function tierAmount(env, tierId) {
  return TIER_CATALOG[tierId]?.amount ?? null;
}

async function grantFromOrder(db, order, event) {
  const userSub = order.user_sub;
  const plan = TIER_CATALOG[order.tier_id]?.plan || order.tier_id;
  if (!userSub) return false;
  // Atomic, idempotent grant: the entitlement is the order's, and a second
  // delivery (webhook, relay or return) changes nothing.
  await db
    .prepare(
      `INSERT INTO shipsite_entitlements (user_sub, user_email, plan, subscription, order_id, updated_at)
       VALUES (?1, ?2, ?3, 1, ?4, ?5)
       ON CONFLICT(user_sub) DO UPDATE SET
         user_email = excluded.user_email,
         plan = excluded.plan,
         subscription = 1,
         order_id = excluded.order_id,
         updated_at = excluded.updated_at
       WHERE shipsite_entitlements.order_id IS NOT ?4`
    )
    .bind(userSub, order.user_email || null, plan, order.order_id, new Date().toISOString())
    .run();
  if (order.subscription_id) {
    await db
      .prepare("UPDATE shipsite_orders SET subscription_id = ?1 WHERE order_id = ?2 AND (subscription_id IS NULL OR subscription_id = '')")
      .bind(order.subscription_id, order.order_id)
      .run();
  }
  return true;
}

async function fulfillCheckoutCompleted(db, event, data, env) {
  const sessionId = String(data.id || "");
  if (!sessionId) return false;
  const projectId = String(env.SHIPSITE_PROJECT_ID || "").trim();

  // The order row is the source of truth: an unknown or other project's
  // session has no side effects.
  let order = await db
    .prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1 OR provider_session_id = ?2")
    .bind(String(data.metadata?.[ORDER_META] || ""), sessionId)
    .first();
  if (!order) return true; // unknown session: acknowledge, no side effects
  const meta = data.metadata || {};
  if (Object.prototype.hasOwnProperty.call(meta, PROJECT_META) && projectId && String(meta[PROJECT_META]) !== projectId) return false;
  if (meta[TIER_META] && order.tier_id && String(meta[TIER_META]) !== String(order.tier_id)) return false;

  // Settled means paid, or the intro trial's no-payment start.
  const settled = data.payment_status === "paid" || data.payment_status === "no_payment_required";
  if (!settled) return false;

  // Amount guard: the session must charge exactly what the page states
  // (0 for the first-time trial start; the tier's amount otherwise).
  const expected = tierAmount(env, order.tier_id);
  const paid = Number(data.amount_total ?? 0);
  const trialStart = data.payment_status === "no_payment_required" && Number(data.amount_total ?? 0) === 0;
  if (expected !== null && !trialStart && paid !== expected) {
    await db.prepare("UPDATE shipsite_orders SET status = 'mismatched' WHERE order_id = ?1 AND status = 'pending'").bind(order.order_id).run();
    return false;
  }

  const updated = await db
    .prepare(
      `UPDATE shipsite_orders
         SET status = 'paid', event_id = ?1, customer_id = COALESCE(?2, customer_id), subscription_id = COALESCE(?3, subscription_id), provider_session_id = ?4, payment_intent = COALESCE(?5, payment_intent), updated_at = ?6
       WHERE order_id = ?7 AND status = 'pending'`
    )
    .bind(String(event.id), data.customer || null, data.subscription || null, sessionId, data.payment_intent || null, new Date().toISOString(), order.order_id)
    .run();
  const firstPayment = Number(updated?.meta?.changes || 0) > 0;
  if (firstPayment) {
    const fresh = await db.prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1").bind(order.order_id).first();
    await grantFromOrder(db, fresh || { ...order, customer_id: data.customer, subscription_id: data.subscription }, event);
  }
  return true;
}

async function applyRefund(db, event, data, env) {
  const refundId = String(data.refunds?.data?.[0]?.id || data.latest_refund || data.dispute?.id || "");
  const chargeId = String(data.payment_intent || data.id || "");
  let order = null;
  if (refundId) {
    try {
      const seen = await db.prepare("SELECT order_id FROM shipsite_refunds WHERE id = ?1").bind(refundId).first();
      if (seen) return true; // refund already applied, any route
    } catch { /* dedupe table absent: the order-level guard still holds */ }
  }
  if (chargeId && !chargeId.startsWith("re_")) {
    try {
      order = await db.prepare("SELECT * FROM shipsite_orders WHERE payment_intent = ?1").bind(chargeId).first();
    } catch { /* stay null */ }
  }
  if (!order) {
    // Fall back to the checkout session / subscription link.
    try {
      order = await db
        .prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1 OR subscription_id = ?2")
        .bind(String(data.metadata?.[ORDER_META] || data.subscription || ""), String(data.subscription || ""))
        .first();
    } catch { /* stay null */ }
  }
  if (!order && chargeId && !chargeId.startsWith("re_")) {
    // charge.refunded carries no order metadata: retrieve the charge
    // server-side to join it to this project's saved checkout.
    try {
      const charge = await stripeApi(env, `/charges/${encodeURIComponent(chargeId)}`);
      const metaId = String(charge.body?.metadata?.[ORDER_META] || "");
      if (metaId) order = await db.prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1").bind(metaId).first();
    } catch { /* stay null */ }
  }
  if (!order || order.status !== "paid") return true; // unknown order: acknowledge, no side effects
  if (refundId) {
    try {
      await db
        .prepare("INSERT OR IGNORE INTO shipsite_refunds (id, order_id, amount_usd_cents, event_id) VALUES (?1, ?2, ?3, ?4)")
        .bind(refundId, order.order_id, Number(data.amount_refunded ?? data.amount ?? 0) || null, String(event.id))
        .run();
    } catch { /* dedupe best effort */ }
  }
  await db
    .prepare("UPDATE shipsite_orders SET status = 'refunded', event_id = ?1, updated_at = ?2 WHERE order_id = ?3 AND status = 'paid'")
    .bind(String(event.id), new Date().toISOString(), order.order_id)
    .run();
  await revokeForOrder(db, order);
  return true;
}

async function revokeForOrder(db, order) {
  const key = order.user_sub;
  if (!key) return;
  try {
    const still = await db
      .prepare("SELECT COUNT(*) AS n FROM shipsite_orders WHERE (user_sub = ?1 OR user_email = ?2) AND status = 'paid' AND order_id IS NOT ?3")
      .bind(order.user_sub, order.user_email || "", order.order_id)
      .first();
    if (Number(still?.n || 0) > 0) return; // another active order keeps the plan
    await db
      .prepare("UPDATE shipsite_entitlements SET plan = 'free', subscription = 0, updated_at = ?1 WHERE user_sub = ?2")
      .bind(new Date().toISOString(), key)
      .run();
  } catch { /* best effort */ }
}

async function applySubscription(db, event, data, env) {
  const type = String(event.type || "");
  const subId = String(data.id || "");
  if (!subId) return true;
  let order = null;
  try {
    order = await db.prepare("SELECT * FROM shipsite_orders WHERE subscription_id = ?1 ORDER BY rowid DESC LIMIT 1").bind(subId).first();
  } catch { /* stay null */ }
  if (!order) return true; // unknown subscription: acknowledge, no side effects
  const canceled = type === "customer.subscription.deleted" || ["canceled", "unpaid", "incomplete_expired"].includes(String(data.status || ""));
  if (canceled) {
    await db
      .prepare("UPDATE shipsite_orders SET status = 'canceled', event_id = ?1, updated_at = ?2 WHERE order_id = ?3 AND status = 'paid'")
      .bind(String(event.id), new Date().toISOString(), order.order_id)
      .run();
    await revokeForOrder(db, order);
  }
  return true;
}

export async function fulfillStripeEvent(event, env) {
  if (!env?.DB) return false;
  const db = env.DB;
  const type = String(event?.type || "");
  const data = event?.data?.object || {};
  if (!event?.id || !type) return false;

  const claim = await claimStripeEvent(db, event);
  if (claim === "claimed") return { received: true, duplicate: true };
  if (claim === "conflict") return false;

  let ok = false;
  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    ok = await fulfillCheckoutCompleted(db, event, data, env);
  } else if (type === "charge.refunded" || type === "checkout.session.refunded" || type === "charge.dispute.created") {
    ok = await applyRefund(db, event, data, env);
  } else if (type.startsWith("invoice.") || type.startsWith("customer.subscription.")) {
    // Renewals charge the price id's amount (the page's renewal price). The
    // invoice itself changes nothing here; cancellations land in
    // applySubscription above.
    ok = type === "invoice.payment_failed"
      ? true
      : type.startsWith("customer.subscription.")
        ? await applySubscription(db, event, data, env)
        : true;
  } else {
    ok = true; // unrelated notification: acknowledge, no side effects
  }
  if (!ok) return false;
  await completeStripeEvent(db, event);
  return { received: true };
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

function cookieValue(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}
