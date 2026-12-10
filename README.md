# STUDIO — Fine Art Photography & Print Store

STUDIO is an Astro storefront for presenting fine-art photography and offering selected works as physical prints. The site includes the public gallery and shop experience, product details, a cart and checkout journey, order confirmation, and contact/about pages.

> **Launch status:** In preparation. Do not accept live orders until the owner has approved the final catalogue, pricing, fulfilment details, customer-support destination, legal policies, and live payment configuration.

## Project structure

```text
src/
  components/       Shared interface components
  layouts/          Shared page layout
  lib/              Application helpers and catalogue data
  pages/            Astro routes and API endpoints
  styles/           Global styles
public/             Static assets
migrations/         Database migrations
test/               Automated Node.js tests
docs/               Audit, launch and handover documentation
```

## Requirements

- Node.js `>=22.23.4`
- npm
- Git

## Local development

```bash
npm ci
npm run dev
```

Astro starts the local development server at `http://localhost:4321` by default. The production deployment command is `npm run deploy:production`; do not run it without the owner's explicit release approval.

## Quality checks

Run these before proposing a release. The production deployment command is intentionally not part of routine validation:

```bash
npm audit --audit-level=high
npm test
npm run build
```

For a clean CI-equivalent install, run `npm ci` first. The repository's CI workflow is the final automated gate; a local pass does not replace browser testing.

## Main customer journeys

1. Discover the work through the home page and gallery.
2. Browse available prints in the shop.
3. Open a product, choose an available size and quantity, and add it to the cart.
4. Review the cart and proceed through checkout.
5. Complete the configured payment flow and reach the order-confirmation experience.
6. Contact the studio for questions or support.

The checkout and payment journey must be tested in the approved sandbox environment before any live activation. Never commit API keys, merchant credentials, customer personal information, or production secrets.

## Launch documentation

- [Site launch audit](docs/site-launch-audit.md)
- [Launch runbook](docs/launch-runbook.md)
- [Customer journey test plan](docs/customer-journey-test-plan.md)

## Working agreements

- Keep payment, checkout-security and database-migration changes within their designated workstream; coordinate before touching overlapping files.
- Use owner-approved business details, product descriptions, image descriptions, prices and policies. Do not invent them.
- Keep production credentials out of source control and logs.
- A successful build is not proof that the site is ready to accept real orders. Complete the launch gates and obtain written owner approval first.
