
import { env } from "cloudflare:workers";
import { createHash, timingSafeEqual } from "node:crypto";

export const prerender = false;

const PAYFAST_HOSTS = [
  "www.payfast.co.za",
  "sandbox.payfast.co.za",
  "w1w.payfast.co.za",
  "w2w.payfast.co.za",
];

function phpEncode(value) {
  return encodeURIComponent(String(value).trim())
    .replace(/[!'()*]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    )
    .replace(/%20/g, "+");
}

function createSignature(entries, passphrase) {
  const parts = entries
    .filter(([key, value]) => key !== "signature" && value !== "")
    .map(([key, value]) => `${key}=${phpEncode(value)}`);

  if (passphrase) {
    parts.push(`passphrase=${phpEncode(passphrase)}`);
  }

  return createHash("md5")
    .update(parts.join("&"))
    .digest("hex");
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));

  if (left.length !== right.length) return false;

  return timingSafeEqual(left, right);
}

async function getPayFastIps() {
  const addresses = new Set();

  for (const hostname of PAYFAST_HOSTS) {
    try {
      const response = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${hostname}&type=A`,
        {
          headers: {
            Accept: "application/dns-json",
          },
        }
      );

      if (!response.ok) continue;

      const result = await response.json();

      for (const record of result.Answer || []) {
        if (record.type === 1 && /^\d{1,3}(\.\d{1,3}){3}$/.test(record.data)) {
          addresses.add(record.data);
        }
      }
    } catch (error) {
      console.error("PayFast DNS lookup failed:", error);
    }
  }

  return addresses;
}

function parseAmount(value) {
  if (typeof value !== "string" || !/^\d+(\.\d{1,2})?$/.test(value)) {
    return null;
  }

  const [rand, cents = ""] = value.split(".");
  return Number(rand) * 100 + Number(cents.padEnd(2, "0"));
}

function response(status, message) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain",
      "Cache-Control": "no-store",
    },
  });
}

export async function POST({ request }) {
  try {
    if (env.PAYFAST_MODE !== "sandbox") {
      return response(503, "Sandbox ITN endpoint is disabled.");
    }

    const contentType = request.headers.get("content-type") || "";

    if (!contentType.includes("application/x-www-form-urlencoded")) {
      return response(415, "Invalid content type.");
    }

    const rawBody = await request.text();

    if (rawBody.length > 30000) {
      return response(413, "Payload too large.");
    }

    const params = new URLSearchParams(rawBody);
    const entries = [...params.entries()];
    const data = Object.fromEntries(entries);

    if (!data.signature || !data.m_payment_id) {
      return response(400, "Missing payment information.");
    }

    // 1. Verify the PayFast signature.
    const expectedSignature = createSignature(
      entries,
      env.PAYFAST_PASSPHRASE || ""
    );

    if (!safeEqual(expectedSignature, data.signature)) {
      return response(400, "Invalid signature.");
    }

    // 2. Verify the originating IP.
    // CF-Connecting-IP is supplied by Cloudflare at its edge.
    const senderIp = request.headers.get("CF-Connecting-IP");

    if (!senderIp) {
      return response(403, "Missing verified sender IP.");
    }

    const validIps = await getPayFastIps();

    if (!validIps.has(senderIp)) {
      return response(403, "Unrecognised payment notification source.");
    }

    // 3. Ask PayFast to validate the original notification.
    const validation = await fetch(
      "https://sandbox.payfast.co.za/eng/query/validate",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: rawBody,
      }
    );

    const validationText = (await validation.text()).trim();

    if (!validation.ok || validationText !== "VALID") {
      return response(400, "PayFast validation failed.");
    }

    // 4. Verify merchant and order.
    if (data.merchant_id !== env.PAYFAST_MERCHANT_ID) {
      return response(400, "Merchant ID mismatch.");
    }

    const reference = data.m_payment_id;

    if (!/^[A-F0-9-]{36}$/i.test(reference)) {
      return response(400, "Invalid order reference.");
    }

    const database = env.studio_orders;

    const order = await database.prepare(`
      SELECT id, total_amount, payment_status
      FROM orders
      WHERE id = ?
      LIMIT 1
    `).bind(reference).first();

    if (!order) {
      return response(404, "Order not found.");
    }

    // 5. Verify the amount exactly, in cents.
    const receivedAmount = parseAmount(data.amount_gross);
    const expectedAmount = Number(order.total_amount) * 100;

    if (
      receivedAmount === null ||
      receivedAmount !== expectedAmount
    ) {
      return response(400, "Payment amount mismatch.");
    }

    // Do not accept pending, failed or cancelled transactions.
    if (data.payment_status !== "COMPLETE") {
      return response(200, "Notification received; payment not complete.");
    }

    // Duplicate ITNs must not change an already paid order.
    if (order.payment_status === "paid") {
      return response(200, "Payment already recorded.");
    }

    if (order.payment_status !== "pending") {
      return response(200, "Order is not awaiting payment.");
    }

    // Only a verified payment can change these statuses.
    await database.prepare(`
      UPDATE orders
      SET
        payment_status = 'paid',
        fulfilment_status = 'pre_ordered',
        payment_reference = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND payment_status = 'pending'
    `).bind(
      data.pf_payment_id || reference,
      reference
    ).run();

    return response(200, "Payment successfully verified.");

  } catch (error) {
    console.error("PayFast ITN error:", error);

    return response(500, "Notification processing failed.");
  }
}
