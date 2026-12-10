-- Record the last definitive cancellation so a duplicate ITN cannot
-- release a newer payment handoff.
ALTER TABLE orders ADD COLUMN last_cancelled_payment_id TEXT;
