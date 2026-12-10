# STUDIO customer journey test plan

**Status:** Test plan prepared; execution not yet recorded.  
**Environment:** Local/staging first. Use sandbox payment credentials only.  
**Rule:** Never use real customer data or live payment credentials for test cases.

## Test record

For each test, record date, environment, browser/device, build commit, tester, result (Pass/Fail/Blocked), evidence reference and defect link.

## A. Navigation and discovery

- [ ] Home page loads without console errors or broken assets.
- [ ] Logo returns to the home page.
- [ ] Main navigation reaches Home, Gallery, Shop, About and Contact.
- [ ] Footer links work and do not point to placeholder destinations.
- [ ] Browser back/forward navigation behaves predictably.
- [ ] Directly opening each public route works.
- [ ] Unknown routes show a useful not-found page.

## B. Gallery

- [ ] Every gallery image loads at desktop and mobile widths.
- [ ] Images preserve their intended aspect ratio and are not visibly distorted.
- [ ] Images are not stretched or clipped in a way that hides important content.
- [ ] Each informative image has a meaningful owner-verified text alternative.
- [ ] Decorative images use an empty alternative text.
- [ ] Lazy-loaded images appear when scrolled into view.
- [ ] Gallery remains usable with keyboard navigation and zoom.
- [ ] No image URL returns 404 or an unexpected access error.

## C. Shop and product details

- [ ] Shop displays only approved, available products.
- [ ] Product title, description, image and price match the approved catalogue.
- [ ] Every displayed size/format is available and priced correctly.
- [ ] Quantity input has a sensible minimum and rejects invalid values.
- [ ] Add-to-cart gives clear success or failure feedback.
- [ ] Repeated additions behave consistently.
- [ ] Cart contents survive a page refresh when browser storage is available.
- [ ] Malformed or unavailable browser storage does not silently erase an existing cart.
- [ ] Product and cart controls have labels and visible keyboard focus.

## D. Cart and checkout (sandbox only)

- [ ] Empty cart has a clear empty state and route back to shopping.
- [ ] Cart line items show correct product, size, quantity and subtotal.
- [ ] Quantity changes recalculate totals correctly.
- [ ] Removing an item updates the cart and total.
- [ ] Checkout validates required customer fields.
- [ ] Invalid email/address/phone input receives useful feedback.
- [ ] Order totals are calculated server-side and cannot be trusted from browser-submitted prices.
- [ ] Repeated submit/callback attempts do not create duplicate orders.
- [ ] Cancelled, failed, pending and successful payment states are distinct.
- [ ] Payment success is confirmed server-side, not merely by a browser redirect.
- [ ] Customer is not shown an order as paid before verified payment confirmation.
- [ ] Order confirmation shows only the correct order summary and approved support route.
- [ ] No payment credentials or sensitive personal information appear in URLs, client logs or source control.

> These cases cover checkout/payment behaviour. The payment-handoff recovery work is being developed separately; coordinate test execution and fixes with that workstream. Do not edit its checkout/order files from PR #8.

## E. Contact and support

- [ ] Contact page shows an owner-approved working contact route.
- [ ] Form labels, required states and validation are understandable.
- [ ] Successful enquiry gives a clear confirmation.
- [ ] Failed submission gives a clear retry/support path.
- [ ] Enquiry reaches the approved mailbox or system.
- [ ] No personal information is exposed in public responses or logs.

## F. Responsive and accessibility checks

Test at a narrow mobile viewport, a typical phone viewport, tablet and desktop.

- [ ] No horizontal overflow on any public page.
- [ ] Navigation and controls remain usable on touch screens.
- [ ] Text remains readable without horizontal scrolling.
- [ ] Content order remains logical at narrow widths.
- [ ] Keyboard can reach all interactive controls in a sensible order.
- [ ] Focus indicator is visible.
- [ ] Form controls have programmatic labels.
- [ ] Heading hierarchy is logical.
- [ ] Colour contrast is sufficient for text and controls.
- [ ] Reduced-motion preference is respected.
- [ ] Page zoom to 200% does not make core tasks impossible.

## G. Performance and reliability

- [ ] Images are appropriately sized and compressed.
- [ ] Below-the-fold images are lazy-loaded where appropriate.
- [ ] Primary content is not blocked by unnecessary scripts.
- [ ] No unexpected layout shifts during initial load.
- [ ] No uncaught browser console errors during core journeys.
- [ ] No broken network requests for required assets or routes.
- [ ] Refreshing public pages does not produce server errors.

## H. Release verification

- [ ] `npm ci` completes from the lockfile.
- [ ] `npm audit --audit-level=high` reviewed.
- [ ] `npm test` passes.
- [ ] `npm run build` passes.
- [ ] CI workflow passes on the release candidate after both storefront and payment-recovery changes are integrated.
- [ ] Final PR diff is reviewed and contains no secrets or unrelated changes.
- [ ] Owner approves the staging site and launch content in writing.
- [ ] Production deployment and live-payment activation are separately authorised.

## Exit criteria

A release candidate is not ready if a critical security/privacy/payment issue exists, a customer journey loses or misrepresents an order, the contact route is unusable, or the owner has not approved essential business content and live operations. Record all lower-priority defects with an owner, severity and agreed resolution date.
