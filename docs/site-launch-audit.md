# STUDIO site launch audit

**Status:** Initial baseline audit  
**Baseline:** `main` at `f2b15c8a853cfba9c9f20c6ddaa4fee4dfc335f2`  
**Audit branch:** `audit/site-launch-readiness`

This is a preliminary audit of the current `main` branch. PR #7 is still open, so every finding must be rechecked against the merged release before it is treated as a final defect or fixed here. This branch does not change PR #7.

## Initial findings

### P1 — Contact route is not usable

**Evidence:** `src/pages/contact.astro` renders “Contact email to be configured.” Its client script disables every form control and displays that online enquiries are unavailable.

**Customer impact:** A visitor cannot submit a print, booking, collaboration or general enquiry through the site. This removes an important customer-support and sales route.

**Required resolution:** Configure and test a real enquiry destination (for example, a server-side form handler connected to an approved mailbox or a clearly presented working email link). Do not add credentials or guess the owner's email address. Until a destination is supplied and tested, treat Contact as a launch blocker or clearly remove the non-working form and provide an approved alternative.

### P2 — Product add-to-cart storage failure is not handled on the baseline

**Evidence:** In `src/pages/product/[slug].astro`, the script catches malformed JSON when reading `localStorage`, but the subsequent `localStorage.setItem("studio-cart", ...)` is outside a try/catch.

**Customer impact:** If browser storage is unavailable or quota/security restrictions cause a write failure, the click handler can fail without a useful customer-facing explanation.

**Required resolution:** Recheck the PR #7 implementation first. If still present after PR #7 merges, handle storage-write failure visibly and preserve the existing cart; add a regression test. Do not overwrite the cart with an empty value after a failed read.

### P2 — Gallery image descriptions are generic

**Evidence:** `src/pages/gallery.astro` generates alt text such as “STUDIO photography, image 01” and “Double Exposure Work, image 01” for all 61 gallery images.

**Customer impact:** Screen-reader users cannot distinguish the photographs from their descriptions.

**Required resolution:** Add accurate, image-specific descriptions supplied or verified by the site owner. If a particular image is purely decorative, use empty alt text for that image. Do not invent visual descriptions from filenames or image numbering.

## Areas checked in this pass

- Shared page layout, document language, title/description metadata and primary navigation.
- Global focus-visible styling and reduced-motion preference.
- Home page responsive breakpoints and image loading hints.
- Gallery structure, responsive grid and image alternative text.
- Contact form availability and status messaging.
- Product detail form labels, quantity bounds and cart-storage interaction.
- Existing CI workflow commands: dependency audit, unit tests and production build.

## Recheck required after PR #7 merges

1. Rebase this branch on the merged `main` and inspect the final diff before editing.
2. Re-run the accessibility and responsive review against the merged storefront.
3. Verify every internal navigation destination and every gallery asset.
4. Test product/cart interactions with storage available and unavailable.
5. Run the repository's CI checks (`npm ci`, `npm audit --audit-level=high`, `npm test`, `npm run build`).
6. Perform browser checks at mobile, tablet and desktop widths, including keyboard-only navigation and reduced-motion settings.
7. Record any remaining blockers and evidence in this document.

## Scope and safety

This audit is limited to the public-facing site experience: accessibility, responsive layout, performance, navigation, content and customer-facing interaction. It does not authorize production deployment, production database migrations, live payment activation or transactions, or changes to PR #7.

## PR #8 work completed while PR #7 remains open

- Replaced the starter README with project-specific setup and release guidance.
- Added a controlled launch runbook and a customer-journey test plan.
- Added a keyboard skip link and current-page navigation semantics to the shared layout.
- Added a branded custom 404 page with clear routes back into the site.

These are preparation and non-payment storefront improvements. They have not yet been validated by a local production build or browser test. The contact route, product/cart storage behaviour and gallery image descriptions remain unresolved pending owner input and the post-PR #7 re-audit.

## Validation record

| Check | Status |
| --- | --- |
| Repository source review | Completed |
| Documentation and launch checklist | Added |
| Shared-layout skip navigation | Implemented; browser verification pending |
| Custom 404 route | Implemented; build/browser verification pending |
| Automated test suite | Not run |
| Dependency audit | Not run |
| Production build | Not run |
| Mobile/tablet/desktop browser checks | Not run |
| Keyboard/screen-reader verification | Not run |
