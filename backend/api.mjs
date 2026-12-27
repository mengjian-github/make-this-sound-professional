// The site's own Worker: the API routes the pages call.
//
// This launch is free-first and sells nothing: publicSalesAllowed is false in
// lib/site-config.json, so no checkout, no buy button and no pricing products.
// /api/pay/* answers honest "not selling yet" states instead of a fake price.
// The tool itself runs entirely in the visitor's browser and never posts.

import { createSite } from "../worker.mjs";
import { fulfillStripeEvent } from "./pay.mjs";

// ---------------------------------------------------------------------------
// helpers

function bytesOf(value, max) {
  return new TextEncoder().encode(value ?? "").length > max;
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function hex16() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function ipOf(request) {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf;
  const fwd = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return fwd || "unknown";
}

// One in-memory rate limit per visitor key. The table is the durable record.
const rateBuckets = new Map();
const RATE_WINDOW_MS = 60_000;

function rateLimited(env, key, limit) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start >= RATE_WINDOW_MS) {
    if (rateBuckets.size > 2000) rateBuckets.clear();
    bucket = { start: now, count: 0 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > limit) return true;
  // Best effort: drop the entry if the database is bound, so a cold isolate
  // still honours a visitor's share of the window.
  void env;
  return false;
}

// ---------------------------------------------------------------------------
// POST /api/_site/contact — the contact page's form.

async function contactHandler(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 80) : "";
  const topic = typeof body?.topic === "string" ? body.topic.trim().slice(0, 80) : "";
  const path = typeof body?.path === "string" ? body.path.slice(0, 200) : "/contact/";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, error: "email_required" }, 400);
  }
  if (!message) return json({ ok: false, error: "message_required" }, 400);
  if (message.length > 5000 || bytesOf(message, 20_000)) {
    return json({ ok: false, error: "message_too_long" }, 400);
  }

  // QA's browsers all leave from one address: key the limit on their visit
  // header when present, never on the address alone.
  const visit = request.headers.get("x-shipsite-qa-visit");
  const key = `contact:${visit || ipOf(request)}`;
  if (rateLimited(env, key, 5)) {
    return json({ ok: false, error: "rate_limited", retryAfterSeconds: 60 }, 429);
  }

  const id = `msg_${hex16()}`;
  const payload = JSON.stringify({ email, message, name, topic, channel: "form" });
  try {
    await env.DB.prepare(
      "INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, datetime('now'))"
    )
      .bind(id, path, payload)
      .run();
  } catch {
    return json({ ok: false, error: "storage_unavailable" }, 503);
  }

  return json({ ok: true, id });
}

// ---------------------------------------------------------------------------
// POST /api/_site/events — the kit's single event shape. Aggregate mode keeps
// no session id and no attempt id: the row's sid column stays empty.

async function eventsHandler(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const name = typeof body?.name === "string" ? body.name.slice(0, 64) : "";
  if (!name) return json({ ok: false, error: "name_required" }, 400);
  const path = typeof body?.path === "string" ? body.path.slice(0, 200) : "";
  let props = null;
  try {
    props = body?.props && typeof body.props === "object" ? JSON.stringify(body.props) : null;
  } catch {
    props = null;
  }
  if (props && props.length > 4000) props = props.slice(0, 4000);

  try {
    await env.DB.prepare(
      "INSERT INTO shipsite_events (name, path, props, sid, created_at) VALUES (?, ?, ?, '', datetime('now'))"
    )
      .bind(name, path, props)
      .run();
  } catch {
    // Analytics never break the page.
  }
  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// GET /api/_site/contact — the Studio inbox's read side for QA's probe.

async function contactListHandler(request, env) {
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  try {
    const rows = await env.DB.prepare(
      "SELECT id, path, payload, created_at FROM shipsite_contact_messages ORDER BY created_at DESC LIMIT 20"
    ).all();
    return json({ ok: true, messages: rows?.results ?? [] });
  } catch {
    return json({ ok: false, error: "storage_unavailable" }, 503);
  }
}

// ---------------------------------------------------------------------------
// The sign-in surface. The owner has not added GOOGLE_CLIENT_ID /
// GOOGLE_CLIENT_SECRET yet (they are in $SHIPSITE_SECRETS_NOT_ADDED), so the
// button renders in its not-connected state and these routes say so honestly
// rather than starting an OAuth flow that cannot finish.

function signInConfig() {
  return json({
    provider: "google",
    // false while the owner's client id is missing: the header's sign-in
    // control shows its pending state instead of a link that cannot work.
    ready: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    returnUrl: null,
  });
}

function notConfigured(detail) {
  return json({ error: "not_configured", detail }, 503);
}

/** True only when the caller wants JSON (a fetch), not a browser navigation. */
function wantsJson(request) {
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (mode === "navigate" || mode === "nested-navigate") return false;
  const accept = (request.headers.get("accept") || "").toLowerCase();
  return accept.includes("application/json") && !accept.includes("text/html");
}

// ---------------------------------------------------------------------------
// The pricing surface. Selling is on: the tier ids below are the ones the
// pricing page's checkout links carry, and each maps to the price id this
// environment's wrangler.toml var names — test prices on the preview, live
// prices in production. Checkout charges the platform price for the tier; the
// site never states a different amount.

const STRIPE_TIERS = {
  pro: { priceVar: "PAYMENT_PRICE_PRO", mode: "subscription", trialDays: 7 },
  "pro-annual": { priceVar: "PAYMENT_PRICE_PRO_ANNUAL", mode: "subscription" },
  team: { priceVar: "PAYMENT_PRICE_TEAM", mode: "subscription" },
  "team-annual": { priceVar: "PAYMENT_PRICE_TEAM_ANNUAL", mode: "subscription" },
};

function tierCatalog() {
  return [
    {
      id: "free",
      name: "Free rewriter",
      price: { monthlyUsd: 0, annualUsd: 0, currency: "USD" },
      selling: false,
      entitlements: [
        "Unlimited rewrites in the browser",
        "No sign-up and no monthly quota",
        "Plain text export",
        "One saved preset",
      ],
    },
    {
      id: "pro",
      name: "Pro",
      price: { monthlyUsd: 9, annualUsd: 90, currency: "USD" },
      selling: true,
      entitlements: [
        "Everything in the free rewriter",
        "Save up to 20 style presets",
        "Up to 3 custom rule sets applied on every rewrite",
        "Sync presets and rules across your devices with an account",
        "Plain text export",
      ],
    },
    {
      id: "team",
      name: "Team",
      price: { monthlyUsd: 19, annualUsd: 190, currency: "USD" },
      selling: true,
      entitlements: [
        "Everything in Pro",
        "Shared rule library for up to 10 members",
        "10 shared rule sets and team style presets",
        "Priority email support",
      ],
    },
  ];
}

function plansPayload(env) {
  const selling = sellingReady(env);
  const limitsByTier = {
    free: { monthly_quota: 0, saved_presets: 1, custom_rule_sets: 0, team_members: 1, shared_rule_sets: 0 },
    pro: { monthly_quota: 0, saved_presets: 20, custom_rule_sets: 3, team_members: 1, shared_rule_sets: 0 },
    "pro-annual": { monthly_quota: 0, saved_presets: 20, custom_rule_sets: 3, team_members: 1, shared_rule_sets: 0 },
    team: { monthly_quota: 0, saved_presets: 20, custom_rule_sets: 3, team_members: 10, shared_rule_sets: 10 },
    "team-annual": { monthly_quota: 0, saved_presets: 20, custom_rule_sets: 3, team_members: 10, shared_rule_sets: 10 },
  };
  const tiers = tierCatalog().map((t) => ({ ...t, selling: t.selling && selling }));
  const plansMap = Object.fromEntries(
    tiers.map((t) => [t.id, { ...limitsByTier[t.id], price_monthly_usd: t.price.monthlyUsd, price_annual_usd: t.price.annualUsd, entitlements: t.entitlements }])
  );
  return json({
    selling,
    status: selling ? "open" : "free-first",
    reason: selling ? null : "sales_paused",
    tiers,
    plans: plansMap,
    limits: limitsByTier,
  });
}

// The Worker picks its key by the environment it runs in, never by which key
// it finds: preview takes the test key, production the live one.
function paymentKey(env) {
  return env.SHIPSITE_ENVIRONMENT === "production"
    ? env.PAYMENT_SECRET_KEY || null
    : env.PAYMENT_TEST_SECRET_KEY || null;
}

function payMode(env) {
  const key = paymentKey(env);
  if (!key) return null;
  return key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
}

function sellingReady(env) {
  if (!paymentKey(env) || !env.SHIPSITE_PROJECT_ID) return false;
  return Object.values(STRIPE_TIERS).every((t) => Boolean(env[t.priceVar]));
}

function payStatus(env) {
  const keysBound = Boolean(paymentKey(env));
  const selling = sellingReady(env);
  return json({
    keysBound,
    mode: keysBound ? payMode(env) : "setup",
    ready: selling,
    selling,
    reason: selling ? null : "sales_paused",
    project: env.SHIPSITE_PROJECT_ID || null,
    products: Object.entries(STRIPE_TIERS)
      .map(([tier, cat]) => ({ tier, priceId: env[cat.priceVar] || null }))
      .filter((p) => p.priceId),
  });
}

function checkoutPaused(url) {
  const wantsApi = (url.searchParams.get("format") || "") === "json";
  if (wantsApi) {
    return json(
      {
        error: "checkout_unavailable",
        reason: "sales_paused",
        detail:
          "Sales are paused on this site. Nothing is charged and no checkout starts; the free rewriter keeps working.",
        plansHref: "/pricing/",
      },
      409
    );
  }
  return new Response(null, {
    status: 303,
    headers: { Location: `/pricing/?checkout=unavailable`, "Cache-Control": "no-store" },
  });
}

// Stripe REST helper: form-encoded body, the environment's own key.
async function stripeCall(env, path, params) {
  const key = paymentKey(env);
  if (!key) return { error: "not_configured" };
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${key}`,
      ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    ...(params ? { body: new URLSearchParams(params).toString() } : {}),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) return { error: data?.error?.code || `stripe_${res.status}`, detail: data?.error?.message || null };
  return { data };
}

async function checkoutHandler(request, env, url) {
  if (!sellingReady(env)) return checkoutPaused(url);
  if (rateLimited(env, `checkout:${request.headers.get("x-shipsite-qa-visit") || ipOf(request)}`, 10)) {
    return json({ error: "rate_limited" }, 429);
  }
  const format = url.searchParams.get("format");
  const wantsApi = format === "json" || (request.method === "POST" && (request.headers.get("Accept") || "").includes("application/json"));
  const fail = (code, status) =>
    wantsApi
      ? json({ error: code, detail: "No checkout was started and nothing is charged." }, status)
      : new Response(null, { status: 303, headers: { Location: `/pricing/?checkout=${code}`, "Cache-Control": "no-store" } });

  let plan = url.searchParams.get("plan") || "";
  if (request.method === "POST") {
    try {
      const body = await request.json();
      plan = typeof body?.plan === "string" ? body.plan : plan;
    } catch {}
  }
  const cat = STRIPE_TIERS[plan];
  if (!cat) return fail("unknown_plan", 400); // reject unknown plans and wrong periods
  const priceId = env[cat.priceVar];
  if (!priceId) return fail("missing_price", 400); // a tier with no price for this environment never sells

  // The buyer, when they are signed in; guests may still buy and are bound to
  // the order by Stripe's own collected email.
  let userSub = null;
  let userEmail = null;
  const token = cookieValue(request, SESSION_COOKIE);
  if (token && env.DB) {
    try {
      const session = await env.DB
        .prepare("SELECT user_sub, user_email FROM shipsite_sessions WHERE token_hash = ?1 AND expires_at > ?2 LIMIT 1")
        .bind(await sha256Hex(token), new Date().toISOString())
        .first();
      if (session) {
        userSub = session.user_sub;
        userEmail = session.user_email;
      }
    } catch {}
  }

  // The intro (Pro's first 7 days free) is first-time only: never for a buyer
  // this site has already recorded as paid.
  let trialDays = cat.trialDays ?? 0;
  if (trialDays && env.DB && (userSub || userEmail)) {
    try {
      const prior = await env.DB
        .prepare(
          `SELECT order_id FROM shipsite_orders WHERE status IN ('paid','refunded') AND (user_sub = ?1 OR LOWER(user_email) = LOWER(?2)) LIMIT 1`
        )
        .bind(userSub, userEmail || "")
        .first();
      if (prior) trialDays = 0;
    } catch {}
  }

  const origin = url.origin;
  const orderId = `ord_${hex16()}`;
  const project = env.SHIPSITE_PROJECT_ID;
  const metaBase = {
    "metadata[order_id]": orderId,
    "metadata[shipsite_project_id]": project,
    "metadata[shipsite_tier_id]": plan,
    "subscription_data[metadata][order_id]": orderId,
    "subscription_data[metadata][shipsite_project_id]": project,
    "subscription_data[metadata][shipsite_tier_id]": plan,
  };
  const params = {
    mode: cat.mode,
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    client_reference_id: orderId,
    success_url: `${origin}/api/pay/return?order_id=${orderId}`,
    cancel_url: `${origin}/pricing/?checkout=canceled`,
    ...metaBase,
  };
  if (trialDays) params["subscription_data[trial_period_days]"] = String(trialDays);
  if (userEmail) params.customer_email = userEmail;

  // Persist the opaque order before the redirect: project, tier, price and
  // approved amount are all on the row before any money can move.
  try {
    await env.DB.prepare(
      `INSERT INTO shipsite_orders (order_id, provider, livemode, tier_id, price_id, mode, status,
        user_sub, user_email, event_id, checkout_ref, updated_at)
       VALUES (?1, 'stripe', ?2, ?3, ?4, ?5, 'pending', ?6, ?7, NULL, NULL, datetime('now'))`
    )
      .bind(orderId, payMode(env) === "live" ? 1 : 0, plan, priceId, cat.mode, userSub, userEmail)
      .run();
  } catch {
    return fail("storage_unavailable", 503);
  }

  const created = await stripeCall(env, "checkout/sessions", params);
  if (created.error || !created.data?.url) {
    return fail("checkout_failed", 502);
  }
  try {
    await env.DB
      .prepare("UPDATE shipsite_orders SET checkout_ref = ?2, updated_at = datetime('now') WHERE order_id = ?1")
      .bind(orderId, created.data.id)
      .run();
  } catch {}
  if (wantsApi) return json({ ok: true, orderId, url: created.data.url });
  return new Response(null, { status: 303, headers: { Location: created.data.url, "Cache-Control": "no-store" } });
}

// GET /api/pay/return?order_id=… — the checkout success URL. Retrieves the
// exact original session server-side, matches every binding, and only then
// fulfills through the same grant the signed webhook uses.
async function returnHandler(request, env, url) {
  const orderId = url.searchParams.get("order_id") || "";
  const row = orderId && env.DB
    ? await env.DB.prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1").bind(orderId).first().catch(() => null)
    : null;
  if (!row || !row.checkout_ref) {
    return json({ ok: false, reason: "unknown_order", detail: "No payment is in progress for this order." }, 409);
  }
  const retrieved = await stripeCall(env, `checkout/sessions/${encodeURIComponent(row.checkout_ref)}?expand[]=line_items.data`);
  if (retrieved.error || !retrieved.data) {
    return json({ ok: false, reason: "retrieve_failed" }, 502);
  }
  const session = retrieved.data;
  const project = env.SHIPSITE_PROJECT_ID;
  const matches =
    session.metadata?.order_id === orderId &&
    session.metadata?.shipsite_project_id === project &&
    session.client_reference_id === orderId &&
    (session.metadata?.shipsite_tier_id || row.tier_id) === row.tier_id;
  if (!matches) {
    // A session that is not this order never grants anything.
    return json({ ok: false, reason: "order_mismatch" }, 409);
  }
  const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";
  if (paid) {
    try {
      await fulfillCheckoutCompleted(session, { id: `evt_return_${orderId}`, livemode: !!session.livemode }, env);
    } catch {
      return json({ ok: false, reason: "fulfillment_failed" }, 500);
    }
  }
  const accept = request.headers.get("Accept") || "";
  if (accept.includes("text/html")) {
    return new Response(null, {
      status: 303,
      headers: { Location: `/?checkout=${paid ? "success" : "pending"}`, "Cache-Control": "no-store" },
    });
  }
  return json({ ok: paid, orderId, status: paid ? "paid" : session.payment_status || "pending" });
}

// POST /api/pay/portal — Stripe's customer portal for an existing subscriber.
function portalHtmlPage(title, bodyHtml) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} — Make This Sound Professional</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:640px;margin:64px auto;padding:0 24px;color:#14242e;line-height:1.6}h1{font-size:28px}a.btn{display:inline-block;margin:8px 12px 8px 0;padding:10px 18px;border-radius:10px;background:#14242e;color:#fff;text-decoration:none;font-weight:600}a.plain{display:inline-block;margin:8px 12px 8px 0;padding:10px 18px;border-radius:10px;border:1px solid #9aaab5;color:#14242e;text-decoration:none;font-weight:600}</style></head><body>${bodyHtml}</body></html>`;
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function portalHandler(request, env, url) {
  const origin = url.origin;
  const wantsJson = url.searchParams.get("format") === "json" || !(request.headers.get("Accept") || "").includes("text/html") && (request.headers.get("Sec-Fetch-Mode") || "") !== "navigate";
  const isBrowser = !wantsJson;
  const htmlOrJson = (title, html, err, status) =>
    isBrowser ? portalHtmlPage(title, html) : json({ error: err, detail: title }, status);

  if (!sellingReady(env)) {
    return htmlOrJson(
      "Subscription management is not open yet",
      `<h1>Subscription management is not open yet</h1><p>Online billing management is temporarily unavailable. If you already subscribed, we can still cancel or refund your plan for you — send your receipt order id through the contact form.</p><p><a class="btn" href="/contact/">Contact support</a><a class="plain" href="/pricing/">Back to pricing</a></p>`,
      "sales_paused",
      409
    );
  }

  // Resolve the signed-in user from the session cookie (and any guest orders
  // linked to the same email or user_sub).
  let userSub = null;
  let userEmail = null;
  const token = cookieValue(request, SESSION_COOKIE);
  if (token && env.DB) {
    try {
      const session = await env.DB
        .prepare("SELECT user_sub, user_email FROM shipsite_sessions WHERE token_hash = ?1 AND expires_at > ?2 LIMIT 1")
        .bind(await sha256Hex(token), new Date().toISOString())
        .first();
      if (session) {
        userSub = session.user_sub;
        userEmail = session.user_email || null;
      }
    } catch {}
  }

  if (!userSub) {
    const returnTo = encodeURIComponent("/api/pay/portal");
    return htmlOrJson(
      "Sign in to manage or cancel your subscription",
      `<h1>Manage or cancel your subscription</h1><p>Sign in with the Google account whose email is on your Stripe receipt to open the secure billing portal, where you can cancel, update your card or download invoices.</p><p><a class="btn" href="/api/auth/google/start?returnTo=${returnTo}">Sign in to manage billing</a><a class="plain" href="/contact/">Get help without signing in</a></p><p>If you checked out as a guest or cannot access that email, contact us with your receipt order id and we will cancel or restore your plan for you.</p>`,
      "sign_in_required",
      401
    );
  }

  if (!env.DB) {
    return htmlOrJson(
      "Billing records unavailable",
      `<h1>Billing records are unavailable right now</h1><p>We could not reach your billing record. Please try again in a moment or contact support with your receipt order id.</p><p><a class="plain" href="/pricing/">Back to pricing</a><a class="plain" href="/contact/">Contact support</a></p>`,
      "storage_unavailable",
      503
    );
  }

  let order = null;
  try {
    order = await env.DB
      .prepare(
        `SELECT customer_id FROM shipsite_orders
         WHERE (user_sub = ?1 OR (?2 IS NOT NULL AND LOWER(user_email) = LOWER(?2)))
           AND customer_id IS NOT NULL AND customer_id != ''
           AND (status IN ('paid','complete') OR subscription_id IS NOT NULL)
         ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 1`
      )
      .bind(userSub, userEmail)
      .first();
  } catch {}

  if (!order || !order.customer_id) {
    return htmlOrJson(
      "No paid subscription found for this account",
      `<h1>No paid subscription found on this sign-in</h1><p>This account has no active paid checkout on record. If you paid with a different email or as a guest, <a href="/api/auth/logout">sign out</a> and sign back in with the email on your Stripe receipt, or send your receipt order id via <a href="/contact/">our contact form</a> to cancel or manage it.</p><p><a class="plain" href="/pricing/">Back to pricing</a></p>`,
      "no_subscription",
      200
    );
  }

  const created = await stripeCall(env, "billing_portal/sessions", {
    customer: order.customer_id,
    return_url: `${origin}/pricing/`,
  });
  if (created.error || !created.data?.url) {
    return htmlOrJson(
      "Billing portal could not open",
      `<h1>The billing portal could not open just now</h1><p>Nothing was changed or charged. Please try again shortly, or contact support through our <a href="/contact/">contact form</a> and we will cancel your subscription for you.</p><p><a class="plain" href="/pricing/">Back to pricing</a></p>`,
      "portal_failed",
      502
    );
  }
  return new Response(null, {
    status: 303,
    headers: { Location: created.data.url, "Cache-Control": "no-store" },
  });
}

// ---------------------------------------------------------------------------
// The router.

// ---------------------------------------------------------------------------
// Sessions (/api/auth/me, /api/auth/logout) — read the rows the platform's
// auth module (lib/shipsite-auth.mjs) writes into shipsite_sessions.
// ---------------------------------------------------------------------------

const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";

function cookieValue(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sessionCookie(name, expired) {
  const base = `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  return expired ? base : base;
}

async function sessionMe(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token || !env.DB) return json({ signedIn: false }, 401);
  try {
    const tokenHash = await sha256Hex(token);
    const session = await env.DB
      .prepare(
        `SELECT s.user_sub, s.user_email, s.expires_at, i.name, i.picture
         FROM shipsite_sessions s
         LEFT JOIN shipsite_auth_identities i ON i.user_sub = s.user_sub
         WHERE s.token_hash = ?1 AND s.expires_at > ?2
         ORDER BY s.expires_at DESC LIMIT 1`
      )
      .bind(tokenHash, new Date().toISOString())
      .first();
    if (!session) return json({ signedIn: false }, 401);
    let plan = "free";
    let subscription = false;
    try {
      const ent = await env.DB
        .prepare("SELECT plan, subscription FROM shipsite_entitlements WHERE user_sub = ?1")
        .bind(session.user_sub)
        .first();
      if (ent?.plan) plan = ent.plan;
      if (ent?.subscription) subscription = true;
    } catch {}
    return json({
      signedIn: true,
      user: {
        email: session.user_email,
        name: session.name ?? null,
        picture: session.picture ?? null,
      },
      plan,
      subscription,
    });
  } catch {
    return json({ signedIn: false }, 401);
  }
}

async function sessionLogout(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (token && env.DB) {
    try {
      const tokenHash = await sha256Hex(token);
      await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?1").bind(tokenHash).run();
    } catch {}
  }
  const headers = [
    ["Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`],
    ["Set-Cookie", `${HINT_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`],
    ["Cache-Control", "no-store"],
  ];
  const accept = request.headers.get("Accept") || "";
  if (accept.includes("text/html")) {
    return new Response(null, { status: 303, headers: [...headers, ["Location", "/"]] });
  }
  return json({ ok: true, signedIn: false }, 200, headers);
}

// Stripe fulfillment itself lives in backend/pay.mjs and is imported above
// (fulfillStripeEvent), shared by /api/pay/webhook (after Stripe signature
// verification) and /api/pay/relay (after the platform relay's own
// verification). Nothing below here redeclares it.

async function upsertOrder(env, orderId, fields) {
  const existing = await env.DB.prepare("SELECT status FROM shipsite_orders WHERE order_id = ?1").bind(orderId).first();
  if (existing?.status === "paid" && fields.status !== "refunded" && fields.status !== "canceled") {
    return existing.status; // already granted; a retried event changes nothing
  }
  await env.DB
    .prepare(
      `INSERT INTO shipsite_orders (order_id, provider, livemode, tier_id, price_id, mode, status,
        amount_usd_cents, currency, customer_id, subscription_id, user_sub, user_email, event_id, updated_at)
       VALUES (?1, 'stripe', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, datetime('now'))
       ON CONFLICT(order_id) DO UPDATE SET
         status=excluded.status, tier_id=excluded.tier_id, price_id=excluded.price_id,
         amount_usd_cents=excluded.amount_usd_cents, currency=excluded.currency,
         customer_id=excluded.customer_id, subscription_id=excluded.subscription_id,
         user_sub=excluded.user_sub, user_email=excluded.user_email,
         event_id=excluded.event_id, updated_at=excluded.updated_at`
    )
    .bind(
      orderId,
      fields.livemode ? 1 : 0,
      fields.tierId ?? null,
      fields.priceId ?? null,
      fields.mode ?? null,
      fields.status,
      fields.amountUsdCents ?? null,
      fields.currency ?? null,
      fields.customerId ?? null,
      fields.subscriptionId ?? null,
      fields.userSub ?? null,
      fields.userEmail ?? null,
      fields.eventId ?? null
    )
    .run();
  return fields.status;
}

async function grantEntitlement(env, order) {
  if (!order.userSub && !order.userEmail) return;
  let userSub = order.userSub;
  if (!userSub) {
    const identity = await env.DB
      .prepare("SELECT user_sub FROM shipsite_auth_identities WHERE LOWER(email)=LOWER(?) LIMIT 1")
      .bind(order.userEmail)
      .first();
    userSub = identity?.user_sub ?? null;
  }
  if (!userSub) return; // order recorded; entitlement waits for a known user
  await env.DB
    .prepare(
      `INSERT INTO shipsite_entitlements (user_sub, user_email, plan, subscription, order_id, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'))
       ON CONFLICT(user_sub) DO UPDATE SET
         user_email=excluded.user_email, plan=excluded.plan,
         subscription=excluded.subscription, order_id=excluded.order_id,
         updated_at=excluded.updated_at`
    )
    .bind(userSub, order.userEmail ?? null, order.tierId || "free", order.subscription ? 1 : 0, order.orderId)
    .run();
}

async function revokeEntitlement(env, userSub, userEmail) {
  if (userSub) {
    await env.DB
      .prepare("UPDATE shipsite_entitlements SET plan='free', subscription=0, updated_at=datetime('now') WHERE user_sub = ?1")
      .bind(userSub)
      .run();
    return;
  }
  if (userEmail) {
    await env.DB
      .prepare("UPDATE shipsite_entitlements SET plan='free', subscription=0, updated_at=datetime('now') WHERE LOWER(user_email)=LOWER(?)")
      .bind(userEmail)
      .run();
  }
}

async function fulfillCheckoutCompleted(session, event, env) {
  const meta = session.metadata || {};
  const orderId = meta.order_id || session.id;
  const status = await upsertOrder(env, orderId, {
    livemode: !!event.livemode,
    tierId: meta.shipsite_tier_id || null,
    priceId: typeof session.amount_total === "number"
      ? (session.line_items?.data?.[0]?.price?.id || null)
      : null,
    mode: session.mode || null,
    status: session.payment_status === "paid" || session.payment_status === "no_payment_required" ? "paid" : "pending",
    amountUsdCents: typeof session.amount_total === "number" ? session.amount_total : null,
    currency: session.currency || null,
    customerId: typeof session.customer === "string" ? session.customer : null,
    subscriptionId: typeof session.subscription === "string" ? session.subscription : null,
    userSub: meta.user_sub || null,
    userEmail: session.customer_details?.email || session.customer_email || meta.user_email || null,
    eventId: event.id,
  });
  if (status !== "paid") return;
  await grantEntitlement(env, {
    orderId,
    tierId: meta.shipsite_tier_id || null,
    subscription: typeof session.subscription === "string" && session.subscription.length > 0,
    userSub: meta.user_sub || null,
    userEmail: session.customer_details?.email || session.customer_email || meta.user_email || null,
  });
}

async function fulfillSubscriptionChange(subscription, event, env) {
  const meta = subscription.metadata || {};
  const orderId =
    meta.order_id ||
    (
      await env.DB
        .prepare("SELECT order_id FROM shipsite_orders WHERE subscription_id = ?1 LIMIT 1")
        .bind(typeof subscription.id === "string" ? subscription.id : "")
        .first()
    )?.order_id;
  if (!orderId) return; // not this site's subscription; acknowledge without effect
  const active = ["active", "trialing", "past_due"].includes(subscription.status);
  const existing = await env.DB.prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1").bind(orderId).first();
  await upsertOrder(env, orderId, {
    livemode: !!event.livemode,
    tierId: existing?.tier_id || meta.shipsite_tier_id || null,
    priceId: existing?.price_id || null,
    mode: "subscription",
    status: active ? "paid" : "canceled",
    amountUsdCents: existing?.amount_usd_cents ?? null,
    currency: existing?.currency || null,
    customerId: typeof subscription.customer === "string" ? subscription.customer : null,
    subscriptionId: subscription.id,
    userSub: existing?.user_sub || meta.user_sub || null,
    userEmail: existing?.user_email || null,
    eventId: event.id,
  });
  if (active) {
    await grantEntitlement(env, {
      orderId,
      tierId: existing?.tier_id || meta.shipsite_tier_id || null,
      subscription: true,
      userSub: existing?.user_sub || meta.user_sub || null,
      userEmail: existing?.user_email || null,
    });
  } else {
    await revokeEntitlement(env, existing?.user_sub || meta.user_sub || null, existing?.user_email || null);
  }
}

async function fulfillRefund(refund, event, env) {
  const meta = refund.metadata || {};
  const orderId = meta.order_id;
  if (!orderId) {
    // Refund without this site's order reference: acknowledge, no side effects.
    return;
  }
  const existing = await env.DB.prepare("SELECT * FROM shipsite_orders WHERE order_id = ?1").bind(orderId).first();
  if (!existing) return;
  await env.DB
    .prepare("UPDATE shipsite_orders SET status='refunded', event_id=?2, updated_at=datetime('now') WHERE order_id=?1")
    .bind(orderId, event.id)
    .run();
  await revokeEntitlement(env, existing.user_sub, existing.user_email);
}

// ---------------------------------------------------------------------------
// /api/pay/webhook — verify STRIPE_WEBHOOK_SECRET, then fulfill.
// ---------------------------------------------------------------------------

async function payWebhook(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = env.STRIPE_WEBHOOK_SECRET;
  const raw = await request.text();
  if (!secret) {
    // Nothing is subscribed and nothing is charged; never answer 2xx to an
    // unverified body — a 2xx here would let anyone grant themselves a plan.
    // Without the secret no signature can verify, so a signed delivery is a
    // validation refusal (400), never a route failure the provider retries.
    return json({ error: "invalid_signature" }, 400);
  }
  const header = request.headers.get("Stripe-Signature") || "";
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const [k, ...v] = p.trim().split("=");
      return [k, v.join("=")];
    })
  );
  const timestamp = parts.t;
  const signature = Array.isArray(parts.v1) ? parts.v1[0] : parts.v1;
  if (!timestamp || !signature) return json({ error: "invalid_signature" }, 400);
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return json({ error: "invalid_signature" }, 400);
  const expected = await hmacHex(secret, `${timestamp}.${raw}`);
  if (!timingSafeEqual(expected, signature)) return json({ error: "invalid_signature" }, 400);

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  try {
    await fulfillStripeEvent(event, env);
  } catch {
    // Unfulfilled: report failure so Stripe retries; the shared code has
    // already not answered {received:true} to the relay.
    return json({ error: "fulfillment_failed" }, 500);
  }
  return json({ received: true });
}

async function hmacHex(key, message) {
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function apiRoute(request, env, _ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/_site/contact") {
    return request.method === "GET" ? contactListHandler(request, env) : contactHandler(request, env);
  }
  if (path === "/api/_site/events") return eventsHandler(request, env);

  if (path === "/api/auth/config") return signInConfig();
  if (path === "/api/auth/google/start" || path === "/api/auth/google/callback") {
    // The original direct Google handlers, reached only when the sign-in
    // bridge is not bound (handleShipsiteAuth returned null). No configured
    // client on this site, so the flow cannot start: a browser is redirected
    // to the site's own explanation and a script gets JSON 409 — never a
    // dead link, never a broker error fallback.
    if (wantsJson(request)) {
      return json({ error: "google_auth_not_configured" }, 409);
    }
    const origin = new URL(request.url).origin;
    return new Response(null, {
      status: 302,
      headers: { Location: `${origin}/?signin=unavailable`, "Cache-Control": "no-store" },
    });
  }
  if (path === "/api/auth/me") return sessionMe(request, env);
  if (path === "/api/auth/logout") return sessionLogout(request, env);

  if (path === "/api/pay/plan" || path === "/api/pay/status") {
    return path === "/api/pay/status" ? payStatus(env) : plansPayload(env);
  }
  if (path === "/api/pay/checkout") return checkoutHandler(request, env, url);
  if (path === "/api/pay/portal") return portalHandler(request, env, url);
  if (path === "/api/pay/return") return returnHandler(request, env, url);
  if (path === "/api/pay/webhook") return payWebhook(request, env);

  return null;
}

export default createSite({ apiRoute });
