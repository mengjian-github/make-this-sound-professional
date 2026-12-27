-- Binds each pending order row to the exact Stripe checkout session created
-- for it, before the buyer is redirected, so /api/pay/return can retrieve
-- that same session server-side and never trust a query string alone.
ALTER TABLE shipsite_orders ADD COLUMN checkout_ref TEXT;
