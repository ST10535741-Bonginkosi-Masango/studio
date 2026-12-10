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

function clean(value, max = 200) {
  return typeof value === "string"
    ? value.trim().slice(0, max)
    : "";
}

function validateCustomer(customer) {
  if (
    !customer ||
    typeof customer !== "object" ||
    Array.isArray(customer)
  ) {
    return "Customer details are missing.";
  }

  const result = {
    name: clean(customer.name, 100),
    email: clean(customer.email, 254).toLowerCase(),
    phone: clean(customer.phone, 25),
    address: clean(customer.address, 200),
    suburb: clean(customer.suburb, 100),
    city: clean(customer.city, 100),
    province: clean(customer.province, 100),
    postalCode: clean(customer.postalCode, 15),
    notes: clean(customer.notes, 500),
  };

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


export async function POST({ request }) {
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

    if (typeof customer === "string") {
      return json({ error: customer }, 400);
    }

    const calculation = calculateItems(body.items);

    if (calculation.error) {
      return json({ error: calculation.error }, 400);
    }

    const database = env.studio_orders;

    if (!database) {
      return json({ error: "Order service unavailable." }, 503);
    }

    const reference = crypto.randomUUID().toUpperCase();
    const { items, total } = calculation;

    const statements = [
      database.prepare(`
        INSERT INTO orders (
          id,
          customer_name,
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
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          'ZAR',
          'pending',
          'awaiting_payment'
        )
      `).bind(
        reference,
        customer.name,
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

    await database.batch(statements);

    return json({
      success: true,
      order: {
        reference,
        total,
        currency: "ZAR",
        items,
        paymentStatus: "pending",
        fulfilmentStatus: "awaiting_payment",
      },
    }, 201);

  } catch (error) {
    console.error("Order creation error:", error);

    return json({
      error: "We could not save your order.",
    }, 500);
  }
}
