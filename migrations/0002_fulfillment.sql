-- Stripe fulfillment state, shared by /api/pay/webhook and the platform's
-- /api/pay/relay. Table names start with shipsite_ so the Studio and later
-- platform runs find them beside the kit's own tables.

-- Every Stripe event id already fulfilled: dedupe across both entry points.
CREATE TABLE IF NOT EXISTS shipsite_stripe_events (
  event_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  livemode INTEGER NOT NULL DEFAULT 0,
  processed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per site order, keyed by the order_id checkout metadata carries.
-- The grant (entitlements below) is derived from this row, so a retried or
-- relayed event for an already-paid order changes nothing.
CREATE TABLE IF NOT EXISTS shipsite_orders (
  order_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'stripe',
  livemode INTEGER NOT NULL DEFAULT 0,
  tier_id TEXT,
  price_id TEXT,
  mode TEXT,                -- 'subscription' | 'one_time'
  status TEXT NOT NULL,     -- 'pending' | 'paid' | 'refunded' | 'canceled'
  amount_usd_cents INTEGER,
  currency TEXT,
  customer_id TEXT,
  subscription_id TEXT,
  user_sub TEXT,
  user_email TEXT,
  event_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The buyer's access: written only after the order row commits.
CREATE TABLE IF NOT EXISTS shipsite_entitlements (
  user_sub TEXT PRIMARY KEY,
  user_email TEXT,
  plan TEXT NOT NULL DEFAULT 'free',
  subscription INTEGER NOT NULL DEFAULT 0,
  order_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orders_subscription_id ON shipsite_orders (subscription_id);
