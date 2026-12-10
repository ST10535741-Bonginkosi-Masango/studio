-- A short retry delay allows a payment notification to arrive before a new handoff.
ALTER TABLE orders ADD COLUMN last_payment_handoff INTEGER;
