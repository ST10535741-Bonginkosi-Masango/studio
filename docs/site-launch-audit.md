# STUDIO storefront launch audit

**Status:** Re-audited against merged PR #7  
**Current main:** `2a3c91abb68640f8eac3ed303272ee49be10d1a9`  
**Audit branch:** `audit/site-launch-readiness`

This audit is based on the current `main` after PR #7 merged. The separate payment-handoff recovery work is being developed on `fix/payment-handoff-recovery`; PR #8 does not modify that branch or its checkout/order files.

## Findings and current disposition

### P1 — Contact/enquiry route remains unavailable

**Evidence:** `src/pages/contact.astro` still displays “Contact email to be configured.” Its client script disables every form control and announces that online enquiries are unavailable. There is no configured submission destination in this page.

**Customer impact:** Visitors cannot send print, booking, collaboration or general enquiries. This is a direct customer-support and sales blocker.

**Required resolution:** Obtain the owner's approved destination and implement/test a real server-side enquiry handler or an explicitly approved alternative such as a working mail link. Do not invent the business email or publish an untested form. Until resolved, show a clear owner-approved contact method or keep the form explicitly unavailable.

### P2 — Gallery alternative text improved; owner content review remains

**Previous evidence:** The original implementation generated generic numbered alt text for all 61 images.

**Current evidence:** `src/pages/gallery.astro` now defines individual descriptions for 30 photography images and 31 double-exposure images, passes each description to its image's `alt` attribute, and exposes accessible collection filters with button state.

**Disposition:** The generic-alt defect is resolved in code. The descriptions should still be reviewed by the photographer/owner for accuracy and preferred wording. Do not replace them with guesses or filename-based descriptions. Informative home, About and product images also have text alternatives; verify their accuracy during owner content approval.

### P2 — Cart storage failures now produce customer-facing feedback

**Previous evidence:** The earlier product page wrote directly to local storage without a visible error path.

**Current evidence:** Product add-to-cart uses `window.studioCart.update(...)` inside a try/catch and displays a clear message if storage cannot be saved. Invalid saved-cart state has a repair route. The shared cart store preserves a separate authoritative key and avoids silently treating malformed state as a clean cart.

**Disposition:** The specific unhandled product-page write path is addressed. Browser testing is still required for blocked storage, malformed values, quota/security errors, multiple tabs and cart reconciliation. The separate payment-recovery branch owns its own checkout/order retry behaviour and must be reviewed independently before release.

## Accessibility and responsive review

- Shared layout declares `lang="en"`, a viewport meta tag, page title and description.
- Global CSS includes visible focus styling, reduced-motion handling and responsive breakpoints.
- Home, About, Shop, Gallery and Contact pages contain responsive layout rules; Gallery now has keyboard-operable collection filter buttons and image-specific alternatives.
- PR #8 adds a skip link to the main content, current-page navigation semantics, and a branded 404 page.
- The skip link and navigation additions have not yet been visually or screen-reader tested against the merged theme. Manual checks remain required at narrow mobile, typical mobile, tablet and desktop widths, at 200% zoom, and with keyboard-only navigation.
- Confirm contrast in both light and dark colour schemes. Do not treat source inspection as a substitute for browser checks.

## Production configuration and payment safety

**Important:** `wrangler.jsonc` sets `PAYFAST_MODE=sandbox`, while `wrangler.production.jsonc` sets `PAYFAST_MODE=live`. The `deploy:production` npm script explicitly uses `wrangler.production.jsonc`, and the payment creation/ITN handlers select the live PayFast endpoints when the mode is `live`. A production deployment is therefore a live-payment cutover.

- Do not run `npm run deploy:production` or enable real purchases without the owner's explicit written approval.
- Confirm the owner's merchant account, verification, site URL, secrets and notification configuration through the authorised secret manager before deploying the production configuration; do not deploy first and configure credentials afterwards.
- Never put merchant keys or passphrases in source control or chat.
- Keep payment-recovery code review and tests coordinated with the separate `fix/payment-handoff-recovery` workstream.

## Database migrations

The repository contains migrations `0001` through `0005` for order tables, checkout idempotency, payment handoff tracking, delivery revision and rejected checkout keys. The production Wrangler configuration points its D1 binding at `./migrations`.

**This audit does not establish which migrations have been applied to the remote production database.** Check the remote migration history with the authorised operator before any future release. Do not apply, roll back or otherwise mutate production migrations as part of PR #8.

## CI and automated validation

The CI workflow runs Node.js 22, `npm ci`, `npm audit --audit-level=high`, `npm test` and `npm run build`.

- The previous PR #8 head had a successful CI run before being updated to the PR #7 merge.
- The new merge commit must receive a fresh PR CI run; do not reuse the earlier green result as proof for the new tree.
- Browser/device checks, contact delivery verification, production secret verification, remote migration status and owner sign-off are manual gates.

## Release blockers and manual checks

1. Obtain and verify the approved contact destination; make the contact route usable.
2. Obtain owner approval for product catalogue, image descriptions, pricing, fulfilment and policy content.
3. Review the payment-recovery branch/PR independently; confirm all recovery and order-integrity tests pass after integration.
4. Verify production PayFast configuration and required secrets with the owner. Keep live mode disabled until written launch approval.
5. Verify remote D1 migration history; do not apply production migrations without a separate approved change.
6. Run the fresh CI checks on the updated PR #8 head.
7. Complete mobile/tablet/desktop, keyboard, screen-reader, reduced-motion and contrast checks.
8. Demonstrate the complete customer journey in a non-production environment and record evidence.
9. Obtain written owner approval and document rollback/monitoring responsibility.

## Scope and safety

PR #8 is limited to launch documentation, public-site accessibility/navigation, responsive storefront review and customer-facing readiness. It does not merge itself, deploy production, apply production migrations, enable live payments or create real transactions.
