export const PRODUCTS = Object.freeze({
  "print-collection-01": Object.freeze({ name: "Golden Hour", basePrice: 350 }),
  "print-collection-02": Object.freeze({ name: "Quiet Horizons", basePrice: 450 }),
  "print-collection-03": Object.freeze({ name: "Natural Forms", basePrice: 550 }),
  "print-collection-04": Object.freeze({ name: "Coastal Calm", basePrice: 650 }),
});

export const SIZE_SURCHARGES = Object.freeze({
  A4: 0,
  A3: 150,
  A2: 300,
});

function clean(value, max = 100) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Recalculate all prices from the server-owned catalogue.
 * Never accept names, prices, or line totals supplied by the browser.
 */
export function calculateItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
    return { error: "Your cart contains an invalid number of items." };
  }

  const calculated = [];
  let total = 0;

  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { error: "An item in your cart is invalid." };
    }

    const slug = clean(item.slug, 100);
    const size = clean(item.size, 10);
    const quantity = Number(item.quantity);

    if (!Object.hasOwn(PRODUCTS, slug)) {
      return { error: "A product in your cart is unavailable." };
    }

    if (!Object.hasOwn(SIZE_SURCHARGES, size)) {
      return { error: "A selected print size is invalid." };
    }

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return { error: "Product quantities must be between 1 and 20." };
    }

    const product = PRODUCTS[slug];
    const unitPrice = product.basePrice + SIZE_SURCHARGES[size];
    const lineTotal = unitPrice * quantity;

    if (!Number.isSafeInteger(unitPrice) || !Number.isSafeInteger(lineTotal)) {
      return { error: "An item price is invalid." };
    }

    total += lineTotal;

    calculated.push({
      slug,
      name: product.name,
      size,
      quantity,
      unitPrice,
      lineTotal,
    });
  }

  if (!Number.isSafeInteger(total) || total <= 0 || total > 10000000) {
    return { error: "The order total is invalid." };
  }

  return { items: calculated, total };
}
