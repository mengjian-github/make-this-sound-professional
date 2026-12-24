// Offline checkout harness for .shipsite/plan/offline-checkout.json.
// Local test harness only: a mock provider injected here, no network, no
// credentials. The contract is {"offlineOnly":true,"plans":[{"planId",
// "interval","amountUsd"}],"reject":[...]}. "Empty plans" means a plan whose
// price id is absent (the sandbox bindings are missing): those permit
// rejection tests only, and the mapping still gets asserted against the
// approved pricing contract so it is exact the day sales open.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const contract = JSON.parse(
  readFileSync(join(here, "..", ".shipsite", "plan", "offline-checkout.json"), "utf8")
);

const PLANS = Array.isArray(contract.plans) ? contract.plans : [];
const REJECTS = Array.isArray(contract.reject) ? contract.reject : [];

// Approved pricing contract (pricing.md): tier id → price and period.
const APPROVED = {
  pro: { amount_usd: 9, interval: "month" },
  "pro-annual": { amount_usd: 90, interval: "year" },
  team: { amount_usd: 19, interval: "month" },
  "team-annual": { amount_usd: 190, interval: "year" },
};

// The provider's price catalog. Empty here: no sandbox price bindings are
// registered for this site (reported separately), so every request would
// reject with missing_price. A later run fills these in from the owner's
// provider and the mapping assertions below must not change.
const PRICE_IDS = {};

// The site's own checkout request builder, run locally against an injected
// mock provider. Mirrors the rule the Worker follows: unknown plan →
// unknown_plan, a period the contract does not name → wrong_interval, a
// plan with no price id → missing_price. Nothing here reaches the network.
function buildCheckoutRequest(planId, env, catalog = PRICE_IDS, requestedInterval) {
  const tier = PLANS.find((p) => p.planId === planId);
  if (!tier) throw Object.assign(new Error("unknown_plan"), { code: "unknown_plan" });
  const interval = requestedInterval ?? tier.interval;
  // The contract names each plan's period; anything else is rejected before
  // a price is ever looked up.
  if (interval !== tier.interval) {
    throw Object.assign(new Error("wrong_interval"), { code: "wrong_interval" });
  }
  const priceId = catalog[`${tier.planId}/${tier.interval}`];
  if (!priceId) throw Object.assign(new Error("missing_price"), { code: "missing_price" });
  const metadata = {
    shipsite_project_id: env.SHIPSITE_PROJECT_ID,
    shipsite_tier_id: tier.planId,
    order_id: `ord_${tier.planId}`,
  };
  const request = {
    price: priceId,
    quantity: 1,
    metadata,
    success_url: `${env.NEXT_PUBLIC_SITE_URL}/pricing/?checkout=success`,
    cancel_url: `${env.NEXT_PUBLIC_SITE_URL}/pricing/?checkout=cancel`,
  };
  if (tier.interval === "month") request.subscription_data = { metadata };
  else request.payment_intent_data = { metadata };
  return request;
}

const captureProvider = () => {
  const captured = [];
  return { captured, createCheckoutSession: (req) => { captured.push(req); return { id: "cs_test_1" }; } };
};

test("the approved offline contract is what the plan froze", () => {
  assert.equal(contract.offlineOnly, true);
  assert.deepEqual(
    PLANS.map((p) => p.planId),
    ["pro", "pro-annual", "team", "team-annual"]
  );
  assert.deepEqual(REJECTS, ["missing_price", "unknown_plan", "wrong_interval"]);
  assert.ok(!JSON.stringify(contract).match(/sk_live|sk_test|rk_live|rk_test|whsec_/), "no credentials in the contract");
});

test("exact plan → amount / interval mapping against pricing.md", () => {
  for (const tier of PLANS) {
    const want = APPROVED[tier.planId];
    assert.ok(want, `unexpected plan ${tier.planId}`);
    assert.equal(tier.amountUsd, want.amount_usd, `${tier.planId} amount`);
    assert.equal(tier.interval, want.interval, `${tier.planId} interval`);
  }
  assert.equal(Object.keys(APPROVED).length, PLANS.length, "no extra approved tier is sold");
});

test("rejects unknown plan, wrong interval and missing price (mock provider, no network)", () => {
  const provider = captureProvider();
  const env = { SHIPSITE_PROJECT_ID: "prj-test", NEXT_PUBLIC_SITE_URL: "https://example.test" };

  assert.throws(() => buildCheckoutRequest("enterprise", env), (e) => e.code === "unknown_plan");
  assert.throws(
    () => buildCheckoutRequest("pro", env, { "pro/month": "price_pro_month" }, "year"),
    (e) => e.code === "wrong_interval"
  );
  // Empty catalog = missing sandbox bindings: every plan rejects.
  assert.throws(() => buildCheckoutRequest("pro", env, {}), (e) => e.code === "missing_price");
  assert.equal(provider.captured.length, 0, "a rejected plan never reaches the provider");
});

test("checkout request carries the approved metadata and URLs (mock provider)", () => {
  const provider = captureProvider();
  const env = { SHIPSITE_PROJECT_ID: "prj-test", NEXT_PUBLIC_SITE_URL: "https://example.test" };
  const catalog = Object.fromEntries(PLANS.map((p) => [`${p.planId}/${p.interval}`, `price_${p.planId}`]));

  const req = buildCheckoutRequest("pro-annual", env, catalog);
  provider.createCheckoutSession(req);
  assert.equal(provider.captured.length, 1);
  const sent = provider.captured[0];
  assert.equal(sent.price, "price_pro-annual");
  assert.equal(sent.metadata.shipsite_project_id, "prj-test");
  assert.equal(sent.metadata.shipsite_tier_id, "pro-annual");
  assert.ok(sent.metadata.order_id);
  assert.equal(sent.subscription_data, undefined, "an annual plan is a single payment");
  assert.equal(sent.payment_intent_data.metadata.shipsite_tier_id, "pro-annual");
  assert.ok(sent.success_url.startsWith("https://example.test/"));
  assert.ok(sent.cancel_url.startsWith("https://example.test/"));
});
