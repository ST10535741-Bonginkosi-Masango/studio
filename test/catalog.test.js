import test from "node:test";
import assert from "node:assert/strict";
import { calculateItems } from "../src/lib/catalog.js";

test("calculates a single A4 print using the server catalogue price", () => {
  const result = calculateItems([
    { slug: "print-collection-01", size: "A4", quantity: 1, unitPrice: 1 },
  ]);

  assert.equal(result.error, undefined);
  assert.equal(result.total, 350);
  assert.equal(result.items[0].unitPrice, 350);
  assert.equal(result.items[0].name, "Golden Hour");
});

test("applies the A3 and A2 size surcharges", () => {
  const a3 = calculateItems([
    { slug: "print-collection-02", size: "A3", quantity: 2 },
  ]);
  const a2 = calculateItems([
    { slug: "print-collection-04", size: "A2", quantity: 1 },
  ]);

  assert.equal(a3.total, 1200);
  assert.equal(a2.total, 950);
});

test("rejects unknown products and print sizes", () => {
  assert.match(
    calculateItems([{ slug: "unknown", size: "A4", quantity: 1 }]).error,
    /unavailable/
  );
  assert.match(
    calculateItems([{ slug: "print-collection-01", size: "A0", quantity: 1 }]).error,
    /size is invalid/
  );
});

test("rejects quantities outside 1 to 20", () => {
  for (const quantity of [0, -1, 1.5, 21, NaN, true, false, null, "", {}]) {
    assert.match(
      calculateItems([{ slug: "print-collection-01", size: "A4", quantity }]).error,
      /between 1 and 20/
    );
  }
});

test("accepts a numeric string quantity and rejects duplicate product-size lines", () => {
  const valid = calculateItems([
    { slug: "print-collection-01", size: "A4", quantity: "2" },
  ]);
  assert.equal(valid.total, 700);

  const duplicate = calculateItems([
    { slug: "print-collection-01", size: "A4", quantity: 1 },
    { slug: "print-collection-01", size: "A4", quantity: 1 },
  ]);
  assert.match(duplicate.error, /duplicate entries/);
});

test("rejects empty, oversized and malformed carts", () => {
  assert.ok(calculateItems([]).error);
  assert.ok(calculateItems(Array(21).fill({
    slug: "print-collection-01", size: "A4", quantity: 1,
  })).error);
  assert.ok(calculateItems([null]).error);
});

test("calculates multiple line items and ignores browser-supplied prices", () => {
  const result = calculateItems([
    { slug: "print-collection-01", size: "A4", quantity: 2, unitPrice: 999999 },
    { slug: "print-collection-03", size: "A3", quantity: 1, unitPrice: 0 },
  ]);

  assert.equal(result.total, 1400);
  assert.deepEqual(result.items.map((item) => item.unitPrice), [350, 700]);
});
