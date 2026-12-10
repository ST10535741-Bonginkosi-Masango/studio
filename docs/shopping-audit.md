<!-- coderabbit-ai-generated:v1 -->

# STUDIO shopping audit

## Results

| Concern | Finding and change | Verification |
| --- | --- | --- |
| Bad connection | Checkout, status lookup and PayFast notification validation had no application timeout. A failed lookup enabled an editable cart even though submission still targeted the pending reference. Bound waits and keep an unknown order locked until a fresh lookup succeeds. | Chromium interrupted an order request and aborted a saved-order lookup. The retry reused its key; the failed lookup kept submission disabled. |
| Dark mode | Fixed light surfaces and dark text ignored the system preference. Shared palette variables now set text, surfaces, native control scheme and error colours. | Chromium dark preference changed the checkout background to RGB 32/31/28. |
| Big text | Pixel font sizes ignored the browser's base font size. Converted storefront type to rem sizes, retained fluid headings and allowed long text to wrap. | Doubling the root font increased checkout labels from 13 to 26 CSS pixels. |
| Charged twice | Each order POST allocated a new reference. Pending orders could also issue simultaneous payment forms; ITNs were atomic per order but had no cross-order uniqueness constraint. Store a checkout key and normalized request digest with the original batch; atomically claim a two-minute payment handoff and enforce unique PayFast references. Existing API callers without a key retain one-order-per-POST behavior. | Two concurrent requests against local D1 produced HTTP 201 and 200, one reference, one item and a R350 total. Handler tests cover payment retry delay, paid-order rejection, ITN replay and reference reuse. |
| Save is lost | Cart persistence already existed. Its add button did not handle write failure; delivery drafts were only in the DOM. Report failed writes and restore drafts from tab session storage. Clear the draft after order creation and link the saved order from the cart. | Browser simulated a quota failure, restored saved fields and checked cleanup after creation. No payment credentials or card data are stored. |
| Back wipes it | History restoration could retain a stale cart or disabled payment button. Refresh cart state on history/storage events and recheck checkout and confirmation on restoration from the browser cache. | Chromium Back, Forward and reload preserved the synthetic name and cart. |
| Long name | The HTML name limit was 100, but the server silently truncated longer values. Checkout also accepted email up to 254 characters while payment creation rejected more than 100. Reject excessive lengths before D1; align checkout email with payment. D1 uses TEXT and needs no name-column change. | Handler tests accept 100 name characters, reject 101, and reject overlong email. |
| Rotate | No checkout-specific rotation failure was reproduced in Chromium. Existing responsive breakpoints remain. | Checkout at 320×640 and 640×320 with 200% root type had no horizontal document overflow. Physical-device keyboards and native orientation changes were not tested. |
| Script in name | No HTML execution path found in shopping flow. Customer data uses bound SQL parameters, form values and text nodes. The order lookup excludes customer details. | Restored markup-like name remained literal text. Inspection found no HTML insertion sink in the application source. |

## Files and checks

- Database: migrations/0002_checkout_retries.sql and migrations/0003_payment_handoff.sql.
- Routes: src/pages/api/orders.js, src/pages/api/payments/create.js and src/pages/api/payments/itn.js.
- Shopping pages: cart, checkout, order-confirmation, product/[slug] and shop. Shared typography and palette: src/styles/global.css and the about, contact, gallery and index pages.
- Regression coverage: test/checkout.test.js runs the actual route handlers on transactional SQLite with synthetic merchant data and an isolated validation response. scripts/check-shopping.py exercises the shared Chromium browser against a local dev server and a clean test profile.
- npm test: 11 passed. npm run build: passed. npm audit --audit-level=high: zero known vulnerabilities reported. Local D1 migrations and python scripts/check-shopping.py passed.

## Before deployment

Apply both D1 migrations before serving the new routes. If existing rows share a non-null payment reference, the unique-index migration will fail intentionally. Reconcile those rows against merchant records before proceeding; do not delete payment evidence or disable uniqueness.

A checkout key covers retries of the same checkout attempt. Independently started checkouts have independent keys. The handoff delay closes the simultaneous-request race; it does not prove a payment has failed. A previously issued form can remain open, or a successful ITN can arrive late. Do not retry an uncertain charge based on the timer alone. Enforcing a single outstanding handoff until reconciliation would change how abandoned sandbox payments can be retried.

No real transaction, hosted sandbox payment, or externally delivered ITN was performed. Provider verification requires configured sandbox credentials, a matching HTTPS origin and a reachable callback. Local tests exercise signature, source IP, merchant, provider validation, amount, COMPLETE status and database protections; they do not certify PayFast's own processing behavior.
