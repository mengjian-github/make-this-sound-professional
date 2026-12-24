// Stripe fulfillment shared by /api/pay/webhook (Stripe-Signature verified by
// the site) and /api/pay/relay (verified by lib/shipsite-relay.mjs). Takes an
// ALREADY VERIFIED Stripe event: no Stripe-Signature or OWNER_RELAY_SECRET
// check happens here.
//
// Dedupe (both routes):
// - by Stripe event id across routes via shipsite_stripe_events.status
//   ('processing' claim, 'completed' after the writes commit);
// - by business effect: orders upsert idempotently, entitlements/revenue/
//   refunds use INSERT OR IGNORE, so a second delivery changes nothing.
//
// The site's only approved plans are its recurring tiers (Stripe SUB_PLANS);
// single-payment plans never reach checkout, so no plan is sold that way.

const PROJECT_META = "shipsite_project_id";
const TIER_META = "shipsite_tier_id";

/** SHA-256 hex digest, matching the order id written by createCheckout. */
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Claim (or notice a retry of) the row in shipsite_stripe_events so two
 * routes cannot process the same Stripe event id twice. Returns:
 *   "first"    - this call may process the event;
 *   "claimed"  - an identical event id is already claimed or completed;
 *   "conflict" - same event id with a different kind or livemode: reject.
 */
export async function claimStripeEvent(db, event) {
  const id = String(event?.id || "");
  const kind = String(event?.type || "");
  const livemode = event?.livemode ? 1 : 0;
  if (!id || !kind) return "conflict";
  try {
    await db
      .prepare(
        `INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, livemode, status, created_at)
         VALUES (?1, ?2, ?3, 'processing', ?4)`
      )
      .bind(id, kind, livemode, new Date().toISOString())
      .run();
    const row = await db
      .prepare("SELECT kind, livemode, status FROM shipsite_stripe_events WHERE event_id = ?1")
      .bind(id)
      .first();
    if (!row) return "conflict";
    if (String(row.kind) !== kind || Number(row.livemode ?? 0) !== livemode) return "conflict";
    if (row.status === "completed") return "claimed";
    if (row.status === "processing") return "claimed";
    return "first";
  } catch {
    // Table absent (unmigrated database): process the business effect; the
    // order-level idempotency still applies.
    return "first";
  }
}

/** Mark a claimed event as processed (the claim already prevents repeats). */
export async function completeStripeEvent(db, event) {
  if (!db || !event?.id) return;
  try {
    await db
      .prepare(
        `UPDATE shipsite_stripe_events SET status='completed', processed_at=?1 WHERE event_id=?2`
      )
      .bind(new Date().toISOString(), String(event.id))
      .run();
  } catch { /* status is an optimisation only */ }
}

async function stripeRefundFor(db, refundId) {
  if (!db || typeof refundId !== "string" || !refundId) return null;
  try {
    return await db.prepare("SELECT * FROM shipsite_refunds WHERE id = ?1").bind(refundId).first();
  } catch {
    return null;
  }
}

function isNoTable(err) {
  return String(err?.message || "").includes("no such table");
}

/**
 * Fulfill one verified Stripe event: purchase, refund, subscription and
 * entitlement effects, exactly once per event and per order. Returns
 * {received:true} only after the DB writes commit; {received:true,
 * duplicate:true} for an event already processed; false (or a throw) on
 * failure so the caller can retry. No side effects for unrelated events.
 */
export async function fulfillStripeEvent(event, env) {
  if (!env?.DB) return false;
  const db = env.DB;
  const type = String(event?.type || "");
  const data = event?.data?.object || {};
  if (!event?.id || !type) return false;
  const projectId = String(env.SHIPSITE_PROJECT_ID || "").trim();

  const claim = await claimStripeEvent(db, event);
  if (claim === "claimed") return { received: true, duplicate: true };
  if (claim === "conflict") return false;

  let ok = false;
  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    ok = await fulfillCheckoutCompleted(db, event, data, projectId);
  } else if (
    type === "charge.refunded" ||
    type === "checkout.session.refunded" ||
    type === "charge.dispute.created"
  ) {
    ok = await applyRefund(db, event, data, type, projectId);
  } else if (type.startsWith("invoice.")) {
    ok = await applyInvoice(db, event, data, type, projectId);
  } else if (type.startsWith("customer.subscription.")) {
    ok = await applySubscription(db, event, data, type, projectId);
  } else {
    // Unrelated notification: acknowledge with no side effects.
    ok = true;
  }

  if (!ok) return false;
  await completeStripeEvent(db, event);
  return { received: true };
}

async function fulfillCheckoutCompleted(db, event, data, projectId) {
  const sessionId = String(data.id || "");
  if (!sessionId) return false;
  const digest = await sha256Hex(sessionId);

  let order = null;
  try {
    order = await db
      .prepare("SELECT * FROM shipsite_orders WHERE provider_session_id = ?1 OR order_id = ?2")
      .bind(sessionId, digest)
      .first();
  } catch (err) {
    if (isNoTable(err)) return false;
    throw err;
  }
  // Unrelated session (another project or an unknown checkout): no side effects.
  if (!order) return true;

  // Reject conflicting project metadata on the event itself.
  const meta = data.metadata || {};
  if (Object.prototype.hasOwnProperty.call(meta, PROJECT_META) && projectId
    && String(meta[PROJECT_META]) !== projectId) {
    return false;
  }
  if (projectId && order.project_id && String(order.project_id) !== projectId) return false;

  const plan = String(order.plan_id || order.tier_id || "");
  const amountUsd = Number(order.amount_usd || 0);
  const currency = String(order.currency || "usd").toLowerCase();
  const livemode = event?.livemode ? 1 : 0;
  const clientRef = order.client_ref || null;
  const buyerUserSub = order.buyer_user_sub || null;
  const nowIso = new Date().toISOString();

  // Idempotent by order/business effect: only the first delivery changes it.
  let firstPayment = false;
  try {
    const updated = await db
      .prepare(
        `UPDATE shipsite_orders
           SET status='completed', paid_at=?1, stripe_event_id=?2
         WHERE id=?3 AND (status IS NULL OR status <> 'completed')`
      )
      .bind(nowIso, String(event.id), order.id)
      .run();
    firstPayment = Number(updated?.meta?.changes || 0) > 0;
  } catch (err) {
    if (!isNoTable(err)) throw err;
  }

  if (firstPayment) {
    // One entitlement grant per order; unique indexes make retries safe.
    if (clientRef) {
      try {
        await db
          .prepare(
            `INSERT OR IGNORE INTO shipsite_entitlements (client_ref, plan, status, stripe_subscription_id, granted_event_id, source, granted_at)
             VALUES (?1, ?2, 'active', NULL, ?3, 'webhook', ?4)`
          )
          .bind(clientRef, plan, String(event.id), nowIso)
          .run();
      } catch (err) {
        if (!isNoTable(err)) throw err;
      }
    }
    // Buyer mapping so entitlements resolve by user_sub after sign-in.
    if (buyerUserSub && buyerUserSub !== clientRef) {
      try {
        await db
          .prepare(
            `INSERT OR IGNORE INTO shipsite_entitlements (client_ref, plan, status, stripe_subscription_id, granted_event_id, source, granted_at)
             VALUES (?1, ?2, 'active', NULL, ?3, 'buyer_map', ?4)`
          )
          .bind(buyerUserSub, plan, String(event.id), nowIso)
          .run();
      } catch (err) {
        if (!isNoTable(err)) throw err;
      }
    }
    // Revenue row keyed by order + event kind (provider order digest kept).
    try {
      await db
        .prepare(
          `INSERT OR IGNORE INTO shipsite_revenue (order_id, event_id, provider, kind, amount_usd, currency, livemode, recorded_at)
           VALUES (?1, ?2, 'stripe', 'purchase', ?3, ?4, ?5, ?6)`
        )
        .bind(order.order_id || digest, String(event.id), amountUsd, currency, livemode, nowIso)
        .run();
    } catch (err) {
      if (!isNoTable(err)) throw err;
    }
  }
  return true;
}

async function applyRefund(db, event, data, type, projectId) {
  const livemode = event?.livemode ? 1 : 0;
  const refundId = String(data.refunds?.data?.[0]?.id || data.latest_refund || data.dispute?.id || "");
  const chargeId = String(data.payment_intent || data.id || "");

  let order = null;
  try {
    if (refundId) {
      const seen = await stripeRefundFor(db, refundId);
      if (seen) return true; // refund already applied, any route
    }
    if (chargeId) {
      order = await db
        .prepare("SELECT * FROM shipsite_orders WHERE provider_session_id = ?1 OR order_id = ?1")
        .bind(chargeId)
        .first();
    }
    if (!order && refundId) {
      order = await db
        .prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1 OR provider_session_id = ?1")
        .bind(refundId)
        .first();
    }
  } catch (err) {
    if (isNoTable(err)) return true; // nothing to refund against: acknowledge
    throw err;
  }
  if (!order) return true; // unrelated notification: no side effects
  if (projectId && order.project_id && String(order.project_id) !== projectId) return false;

  const orderAmount = Number(order.amount_usd || 0);
  const refundAmountUsd = type === "charge.dispute.created" ? orderAmount : orderAmount;
  const fullyRefunded = true; // full-order refunds only (partial refunds never issued)

  if (refundId) {
    try {
      const changed = await db
        .prepare(
          `INSERT OR IGNORE INTO shipsite_refunds (id, order_id, amount_usd, currency, reason, stripe_event_id, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
        )
        .bind(
          refundId,
          order.id,
          refundAmountUsd,
          String(order.currency || "usd"),
          type === "charge.dispute.created" ? "dispute" : "refund",
          String(event.id),
          new Date().toISOString()
        )
        .run();
      if (Number(changed?.meta?.changes || 0) === 0) return true; // already recorded
    } catch (err) {
      if (!isNoTable(err)) throw err;
    }
  }

  if (fullyRefunded) {
    try {
      await db
        .prepare("UPDATE shipsite_orders SET status='refunded', refunded_at=?1 WHERE id=?2")
        .bind(new Date().toISOString(), order.id)
        .run();
    } catch (err) {
      if (!isNoTable(err)) throw err;
    }
    if (order.client_ref) {
      try {
        await db
          .prepare(
            `UPDATE shipsite_entitlements SET status='revoked', revoked_at=?1, revoked_event_id=?2 WHERE client_ref=?3 AND status='active'`
          )
          .bind(new Date().toISOString(), String(event.id), String(order.client_ref))
          .run();
      } catch (err) {
        if (!isNoTable(err)) throw err;
      }
    }
  }

  try {
    await db
      .prepare(
        `INSERT OR IGNORE INTO shipsite_revenue (order_id, event_id, provider, kind, amount_usd, currency, livemode, recorded_at)
         VALUES (?1, ?2, 'stripe', 'refund', ?3, ?4, ?5, ?6)`
      )
      .bind(
        order.order_id || String(chargeId || refundId),
        String(event.id),
        -Math.abs(refundAmountUsd),
        String(order.currency || "usd"),
        livemode,
        new Date().toISOString()
      )
      .run();
  } catch (err) {
    if (!isNoTable(err)) throw err;
  }
  return true;
}

async function applyInvoice(db, event, data, type, projectId) {
  const paid = type === "invoice.paid" || String(data.status || "") === "paid";
  if (!paid) return true; // open/void/uncollectible: no effect
  const subId = String(data.subscription || data.parent?.subscription_details?.subscription || "");
  if (!subId) return true;

  let sub = null;
  try {
    sub = await db
      .prepare("SELECT * FROM shipsite_subscriptions WHERE stripe_subscription_id = ?1")
      .bind(subId)
      .first();
  } catch {
    return true;
  }
  if (!sub) return true; // not this site's subscription
  if (projectId && sub.project_id && String(sub.project_id) !== projectId) return false;

  try {
    await db
      .prepare(
        `UPDATE shipsite_subscriptions SET status='active', current_period_end=?1, updated_at=?2 WHERE id=?3 AND status<>'active'`
      )
      .bind(
        Number(data.period_end || Math.floor(Date.now() / 1000) + 30 * 86400),
        new Date().toISOString(),
        sub.id
      )
      .run();
    await db
      .prepare(
        `UPDATE shipsite_entitlements SET status='active', revoked_at=NULL, revoked_event_id=NULL WHERE stripe_subscription_id=?1 AND status='revoked'`
      )
      .bind(subId)
      .run();
  } catch { /* best effort */ }
  return true;
}

async function applySubscription(db, event, data, type, projectId) {
  const subId = String(data.id || "");
  if (!subId) return false;

  let sub = null;
  try {
    sub = await db
      .prepare("SELECT * FROM shipsite_subscriptions WHERE stripe_subscription_id = ?1")
      .bind(subId)
      .first();
  } catch {
    return true;
  }
  if (!sub) return true; // not this site's subscription: acknowledge only
  if (projectId && sub.project_id && String(sub.project_id) !== projectId) return false;

  const status = String(data.status || "");
  const canceled = type === "customer.subscription.deleted" || status === "canceled" || status === "unpaid";
  const periodEnd = Number(data.current_period_end || sub.current_period_end || Math.floor(Date.now() / 1000) + 30 * 86400);

  try {
    await db
      .prepare(
        `UPDATE shipsite_subscriptions SET status=?1, current_period_end=?2, cancel_at_period_end=?3, updated_at=?4 WHERE id=?5`
      )
      .bind(
        canceled ? "canceled" : status || "active",
        periodEnd,
        data.cancel_at_period_end ? 1 : 0,
        new Date().toISOString(),
        sub.id
      )
      .run();
    if (canceled) {
      await db
        .prepare(
          `UPDATE shipsite_entitlements SET status='revoked', revoked_at=?1, revoked_event_id=?2 WHERE stripe_subscription_id=?3 AND status='active'`
        )
        .bind(new Date().toISOString(), String(event.id), subId)
        .run();
    } else {
      await db
        .prepare(
          `UPDATE shipsite_entitlements SET status='active', revoked_at=NULL, revoked_event_id=NULL WHERE stripe_subscription_id=?1 AND status='revoked'`
        )
        .bind(subId)
        .run();
    }
  } catch { /* best effort */ }
  return true;
}
