ALTER TABLE orders ADD COLUMN checkout_key TEXT;
ALTER TABLE orders ADD COLUMN request_digest TEXT;
CREATE UNIQUE INDEX idx_orders_checkout_key ON orders(checkout_key);
CREATE UNIQUE INDEX idx_orders_payment_reference ON orders(payment_reference)
  WHERE payment_reference IS NOT NULL;
