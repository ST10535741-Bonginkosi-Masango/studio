-- Prevent an older, delayed submission from saving after a key is rejected.
CREATE TABLE rejected_checkout_keys (
  checkout_key TEXT PRIMARY KEY NOT NULL
);

CREATE TRIGGER reject_retired_checkout_key
BEFORE INSERT ON orders
WHEN EXISTS (SELECT 1 FROM rejected_checkout_keys WHERE checkout_key = NEW.checkout_key)
BEGIN
  SELECT RAISE(ABORT, 'Rejected checkout key');
END;
