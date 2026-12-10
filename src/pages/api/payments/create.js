import { orderCredential } from "../../../lib/order-access.js";
import { env } from "cloudflare:workers";
import { createHash } from "node:crypto";

export const prerender = false;

function payfastProcessUrl() {
  if (env.PAYFAST_MODE === "live") return "https://www.payfast.co.za/eng/process";
  if (env.PAYFAST_MODE === "sandbox") return "https://sandbox.payfast.co.za/eng/process";
  return null;
}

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
    .replace(/[!'()*~]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    )
    .replace(/%20/g, "+");
}

// PayFast hosted-payment signatures use the documented attribute order,
// not alphabetical order. Keep this allowlist explicit so adding a form field
// cannot silently change the signature or sign an unsupported field.
const SIGNATURE_FIELD_ORDER = [
  "merchant_id",
  "merchant_key",
  "return_url",
  "cancel_url",
  "notify_url",
  "notify_method",
  "name_first",
  "name_last",
  "email_address",
  "cell_number",
  "m_payment_id",
  "amount",
  "item_name",
  "item_description",
  "custom_int1",
  "custom_int2",
  "custom_int3",
  "custom_int4",
  "custom_int5",
  "custom_str1",
  "custom_str2",
  "custom_str3",
  "custom_str4",
  "custom_str5",
  "email_confirmation",
  "confirmation_address",
  "currency",
  "payment_method",
  "subscription_type",
  "billing_date",
  "recurring_amount",
  "frequency",
  "cycles",
  "subscription_notify_email",
  "subscription_notify_webhook",
  "subscription_notify_buyer",
];

function createSignature(fields, passphrase) {
  const parts = SIGNATURE_FIELD_ORDER
    .filter((key) => Object.hasOwn(fields, key))
    .map((key) => [key, fields[key]])
    .filter(([, value]) => value !== "" && value !== null && value !== undefined)
    .map(([key, value]) => `${key}=${phpEncode(value)}`);

  if (passphrase !== null && passphrase !== undefined && passphrase !== "") {
    parts.push(`passphrase=${phpEncode(passphrase)}`);
  }

  return createHash("md5")
    .update(parts.join("&"), "utf8")
    .digest("hex");
}

export async function POST({ request }) {
  try {
    const requestOrigin = new URL(request.url).origin;
    const origin = request.headers.get("origin");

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

    if (contentLength > 5000) {
      return json({ error: "Request is too large." }, 413);
    }

    const rawBody = await request.text();

    if (new TextEncoder().encode(rawBody).length > 5000) {
      return json({ error: "Request is too large." }, 413);
    }

    let body;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return json({ error: "Invalid request data." }, 400);
    }

    const reference = body?.reference;

    if (
      typeof reference !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)
    ) {
      return json({ error: "Invalid order reference." }, 400);
    }

    const processUrl = payfastProcessUrl();
    if (!processUrl) {
      return json({ error: "PayFast payment mode is not configured." }, 503);
    }

    const merchantId = String(env.PAYFAST_MERCHANT_ID || "").trim();
    const merchantKey = String(env.PAYFAST_MERCHANT_KEY || "").trim();
    const passphrase = env.PAYFAST_PASSPHRASE == null
      ? null
      : String(env.PAYFAST_PASSPHRASE).trim();
    const siteUrl = String(env.PAYFAST_SITE_URL || "").trim();

    if (!merchantId || !merchantKey || !siteUrl) {
      return json({
        error: "PayFast sandbox configuration is incomplete.",
      }, 503);
    }

    let websiteUrl;

    try {
      websiteUrl = new URL(siteUrl);
    } catch {
      return json({ error: "PAYFAST_SITE_URL is invalid." }, 503);
    }

    if (
      websiteUrl.protocol !== "https:" ||
      websiteUrl.username ||
      websiteUrl.password ||
      websiteUrl.pathname !== "/" ||
      websiteUrl.search ||
      websiteUrl.hash ||
      websiteUrl.origin !== requestOrigin
    ) {
      return json({
        error: "PAYFAST_SITE_URL must match your HTTPS website origin.",
      }, 503);
    }

    const database = env.studio_orders;

    if (!database) {
      return json({ error: "Order service unavailable." }, 503);
    }

    const order = await database.prepare(`
      SELECT
        id,
        request_digest,
        customer_name,
        customer_email,
        total_amount,
        currency,
        payment_status
      FROM orders
      WHERE id = ? AND checkout_key = ?
      LIMIT 1
    `).bind(reference, orderCredential(request, reference)).first();

    if (!order) {
      return json({ error: "Order not found." }, 404);
    }

    if (!order.request_digest || body.acceptedDigest !== order.request_digest) {
      return json({ error: "Review and confirm the saved delivery details before paying.", code: "delivery_review_required" }, 409);
    }

    if (order.payment_status !== "pending") {
      return json({ error: "This order is not awaiting payment." }, 409);
    }

    if (order.currency !== "ZAR") {
      return json({ error: "This order has an unsupported currency." }, 500);
    }

    const amount = Number(order.total_amount);

    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      amount > 10000000
    ) {
      return json({ error: "Invalid order amount." }, 500);
    }

    const nameParts = String(order.customer_name || "")
      .trim()
      .split(/\s+/);

    const firstName = nameParts.shift() || "Customer";
    const lastName = nameParts.join(" ");

    const customerEmail = String(order.customer_email || "").trim();

    if (
      !customerEmail ||
      customerEmail.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)
    ) {
      return json({ error: "Invalid customer email address." }, 500);
    }

    const fields = {
      merchant_id: merchantId,
      merchant_key: merchantKey,

      return_url: new URL(
        `/order-confirmation/?reference=${encodeURIComponent(reference)}`,
        websiteUrl
      ).toString(),

      cancel_url: new URL(
        `/order-confirmation/?reference=${encodeURIComponent(reference)}&payment=cancelled`,
        websiteUrl
      ).toString(),

      notify_url: new URL("/api/payments/itn", websiteUrl).toString(),

      name_first: firstName,
      name_last: lastName,
      email_address: customerEmail,

      m_payment_id: reference,
      amount: amount.toFixed(2),
      item_name: `STUDIO. order ${reference}`,
    };

    // Trim values and drop blanks so signed data === posted data.
    const cleanFields = Object.fromEntries(
      Object.entries(fields)
        .map(([key, value]) => [key, String(value).trim()])
        .filter(([, value]) => value !== "")
    );

    const signature = createSignature(cleanFields, passphrase);

    // Claim the handoff after all validation, immediately before releasing the
    // signed fields. Two tabs must not both start payment at the same time.
    const claim = await database.prepare(`
      UPDATE orders SET last_payment_handoff = unixepoch()
      WHERE id = ? AND payment_status = 'pending' AND request_digest IS ?
        AND last_payment_handoff IS NULL
    `).bind(reference, order.request_digest).run();
    if (claim.meta?.changes !== 1) {
      return json({ error: "A payment handoff has already been issued for this order. Check your order status before attempting another payment, or contact STUDIO for assistance." }, 409);
    }

    return json({
      success: true,
      action: processUrl,
      fields: {
        ...cleanFields,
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