import { grantOrder } from "../../lib/order-access.js";
import { createHash } from "node:crypto";
import { calculateItems } from "../../lib/catalog.js";

import { env } from "cloudflare:workers";

export const prerender = false;


function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function validateCustomer(customer) {
  if (!customer || typeof customer !== "object" || Array.isArray(customer)) {
    return "Customer details are missing.";
  }
  const limits = { name: 100, email: 100, phone: 25, address: 200, suburb: 100,
    city: 100, province: 100, postalCode: 15, notes: 500 };
  const result = {};
  for (const [field, max] of Object.entries(limits)) {
    const value = customer[field] ?? "";
    if (typeof value !== "string" || value.trim().length > max) {
      return `Invalid ${field}: maximum ${max} characters.`;
    }
    result[field] = value.trim();
  }
  result.email = result.email.toLowerCase();

  if (result.name.length < 2) {
    return "Please enter your full name.";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) {
    return "Please enter a valid email address.";
  }

  if (!/^\+?[0-9\s()-]{7,25}$/.test(result.phone)) {
    return "Please enter a valid phone number.";
  }

  if (result.phone.replace(/\D/g, "").length < 7) {
    return "Please enter a valid phone number.";
  }

  if (
    !result.address ||
    !result.suburb ||
    !result.city ||
    !result.province ||
    !result.postalCode
  ) {
    return "Please complete all delivery address fields.";
  }

  return result;
}


// Compare only the requested products and quantities. Saved prices and names
// belong to the order snapshot and may no longer match the live catalogue.
function basket(items) {
  if (!Array.isArray(items)) return null;
  return items.map(item => [
    typeof item?.slug === "string" ? item.slug.trim().slice(0, 100) : "",
    typeof item?.size === "string" ? item.size.trim().slice(0, 10) : "",
    typeof item?.quantity === "string" && /^\d+$/.test(item.quantity)
      ? Number(item.quantity) : item?.quantity,
  ]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function digest(customer, items) {
  return createHash("sha256").update(JSON.stringify({ customer, items })).digest("hex");
}

async function recoverOrder(database, key, customer, requestedItems, revision = null) {
  let existing = await database.prepare(`
    SELECT id, request_digest, delivery_revision, last_payment_handoff, total_amount, currency, payment_status, fulfilment_status
    FROM orders WHERE checkout_key = ?
  `).bind(key).first();
  if (!existing) return null;

  const lines = await database.prepare(`
    SELECT product_slug AS slug, product_name AS name, print_size AS size,
           quantity, unit_price AS unitPrice, line_total AS lineTotal
    FROM order_items WHERE order_id = ? ORDER BY id
  `).bind(existing.id).all();
  const items = lines.results;
  if (JSON.stringify(basket(requestedItems)) !== JSON.stringify(basket(items))) {
    return json({ error: "The saved order has different items. Your draft and cart have been kept. Contact STUDIO to review the saved order before trying payment." }, 409);
  }

  const nextDigest = digest(customer, items);
  if (existing.request_digest !== nextDigest) {
    if (revision === null && existing.payment_status === "pending" && existing.last_payment_handoff === null) {
      return json({ error: "Your entered delivery details differ from the saved order. Review the form and confirm to replace the saved details.", revision: existing.delivery_revision }, 409);
    }
    if (revision === null) return json({ error: "Your saved order can no longer be edited. Your draft has been kept. Contact STUDIO before paying." }, 409);
    // A previously issued PayFast form can still be used after the retry
    // delay. Never change delivery details after a form has been issued.
    const update = await database.prepare(`
      UPDATE orders SET customer_name = ?, customer_email = ?, customer_phone = ?,
        delivery_address = ?, delivery_suburb = ?, delivery_city = ?, delivery_province = ?,
        delivery_postal_code = ?, customer_notes = ?, request_digest = ?, delivery_revision = delivery_revision + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND payment_status = 'pending' AND last_payment_handoff IS NULL AND delivery_revision = ?
    `).bind(customer.name, customer.email, customer.phone, customer.address, customer.suburb,
      customer.city, customer.province, customer.postalCode, customer.notes, nextDigest,
      existing.id, revision).run();
    if (update.meta?.changes !== 1) {
      existing = await database.prepare("SELECT id, request_digest, total_amount, currency, payment_status, fulfilment_status FROM orders WHERE checkout_key = ?").bind(key).first();
      if (!existing || existing.request_digest !== nextDigest) return json({ error: "We could not update your saved order. Your changes have been kept in this tab. Contact STUDIO before paying or retrying payment." }, 409);
    }
  }

  return grantOrder(json({ success: true, order: {
    reference: existing.id, acceptedDigest: nextDigest, total: existing.total_amount, items, currency: existing.currency,
    paymentStatus: existing.payment_status, fulfilmentStatus: existing.fulfilment_status,
  } }), existing.id, key);
}

async function rejectUnsaved(database, key, error) {
  // Serialize retirement with writes. If an order already won, keep its key.
  await database.prepare(`
    INSERT INTO rejected_checkout_keys (checkout_key)
    SELECT ? WHERE NOT EXISTS (SELECT 1 FROM orders WHERE checkout_key = ?)
    ON CONFLICT (checkout_key) DO NOTHING
  `).bind(key, key).run();
  const retired = await database.prepare(
    "SELECT 1 FROM rejected_checkout_keys WHERE checkout_key = ?"
  ).bind(key).first();
  return json({ error, ...(retired ? { attempt: "unsaved" } : {}) }, 400);
}

export const POST = handle;
export const PATCH = handle;

async function handle({ request }) {
  try {
    const origin = request.headers.get("origin");
    const requestOrigin = new URL(request.url).origin;

    if (!origin || origin !== requestOrigin) {
      return json({ error: "Request could not be verified." }, 403);
    }

    const contentType = (
      request.headers.get("content-type") || ""
    ).split(";")[0].trim().toLowerCase();

    if (contentType !== "application/json") {
      return json({ error: "JSON requests are required." }, 415);
    }

    const contentLength = Number(
      request.headers.get("content-length") || 0
    );

    if (contentLength > 20000) {
      return json({ error: "Request is too large." }, 413);
    }

    const rawBody = await request.text();

    if (new TextEncoder().encode(rawBody).length > 20000) {
      return json({ error: "Request is too large." }, 413);
    }

    let body;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return json({ error: "Invalid request data." }, 400);
    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return json({ error: "Invalid request data." }, 400);
    }

    const customer = validateCustomer(body.customer);

    const database = env.studio_orders;
    if (!database) {
      return json({ error: "Order service unavailable." }, 503);
    }

    const correcting = request.method === "PATCH";
    const revisionHeader = request.headers.get("If-Match");
    if (correcting && (!/^"\d{1,12}"$/.test(revisionHeader || "") || !request.headers.has("Idempotency-Key"))) {
      return json({error: "A checkout key and saved delivery version are required."}, 400);
    }
    const revision = correcting ? Number(revisionHeader.slice(1, -1)) : null;
    const providedKey = request.headers.get("Idempotency-Key");
    // Older open checkout pages do not send an idempotency key and cannot
    // complete the current delivery-review/payment flow. Reject them before
    // creating an order that the page cannot hand off to PayFast.
    if (!correcting && !providedKey) {
      return json({ error: "This checkout page is out of date. Refresh the page and review your order before continuing." }, 409);
    }
    const key = providedKey;
    if (!key || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)) {
      return json({ error: "Invalid checkout key." }, 400);
    }
    if (typeof customer === "string") {
      return correcting || !providedKey ? json({ error: customer }, 400) : await rejectUnsaved(database, key, customer);
    }
    if (key) {
      const recovered = await recoverOrder(database, key, customer, body.items, revision);
      if (recovered) return recovered;
      if (correcting) return json({error: "Saved order not found."}, 404);
    }

    const calculation = calculateItems(body.items);
    if (calculation.error) {
      return providedKey ? await rejectUnsaved(database, key, calculation.error) : json({ error: calculation.error }, 400);
    }

    const reference = crypto.randomUUID().toUpperCase();
    const { items, total } = calculation;
    const requestDigest = key && digest(customer, items);
    const statements = [
      database.prepare(`
        INSERT INTO orders (
          id,
          checkout_key, request_digest, customer_name,
          customer_email,
          customer_phone,
          delivery_address,
          delivery_suburb,
          delivery_city,
          delivery_province,
          delivery_postal_code,
          customer_notes,
          total_amount,
          currency,
          payment_status,
          fulfilment_status
        )
        VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          'ZAR',
          'pending',
          'awaiting_payment'
        )
      `).bind(
        reference,
        key, requestDigest, customer.name,
        customer.email,
        customer.phone,
        customer.address,
        customer.suburb,
        customer.city,
        customer.province,
        customer.postalCode,
        customer.notes,
        total
      ),
    ];

    for (const item of items) {
      statements.push(
        database.prepare(`
          INSERT INTO order_items (
            order_id,
            product_slug,
            product_name,
            print_size,
            quantity,
            unit_price,
            line_total
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          reference,
          item.slug,
          item.name,
          item.size,
          item.quantity,
          item.unitPrice,
          item.lineTotal
        )
      );
    }

    try {
      await database.batch(statements);
    } catch (error) {
      // The unique key serializes racing retries; D1 rolls back their entire batch.
      if (!key) throw error;
      const recovered = await recoverOrder(database, key, customer, body.items);
      if (!recovered) {
        const retired = await database.prepare(
          "SELECT 1 FROM rejected_checkout_keys WHERE checkout_key = ?"
        ).bind(key).first();
        if (retired) return json({ error: "This checkout attempt was rejected. Review your cart and try again.", attempt: "unsaved" }, 400);
        throw error;
      }
      return recovered;
    }

    return grantOrder(json({
      success: true,
      order: {
        reference,
        acceptedDigest: requestDigest,
        total,
        currency: "ZAR",
        items,
        paymentStatus: "pending",
        fulfilmentStatus: "awaiting_payment",
      },
    }, 201), reference, key);

  } catch (error) {
    console.error("Order creation error:", error);

    return json({
      error: "We could not save your order.",
    }, 500);
  }
}
