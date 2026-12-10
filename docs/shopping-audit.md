<!-- coderabbit-ai-generated:v1 -->

# STUDIO shopping audit

## Results

| Concern | Finding and change | Verification |
| --- | --- | --- |
| Bad connection | Checkout, status lookup and PayFast notification validation had no application timeout. A failed lookup enabled an editable cart even though submission still targeted the pending reference. Bound waits and keep an unknown order locked until a fresh lookup succeeds. | Chromium interrupted an order request and aborted a saved-order lookup. The retry reused its key; the failed lookup kept submission disabled. |
| Dark mode | Fixed light surfaces and dark text ignored the system preference. Shared palette variables now set text, surfaces, native control scheme and error colours. | Chromium dark preference changed the checkout background to RGB 32/31/28. |
| Big text | Pixel font sizes ignored the browser's base font size. Converted storefront type to rem sizes, retained fluid headings and allowed long text to wrap. | Doubling the root font increased checkout labels from 13 to 26 CSS pixels. |
| Charged twice | Each order POST allocated a new reference. Pending orders could also issue simultaneous payment forms; ITNs were atomic per order but had no cross-order uniqueness constraint. Store a checkout key and normalized request digest with the original batch; atomically claim a single outstanding payment handoff and enforce unique PayFast references. Existing API callers without a key retain one-order-per-POST behavior. | Two concurrent requests against local D1 produced HTTP 201 and 200, one reference, one item and a R350 total. Handler tests cover payment retry delay, paid-order rejection, ITN replay and reference reuse. |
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

## Live PayFast cutover

- The default `wrangler.jsonc` and local development remain in sandbox mode. The dedicated `wrangler.production.jsonc` sets `PAYFAST_MODE=live`; the explicit `npm run deploy:production` command builds and deploys that production configuration to the existing `studio` Worker.
- Replace the Worker secrets `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY`, and `PAYFAST_PASSPHRASE` with the merchant's live-account values. Never put these values in Git, chat, or the Wrangler vars block.
- Live checkout and ITN validation use PayFast's production endpoints. The ITN handler retains PayFast's published source-IP checks and verifies the signed notification with PayFast before recording a payment.
- Do not run a real-money test transaction as a substitute for sandbox verification. PayFast states that live test transactions incur the normal agreed transaction fees, which are not refundable.
- Before enabling customer traffic, the merchant account owner must confirm the live credentials and account readiness. A successful CI run is not evidence that the merchant credentials or externally delivered ITNs work.

## Before deployment

Apply both D1 migrations before serving the new routes. If existing rows share a non-null payment reference, the unique-index migration will fail intentionally. Reconcile those rows against merchant records before proceeding; do not delete payment evidence or disable uniqueness.

A checkout key covers retries of the same checkout attempt. Independently started checkouts have independent keys. The handoff delay closes the simultaneous-request race; it does not prove a payment has failed. A previously issued form can remain open, or a successful ITN can arrive late. Do not retry an uncertain charge based on the timer alone. Enforcing a single outstanding handoff until reconciliation would change how abandoned sandbox payments can be retried.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d7e954da8b4a51c343fa21dee3ccfeea061a8a6792505f608f297d55d5ef5602 -->

No real transaction, hosted sandbox payment, or externally delivered ITN was performed. Provider verification requires configured sandbox credentials, a matching HTTPS origin and a reachable callback. Local tests exercise signature, source IP, merchant, provider validation, amount, COMPLETE status and database protections; they do not certify PayFast's own processing behavior.

## PR #5 follow-up

- Delivery corrections on a lost-response retry update the existing pending order only when it has never issued a payment handoff. The update and payment claim check the saved digest, so payment creation cannot issue a form using a stale customer snapshot. If items differ or delivery changes cannot safely be applied, checkout keeps the draft and cart and stops before payment.
- Recovery returns D1's saved items and total even if the live catalogue removed or repriced a print. Checkout asks the shopper to review the recovered order before continuing. The browser remembers the submitted basket and deducts saved quantities by product and size, preserving unrelated lines and excess quantities.
- The gallery uses a lighter red on dark backgrounds. The browser regression check verifies at least 3:1 for both large headings in dark mode.

### Deployment and rollback

1. Before accepting traffic, check the production D1 migration list and existing non-null payment references for duplicates. Reconcile duplicates with merchant records, apply migrations 0002 and 0003 to the intended database, and confirm the checkout-key and payment-reference unique indexes and handoff column are present. No production database action was performed during this audit.
2. Keep the applied migrations and order data on rollback. A build predating these fixes can ignore checkout keys, issue payment forms without claiming a handoff, or discard corrected drafts. Do not route checkout traffic to it.
3. Prefer a forward fix or a known compatible build containing these protections. If neither is available, use an upstream maintenance rule to block order creation and payment creation (`POST /api/orders` and `POST /api/payments/create`, including trailing-slash aliases and every reachable hostname) before serving any older storefront. Keep the compatible ITN handler and status lookup running to process already issued payments. If the direct Worker hostname bypasses the maintenance rule, do not switch that Worker to the old build.
4. Verify that creation and handoff are blocked while status lookup and ITN routing still reach the compatible handlers. Reconcile pending orders against PayFast before reopening, then check the retry, correction, handoff and notification paths on a configured sandbox. Do not reuse live credentials or place real transactions for this check.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:1fb842c7650c344607b1d219880b9a010dd6450d79a8b6a79f7ef33e631e62ac -->

Follow-up checks: 13 tests passed, the production build passed, local D1 applied or confirmed both migrations and recovered a corrected order under its original reference, and the Chromium checks passed. The dependency files are unchanged from the previous audit.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c36b79bdec4f98392eabbef0705a76ccc1ca19122a7cad62d3b2854b56dcf66d -->

Hosted PayFast behavior, physical-device rotation, and production migration checks remain unverified.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:cb80f123f0055ce3035e5f70eb5ee848162c3fc075a852b3d8a3c02e9c7d6822 -->

## PR #7 review follow-up

- Fresh receipt tabs use the guest cookie to retrieve a private, uncached delivery snapshot. They show the saved details and require confirmation before enabling payment. A correction that lands after review invalidates the digest and sends the shopper back to review. Order status without the review option still omits delivery and contact data.
- Cart items and reconciliation history are stored separately from the legacy key. The new cart imports added quantities from old product tabs and preserves the new cart when a legacy writer replaces its own key. Reload old pages for removal and quantity editing. The repair action retains readable items and reconciliation records and runs under the cart lock.
- Apply migration `0005_rejected_checkout_keys.sql` after `0002`–`0004` before enabling these handlers. A database trigger fences late writes for a key the server has definitively rejected. Retain the retired keys and trigger across rollbacks: deleting retired keys could let an older request save an order. An ambiguous response leaves the frozen checkout attempt in place.

### Static analysis disposition

- Python subprocess: resolve the test CLI path up front and pass arguments without a shell. The remaining command-injection findings are false positives: callers pass test-authored JS and CLI arguments; no request, repository, or customer input is forwarded to the subprocess.
- JavaScript command execution: the receiver is Node's SQLite `DatabaseSync.exec`, which runs SQL from the repository migration fixtures against an in-memory database. It does not invoke a process or shell.
- MD5: the test fixture constructs the existing PayFast wire signature to exercise valid and invalid notifications. It is not password hashing or a security choice made by the test. The checkout and ITN protocol code is unchanged.
- CSS: corrected the three reported declaration spacing errors.
- SQL: Squawk's concurrent-index and integer findings use PostgreSQL assumptions. Cloudflare D1 uses SQLite, where `CREATE INDEX CONCURRENTLY` is unavailable and `INTEGER` supports signed 64-bit values. Preserve the index preflight and maintenance controls above.

## Checkout security and concurrency follow-up

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8342b5b25ff1ff557de98bd43acf7b6b6856bc28feda49da46ba9d84fa2bff37 -->

The revision checks below supersede the earlier correction flow. Deployment and rollback controls above still apply: block order writes and payment creation on every hostname during maintenance, and keep the compatible ITN handler available for payments already issued.

<!-- /coderabbit-ai-generated:v1 -->

- Order creation and its unique-key conflict path are now read-only on replay. A differing delivery draft gets a conflict and remains editable. On explicit confirmation the browser sends PATCH with the checkout key and the observed delivery revision. D1 increments that revision atomically only before the first handoff. An identical concurrent correction returns the saved result; a different stale correction cannot overwrite it.
- Cart edits and recovery share an origin-wide Web Lock. One localStorage write records both the remaining quantities and the reconciled order reference. Recovering the same order in a second browsing context cannot subtract quantities again. An interrupted cleanup can resume from the saved tab marker. A browser unable to persist a change reports it to the shopper.
- The catalogue determines unit prices, surcharges and totals. The API limits integer quantities to 1–20 and rejects duplicate product/size lines. Payment creation reads the saved D1 total. The repository implements no coupon stacking, discount redemption, inventory counter or stock deduction; there is no redemption or inventory transaction to race.
- A receipt reference previously permitted access to the order summary and the signed payment fields, including the customer's name and email. Guest status and payment creation now match both the reference and a checkout credential in a Secure, HttpOnly, host-only cookie. There is no customer account/list endpoint. Keep checkout keys secret: possession authorizes same-attempt recovery. The status response excludes customer contact and delivery fields.
- The PayFast ITN route verifies the signature, source, merchant, provider response, currency, gross amount and COMPLETE status before an atomic pending-to-paid transition. Repeat notifications for the same transaction are acknowledged; a payment reference cannot settle another order. The one-time handoff claim does not prove that a previous hosted payment failed. Never clear it after a timeout or browser cancellation: an already-issued PayFast form may still be usable.
- Deployment: apply migrations 0002, 0003 **and 0004_delivery_revision.sql** before deploying. Verify the delivery_revision column alongside the previous indexes and handoff column. Require HTTPS. Roll forward with compatible handlers; maintenance must block PATCH as well as POST to the order route. Do not serve older receipt/payment handlers that accept a reference without the checkout credential. A pre-upgrade tab retaining its secret attempt key can recover its cookie. A reference alone, an expired cookie (30 days), or a different browser requires assisted order recovery; verify the customer independently before providing assistance.


<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->


<!-- /coderabbit-ai-generated:v1 -->


## Pending payment recovery follow-up

- The order-status API returns a boolean indicating whether a PayFast handoff has already been issued. It does not expose the signed fields or the handoff timestamp.
- Once a handoff is recorded, checkout and the order-confirmation page do not offer another payment attempt. The customer is told to refresh the order status and contact STUDIO for manual reconciliation if payment is not confirmed. Network failures and malformed handoff responses are treated as ambiguous; the browser must not assume that no form was issued.
- The browser stores only the pending order reference in localStorage so the cart can link back to the order after the checkout tab is closed. This reference is not authorization. The order API continues to require the existing Secure, HttpOnly, host-only checkout cookie; never move that credential or signed PayFast fields into localStorage.
- A paid order clears the browser's durable pending-order reference on the confirmation page or when recovered through checkout. The cart remains available independently of the pending-order status link.
- The handoff claim remains permanent for that order, including after a long delay. Manual reconciliation is required before any operational decision about an unpaid pending order; do not reset the claim merely to make the retry button work.
- Regression tests cover an interrupted/abandoned handoff, persistence of the pending state after a long delay, second-handoff rejection, and recovery of the unpaid order through the checkout cookie. Browser UI checks verify the durable reference link and non-retry messaging.
