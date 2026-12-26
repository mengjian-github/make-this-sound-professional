-- Refund dedupe and the provider references fulfillment matches orders by.

ALTER TABLE shipsite_orders ADD COLUMN provider_session_id TEXT;
ALTER TABLE shipsite_orders ADD COLUMN payment_intent TEXT;

CREATE TABLE IF NOT EXISTS shipsite_refunds (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  amount_usd_cents INTEGER,
  event_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
