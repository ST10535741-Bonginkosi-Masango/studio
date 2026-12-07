
import { env } from "cloudflare:workers";
import { createHash } from "node:crypto";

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

function phpEncode(value) {
  return encodeURIComponent(String(value).trim())
    .replace(/[!'()*]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    )
    .replace(/%20/g, "+");
}

function createSignature(fields, passphrase) {
  const parts = Object.entries(fields)
    .filter(([, value]) => value !== "")
    .map(([key, value]) => `${key}=${phpEncode(value)}`);

  if (passphrase) {
    parts.push(`passphrase=${phpEncode(passphrase)}`);
  }

  return createHash("md5")
    .update(parts.join("&"))
    .digest("hex");
}

export async function POST({ request }) {
  try {
    const origin = request.headers.get("origin");

    if (!origin || origin !== new URL(request.url).origin) {
      return json({ error: "Request could not be verified." }, 403);
    }

    const { reference } = await request.json();

    if (
      typeof reference !== "string" ||
      !/^[A-F0-9-]{36}$/i.test(reference)
    ) {
      return json({ error: "Invalid order reference." }, 400);
    }

    if (env.PAYFAST_MODE !== "sandbox") {
      return json({ error: "Only sandbox payments are enabled in this stage." }, 503);
    }

    const merchantId = env.PAYFAST_MERCHANT_ID;
    const merchantKey = env.PAYFAST_MERCHANT_KEY;
    const passphrase = env.PAYFAST_PASSPHRASE || "";
    const siteUrl = env.PAYFAST_SITE_URL;

    if (!merchantId || !merchantKey || !siteUrl) {
      return json({ error: "PayFast sandbox configuration is incomplete." }, 503);
    }

    const baseUrl = new URL(siteUrl);

    if (baseUrl.protocol !== "https:") {
      return json({ error: "The website URL must use HTTPS." }, 503);
    }

    const database = env.studio_orders;

    const order = await database.prepare(`
      SELECT id, customer_name, customer_email, total_amount, payment_status
      FROM orders
      WHERE id = ?
      LIMIT 1
    `).bind(reference).first();

    if (!order) {
      return json({ error: "Order not found." }, 404);
    }

    if (order.payment_status !== "pending") {
      return json({ error: "This order is not awaiting payment." }, 409);
    }

    const nameParts = order.customer_name.trim().split(/\s+/);
    const firstName = nameParts.shift() || "Customer";
    const lastName = nameParts.join(" ");

    const fields = {
      merchant_id: merchantId,
      merchant_key: merchantKey,
      return_url: new URL(
        `/order-confirmation/?reference=${encodeURIComponent(reference)}`,
        baseUrl
      ).toString(),
      cancel_url: new URL(
        `/order-confirmation/?reference=${encodeURIComponent(reference)}&payment=cancelled`,
        baseUrl
      ).toString(),
      notify_url: new URL("/api/payments/itn", baseUrl).toString(),
      name_first: firstName,
      name_last: lastName,
      email_address: order.customer_email,
      m_payment_id: reference,
      amount: Number(order.total_amount).toFixed(2),
      item_name: `STUDIO. order ${reference}`,
    };

    const signature = createSignature(fields, passphrase);

    return json({
      success: true,
      action: "https://sandbox.payfast.co.za/eng/process",
      fields: {
        ...fields,
        signature,
      },
    });

  } catch (error) {
    console.error("PayFast payment creation error:", error);

    return json({
      error: "We could not start the payment process.",
    }, 500);
  }
}
