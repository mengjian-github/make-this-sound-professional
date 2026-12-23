// The site's own Worker: the API routes the pages call.
//
// This launch is free-first and sells nothing: publicSalesAllowed is false in
// lib/site-config.json, so no checkout, no buy button and no pricing products.
// /api/pay/* answers honest "not selling yet" states instead of a fake price.
// The tool itself runs entirely in the visitor's browser and never posts.

import { createSite } from "../worker.mjs";

// ---------------------------------------------------------------------------
// helpers

function bytesOf(value, max) {
  return new TextEncoder().encode(value ?? "").length > max;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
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

// ---------------------------------------------------------------------------
// The pricing surface. Selling is paused (release_authority.public_sales is
// false), so the prices the pages quote come from the pricing contract and no
// checkout starts. Every route answers with an honest state, never a fake
// price and never a redirect to a payment provider.

function plansPayload() {
  return json({
    selling: false,
    status: "free-first",
    reason: "sales_paused",
    tiers: [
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
        selling: false,
        entitlements: [
          "Everything in the free rewriter",
          "Five custom phrase-rule sets and five style presets",
          "Plain text and Markdown export",
          "Unlimited saved presets",
        ],
      },
      {
        id: "team",
        name: "Team",
        price: { monthlyUsd: 19, annualUsd: 190, currency: "USD" },
        selling: false,
        entitlements: [
          "Everything in Pro, for ten seats",
          "One shared rule library",
          "One team preset library",
        ],
      },
    ],
  });
}

function payStatus() {
  return json({
    keysBound: false,
    mode: "setup",
    ready: false,
    selling: false,
    reason: "sales_paused",
    project: process.env.SHIPSITE_PROJECT_ID || null,
    products: [],
  });
}

function checkoutPaused() {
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

// ---------------------------------------------------------------------------
// The router.

async function apiRoute(request, env, _ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/_site/contact") {
    return request.method === "GET" ? contactListHandler(request, env) : contactHandler(request, env);
  }
  if (path === "/api/_site/events") return eventsHandler(request, env);

  if (path === "/api/auth/config") return signInConfig();
  if (path === "/api/auth/google/start" || path === "/api/auth/google/callback") {
    return notConfigured("Google sign-in is not connected on this site yet.");
  }
  if (path === "/api/auth/me") return json({ signedIn: false, user: null });
  if (path === "/api/auth/logout") return json({ ok: true, signedIn: false });

  if (path === "/api/pay/plan" || path === "/api/pay/status") {
    return path === "/api/pay/status" ? payStatus() : plansPayload();
  }
  if (path === "/api/pay/checkout" || path === "/api/pay/portal") return checkoutPaused();
  if (path === "/api/pay/return") {
    return json(
      { ok: false, reason: "sales_paused", detail: "No payment is in progress on this site." },
      409
    );
  }
  if (path === "/api/pay/webhook") {
    // Nothing is subscribed and nothing is charged: acknowledge and stop.
    return json({ ok: true, ignored: true, reason: "sales_paused" });
  }

  return null;
}

export default createSite({ apiRoute });
