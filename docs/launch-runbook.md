# STUDIO launch runbook

**Purpose:** A controlled checklist for moving the storefront from development to an owner-approved public launch.

**Current rule:** Keep the site in test mode. No live payment activation, production migration, or real customer order is authorised by this document.

## 1. Owner information and business identity

Record the exact approved details. Leave fields blank until the owner supplies them.

- [ ] Official trading/business name: **PENDING**
- [ ] Approved customer-support email: **PENDING**
- [ ] Approved WhatsApp/phone number: **PENDING**
- [ ] Business address or service area, if it must be published: **PENDING**
- [ ] Social profile URLs: **PENDING**
- [ ] Person responsible for customer enquiries and order exceptions: **PENDING**

## 2. Product catalogue approval

For every product, obtain written approval for:

- [ ] Product title and customer-facing description.
- [ ] Final image files and permission to sell the depicted work as prints.
- [ ] Accurate image description for accessibility, or confirmation that an image is decorative.
- [ ] Available print sizes and whether each size is framed or unframed.
- [ ] Final price for each option, including any size or framing surcharge.
- [ ] Edition type, edition limit, stock/availability and any authenticity certificate.
- [ ] Confirmation that the displayed product is actually available to fulfil.

Do not treat values currently present in source code as approved commercial prices.

## 3. Fulfilment and customer support

- [ ] Delivery locations/areas: **PENDING**
- [ ] Courier or delivery provider: **PENDING**
- [ ] Delivery fee calculation and who pays it: **PENDING**
- [ ] Collection option and collection location, if offered: **PENDING**
- [ ] Production/printing lead time: **PENDING**
- [ ] Dispatch and estimated delivery time: **PENDING**
- [ ] Packaging standard and damaged/lost parcel process: **PENDING**
- [ ] Returns, refunds, cancellations and order-change rules: **PENDING**
- [ ] Customer order-update process and responsible person: **PENDING**

## 4. Payment readiness

- [ ] Owner confirms the payment provider and owns the merchant account.
- [ ] Merchant verification/KYC is complete.
- [ ] Settlement account and business details are verified by the owner.
- [ ] Sandbox credentials are configured through the deployment secret store.
- [ ] The non-production `wrangler.jsonc` selects `PAYFAST_MODE=sandbox`. The production `wrangler.production.jsonc` selects `PAYFAST_MODE=live`, and `npm run deploy:production` uses that production configuration. The production deploy is therefore a live-payment cutover, not a sandbox deployment.
- [ ] Before any production deploy, the owner has explicitly approved live operation and the authorised operator has verified the live merchant credentials, passphrase, site URL and ITN configuration in the secret manager. Never deploy first and configure credentials afterwards.
- [ ] Successful, cancelled, failed and delayed payment scenarios have been tested.
- [ ] Server-side payment verification and order-state handling have been reviewed.
- [ ] Owner explicitly authorises the production live-mode cutover in writing.
- [ ] Live credentials are entered by an authorised owner/operator into the secret manager before the production deployment; never committed to Git.
- [ ] The production release is reviewed as a separate change, with a recorded commit and rollback plan.

**Do not** use a developer's personal merchant account, paste credentials into chat, commit secrets, or switch to live mode as part of routine testing.

## 5. Legal and privacy content

The owner must supply or approve the business-specific content and obtain appropriate advice where needed.

- [ ] Privacy notice covering personal information collected, purposes, recipients, retention and contact route.
- [ ] Terms of sale and website-use terms.
- [ ] Delivery and fulfilment policy.
- [ ] Returns, refunds and cancellation policy.
- [ ] Business identity and contact details required on customer-facing pages.
- [ ] Cookie/analytics disclosures if applicable.
- [ ] POPIA handling, access controls, retention and deletion process reviewed.

Do not publish placeholder legal copy as if it were an approved policy.

## 6. Technical release gates

- [ ] PR #7 payment/checkout work is merged and its final diff reviewed.
- [ ] This launch-readiness branch is updated to the latest release base and the payment-recovery workstream is independently reviewed and integrated.
- [ ] No unresolved critical/high security findings remain, including after the separate payment-recovery work is integrated.
- [ ] Automated tests pass.
- [ ] Production build passes.
- [ ] Dependency audit reviewed; any accepted exception is documented.
- [ ] Database migration files 0001–0005 are reviewed, and the remote migration history is verified. Any production migration is backed up and approved separately; this runbook does not authorise applying it.
- [ ] Mobile, tablet and desktop browser checks pass.
- [ ] Keyboard-only and screen-reader spot checks completed.
- [ ] Contact route reaches the approved destination.
- [ ] Product images, prices, sizes and stock states match owner approval.
- [ ] Sandbox payment and notification tests pass.
- [ ] Monitoring, error reporting and rollback owner are identified.

## 7. Final owner sign-off

Before enabling real purchases, obtain a written approval that confirms:

- [ ] Catalogue, product images, descriptions and prices are correct.
- [ ] Delivery, returns, refunds and privacy content is approved.
- [ ] Customer support and order notifications reach the right people.
- [ ] The site has been reviewed on mobile and desktop.
- [ ] Sandbox checkout has been demonstrated and accepted.
- [ ] Live payment activation is explicitly authorised.
- [ ] The owner understands who maintains the site and handles customer issues.

**Approver:** ____________________  
**Role:** ____________________  
**Approval date:** ____________________  
**Approved release/commit:** ____________________

## 8. Launch-day sequence

1. Confirm all gates above are complete and record the release commit.
2. Confirm the production backup and rollback procedure.
3. Confirm that the owner has approved the live cutover and that live merchant secrets are present in the secret manager.
4. Deploy the approved release using the production configuration; this switches the application to PayFast live mode.
5. Verify the live site, navigation, contact route and product catalogue without creating an unauthorised charge.
6. Run only the production smoke checks explicitly approved by the owner; use sandbox for payment-flow demonstrations.
7. Monitor payment-provider events, order records, support inbox and application errors.
8. If checkout, order integrity, privacy or payment verification fails, disable new purchases and follow the rollback/incident process.

## 9. Handover

- [ ] Owner receives the repository and deployment access they need.
- [ ] Secrets are held by the owner/authorised operator in the hosting secret manager.
- [ ] Backup, restore and rollback steps are documented.
- [ ] Support contact and escalation route are known.
- [ ] Maintenance responsibility and update cadence are agreed.
