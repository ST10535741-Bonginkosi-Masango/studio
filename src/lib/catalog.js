export const PRODUCTS = Object.freeze({
  "print-collection-01": { name: "Golden Hour", basePrice: 350 },
  "print-collection-02": { name: "Quiet Horizons", basePrice: 450 },
  "print-collection-03": { name: "Natural Forms", basePrice: 550 },
  "print-collection-04": { name: "Coastal Calm", basePrice: 650 },
});

export const SIZE_SURCHARGES = Object.freeze({
  A4: 0,
  A3: 150,
  A2: 300,
});

export function calculateItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
    return { error: "Your cart contains an invalid number of items." };
  }

  const calculated = [];
  const seenProducts = new Set();
  let total = 0;

  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { error: "An item in your cart is invalid." };
    }

    const slug = typeof item.slug === "string" ? item.slug.trim().slice(0, 100) : "";
    const size = typeof item.size === "string" ? item.size.trim().slice(0, 10) : "";
    const quantity =
      typeof item.quantity === "number"
        ? item.quantity
        : typeof item.quantity === "string" && /^\d+$/.test(item.quantity)
          ? Number(item.quantity)
          : NaN;

    if (!Object.hasOwn(PRODUCTS, slug)) {
      return { error: "A product in your cart is unavailable." };
    }
    if (!Object.hasOwn(SIZE_SURCHARGES, size)) {
      return { error: "A selected print size is invalid." };
    }

    const productKey = `${slug}:${size}`;
    if (seenProducts.has(productKey)) {
      return { error: "Your cart contains duplicate entries for the same print size." };
    }
    seenProducts.add(productKey);

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return { error: "Product quantities must be between 1 and 20." };
    }

    const product = PRODUCTS[slug];
    const unitPrice = product.basePrice + SIZE_SURCHARGES[size];
    const lineTotal = unitPrice * quantity;

    if (!Number.isSafeInteger(lineTotal)) {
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
