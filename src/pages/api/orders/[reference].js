import { orderCredential } from "../../../lib/order-access.js";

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

export async function GET({ request, params }) {
  try {
    const reference = params.reference;

    if (
      typeof reference !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)
    ) {
      return json({ error: "Invalid order reference." }, 400);
    }

    const database = env.studio_orders;

    if (!database) {
      return json({ error: "Order service unavailable." }, 503);
    }

    const order = await database.prepare(`
      SELECT
        id,
        total_amount,
        currency,
        payment_status,
        last_payment_handoff,
        request_digest,
        customer_name, customer_email, customer_phone, customer_notes,
        delivery_address, delivery_suburb, delivery_city, delivery_province, delivery_postal_code,
        fulfilment_status
      FROM orders
      WHERE id = ? AND checkout_key = ?
      LIMIT 1
    `).bind(reference, orderCredential(request, reference)).first();

    if (!order) {
      return json({ error: "Order not found." }, 404);
    }

    const itemResult = await database.prepare(`
      SELECT
        product_slug,
        product_name,
        print_size,
        quantity,
        unit_price,
        line_total
      FROM order_items
      WHERE order_id = ?
      ORDER BY id ASC
    `).bind(reference).all();

    const items = (itemResult.results || []).map((item) => ({
      slug: item.product_slug,
      name: item.product_name,
      size: item.print_size,
      quantity: item.quantity,
      unitPrice: item.unit_price,
      lineTotal: item.line_total,
    }));

    return json({
      reference: order.id,
      total: order.total_amount,
      currency: order.currency,
      paymentStatus: order.payment_status,
      paymentHandoffIssued: order.last_payment_handoff !== null,
      fulfilmentStatus: order.fulfilment_status,
      items,
      ...(order.payment_status === "pending" && new URL(request.url).searchParams.get("review") === "delivery" ? {
        deliveryReview: {
          digest: order.request_digest,
          details: [
            ["Name", order.customer_name], ["Email", order.customer_email], ["Phone", order.customer_phone],
            ["Address", order.delivery_address], ["Suburb", order.delivery_suburb], ["City", order.delivery_city],
            ["Province", order.delivery_province], ["Postal code", order.delivery_postal_code],
            ["Delivery notes", order.customer_notes],
          ],
        },
      } : {}),
    });

  } catch (error) {
    console.error("Order lookup error:", error);

    return json({
      error: "Could not retrieve order status.",
    }, 500);
  }
}
