import test from "node:test";
import assert from "node:assert/strict";
import { calculateItems, PRODUCTS, SIZE_SURCHARGES } from "../src/lib/catalog.js";

test("catalog contains the four expected products", () => {
  assert.equal(Object.keys(PRODUCTS).length, 4);
});

test("size surcharges are server-defined", () => {
  assert.deepEqual(SIZE_SURCHARGES, { A4: 0, A3: 150, A2: 300 });
});

test("calculates an A4 order from server prices", () => {
  const result = calculateItems([
    { slug: "print-collection-01", size: "A4", quantity: 2, unitPrice: 1 },
  ]);

  assert.equal(result.error, undefined);
  assert.equal(result.items[0].unitPrice, 350);
  assert.equal(result.items[0].lineTotal, 700);
  assert.equal(result.total, 700);
});

test("calculates size surcharge and multiple products", () => {
  const result = calculateItems([
    { slug: "print-collection-02", size: "A3", quantity: 1 },
    { slug: "print-collection-04", size: "A2", quantity: 2 },
  ]);

  assert.equal(result.total, 450 + 150 + (650 + 300) * 2);
});

test("rejects unknown products and sizes", () => {
  assert.match(calculateItems([{ slug: "not-a-product", size: "A4", quantity: 1 }]).error, /unavailable/);
  assert.match(calculateItems([{ slug: "print-collection-01", size: "A9", quantity: 1 }]).error, /size/);
});

test("rejects quantities outside the allowed range", () => {
  for (const quantity of [0, -1, 1.5, 21, "not-a-number"]) {
    assert.match(
      calculateItems([{ slug: "print-collection-01", size: "A4", quantity }]).error,
      /quantities/
    );
  }
});

test("rejects empty, oversized, and malformed carts", () => {
  assert.ok(calculateItems([]).error);
  assert.ok(calculateItems(Array(21).fill({ slug: "print-collection-01", size: "A4", quantity: 1 })).error);
  assert.ok(calculateItems([null]).error);
});

test("ignores browser-supplied names and prices", () => {
  const result = calculateItems([
    { slug: "print-collection-01", size: "A4", quantity: 1, name: "Fake", price: 0, lineTotal: 0 },
  ]);

  assert.equal(result.items[0].name, "Golden Hour");
  assert.equal(result.items[0].unitPrice, 350);
  assert.equal(result.total, 350);
});
