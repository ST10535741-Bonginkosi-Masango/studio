
import { env } from "cloudflare:workers";

export const prerender = false;

export async function GET({ params }) {
  try {
    const reference = params.reference;

    if (
      typeof reference !== "string" ||
      !/^[A-F0-9-]{36}$/i.test(reference)
    ) {
      return new Response(
        JSON.stringify({ error: "Invalid order reference." }),
        { status: 400 }
      );
    }

    const order = await env.studio_orders.prepare(`
      SELECT id, total_amount, currency, payment_status, fulfilment_status
      FROM orders
      WHERE id = ?
      LIMIT 1
    `).bind(reference).first();

    if (!order) {
      return new Response(
        JSON.stringify({ error: "Order not found." }),
        { status: 404 }
      );
    }

    return new Response(JSON.stringify({
      reference: order.id,
      total: order.total_amount,
      currency: order.currency,
      paymentStatus: order.payment_status,
      fulfilmentStatus: order.fulfilment_status,
    }), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });

  } catch (error) {
    console.error("Order status error:", error);

    return new Response(
      JSON.stringify({ error: "Could not retrieve order status." }),
      { status: 500 }
    );
  }
}
