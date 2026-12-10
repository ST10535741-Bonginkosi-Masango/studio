import { env } from "cloudflare:workers";
import {
  createHash,
  timingSafeEqual,
} from "node:crypto";

export const prerender = false;

const PAYFAST_VALIDATE_URL =
  "https://sandbox.payfast.co.za/eng/query/validate";

// PayFast's published ITN IPv4 ranges.
const PAYFAST_IP_RANGES = [
  "197.97.145.144/28",
  "41.74.179.192/27",
  "102.216.36.0/28",
  "102.216.36.128/28",
  "144.126.193.139/32",
];

// ITN values must be URL-encoded without trimming.
// PayFast's ITN example uses the received values as-is.
function phpEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*~]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    )
    .replace(/%20/g, "+");
}

function createSignature(entries, passphrase) {
  const parts = entries
    .filter(([key]) => key !== "signature")
    .map(([key, value]) =>
      `${key}=${phpEncode(value)}`
    );

  if (passphrase) {
    parts.push(
      `passphrase=${phpEncode(passphrase.trim())}`
    );
  }

  return createHash("md5")
    .update(parts.join("&"), "utf8")
    .digest("hex");
}

function safeEqual(a, b) {
  const left = Buffer.from(
    String(a || "").toLowerCase(),
    "utf8"
  );

  const right = Buffer.from(
    String(b || "").toLowerCase(),
    "utf8"
  );

  if (left.length !== right.length) {
    return false;
  }

  return timingSafeEqual(left, right);
}

function parseIPv4(ip) {
  const parts = String(ip).split(".");

  if (parts.length !== 4) {
    return null;
  }

  const octets = parts.map(Number);

  if (
    octets.some(
      (part, index) =>
        !/^\d{1,3}$/.test(parts[index]) ||
        !Number.isInteger(part) ||
        part < 0 ||
        part > 255
    )
  ) {
    return null;
  }

  return (
    ((octets[0] << 24) >>> 0) +
    (octets[1] << 16) +
    (octets[2] << 8) +
    octets[3]
  ) >>> 0;
}

function isIpInRange(ip, cidr) {
  const [network, prefixText] = cidr.split("/");
  const ipNumber = parseIPv4(ip);
  const networkNumber = parseIPv4(network);
  const prefix = Number(prefixText);

  if (
    ipNumber === null ||
    networkNumber === null ||
    !Number.isInteger(prefix) ||
    prefix < 0 ||
    prefix > 32
  ) {
    return false;
  }

  const mask =
    prefix === 0
      ? 0
      : (0xffffffff << (32 - prefix)) >>> 0;

  return (
    (ipNumber & mask) ===
    (networkNumber & mask)
  );
}

function isPayFastIp(ip) {
  return PAYFAST_IP_RANGES.some((range) =>
    isIpInRange(ip, range)
  );
}

function parseAmount(value) {
  if (
    typeof value !== "string" ||
    !/^\d{1,10}(\.\d{1,2})?$/.test(value)
  ) {
    return null;
  }

  const [rand, cents = ""] = value.split(".");

  const amountInCents =
    BigInt(rand) * 100n +
    BigInt(cents.padEnd(2, "0") || "0");

  if (
    amountInCents >
    BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    return null;
  }

  return Number(amountInCents);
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
      return response(
        503,
        "Sandbox ITN endpoint is disabled."
      );
    }

    const contentType = (
      request.headers.get("content-type") || ""
    ).split(";")[0].trim().toLowerCase();

    if (
      contentType !==
      "application/x-www-form-urlencoded"
    ) {
      return response(415, "Invalid content type.");
    }

    const contentLength = Number(
      request.headers.get("content-length") || 0
    );

    if (contentLength > 30000) {
      return response(413, "Payload too large.");
    }

    const rawBody = await request.text();

    if (
      new TextEncoder().encode(rawBody).length > 30000
    ) {
      return response(413, "Payload too large.");
    }

    const params = new URLSearchParams(rawBody);
    const entries = [...params.entries()];

    if (entries.length === 0 || entries.length > 100) {
      return response(400, "Invalid notification fields.");
    }

    const seenKeys = new Set();

    for (const [key] of entries) {
      if (seenKeys.has(key)) {
        return response(
          400,
          "Duplicate notification fields."
        );
      }

      seenKeys.add(key);
    }

    const data = Object.fromEntries(entries);

    if (
      !data.signature ||
      !/^[a-f0-9]{32}$/i.test(data.signature) ||
      !data.m_payment_id ||
      !data.pf_payment_id ||
      !data.merchant_id ||
      !data.amount_gross ||
      !data.payment_status
    ) {
      return response(
        400,
        "Missing or invalid payment information."
      );
    }

    // PayFast sends signature last.
    if (entries[entries.length - 1]?.[0] !== "signature") {
      return response(
        400,
        "Invalid notification format."
      );
    }

    // 1. Verify the notification signature.
    const passphrase = String(
      env.PAYFAST_PASSPHRASE || ""
    ).trim();

    const expectedSignature = createSignature(
      entries,
      passphrase
    );

    if (!safeEqual(expectedSignature, data.signature)) {
      return response(400, "Invalid signature.");
    }

    // 2. Verify the connecting IP against PayFast's
    // published IP ranges.
    const senderIp = request.headers.get(
      "CF-Connecting-IP"
    );

    if (!senderIp || !isPayFastIp(senderIp)) {
      return response(
        403,
        "Unrecognised payment notification source."
      );
    }

    // 3. Verify the merchant.
    const merchantId = String(
      env.PAYFAST_MERCHANT_ID || ""
    ).trim();

    if (
      !merchantId ||
      data.merchant_id !== merchantId
    ) {
      return response(400, "Merchant ID mismatch.");
    }

    // 4. Verify the notification directly with PayFast.
    // Preserve field order and include every field before signature.
    const validationBody = entries
      .filter(([key]) => key !== "signature")
      .map(([key, value]) =>
        `${key}=${phpEncode(value)}`
      )
      .join("&");

    const validation = await fetch(
      PAYFAST_VALIDATE_URL,
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
        body: validationBody,
        signal: AbortSignal.timeout(10000),
      }
    );

    const validationText = (
      await validation.text()
    ).trim();

    if (
      !validation.ok ||
      validationText !== "VALID"
    ) {
      return response(
        400,
        "PayFast validation failed."
      );
    }

    // 5. Validate the order reference.
    const reference = data.m_payment_id;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)
    ) {
      return response(400, "Invalid order reference.");
    }

    const database = env.studio_orders;

    if (!database) {
      return response(
        503,
        "Order service unavailable."
      );
    }

    const order = await database.prepare(`
      SELECT
      id,
      total_amount,
      currency,
      payment_status,
      payment_reference
      FROM orders
      WHERE id = ?
      LIMIT 1
      `).bind(reference).first();

    if (!order) {
      return response(404, "Order not found.");
    }

    if (order.currency !== "ZAR") {
      return response(400, "Order currency mismatch.");
    }

    // 6. Compare PayFast's gross amount with D1.
    const receivedAmount = parseAmount(
      data.amount_gross
    );

    const storedAmount = Number(order.total_amount);

    if (
      !Number.isSafeInteger(storedAmount) ||
      storedAmount <= 0
    ) {
      return response(
        500,
        "Stored order amount is invalid."
      );
    }

    const expectedAmount = storedAmount * 100;

    if (
      !Number.isSafeInteger(expectedAmount) ||
      receivedAmount === null ||
      receivedAmount !== expectedAmount
    ) {
      return response(400, "Payment amount mismatch.");
    }

    // A verified cancellation proves this PayFast attempt did not complete.
    // Release the handoff once so the customer can retry. Remember its PayFast
    // ID: a delayed duplicate cancellation must not release a newer handoff.
    if (data.payment_status === "CANCELLED") {
      const cancellation = await database.prepare(`
        UPDATE orders
        SET last_payment_handoff = NULL,
            last_cancelled_payment_id = ?
        WHERE id = ?
          AND payment_status = 'pending'
          AND last_payment_handoff IS NOT NULL
          AND (last_cancelled_payment_id IS NULL OR last_cancelled_payment_id <> ?)
      `).bind(data.pf_payment_id, reference, data.pf_payment_id).run();

      return response(
        200,
        cancellation.meta?.changes === 1
          ? "Payment cancellation verified; another payment attempt is available."
          : "Cancellation notification received."
      );
    }

    // Only COMPLETE can mark an order as paid. Other statuses never settle it.
    if (data.payment_status !== "COMPLETE") {
      return response(
        200,
        "Notification received; payment not complete."
      );
    }

    if (order.payment_status === "paid") {
  if (order.payment_reference !== data.pf_payment_id) {
    console.error(
      "Payment reference mismatch for already-paid order:",
      reference
    );

    return response(
      409,
      "Payment reference mismatch for already-paid order."
    );
  }

  return response(
    200,
    "Payment already recorded."
  );
}

    if (order.payment_status !== "pending") {
      return response(
        200,
        "Order is not awaiting payment."
      );
    }

    // 8. Record the actual PayFast payment reference.
    const paymentReference = data.pf_payment_id;

    // 9. Atomic update: only one notification can move
    // this order from pending to paid.
    const update = await database.prepare(`
      UPDATE orders
      SET
        payment_status = 'paid',
        fulfilment_status = 'pre_ordered',
        payment_reference = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND payment_status = 'pending'
        AND NOT EXISTS (SELECT 1 FROM orders WHERE payment_reference = ?)
    `).bind(
      paymentReference,
      reference,
      paymentReference
    ).run();

    if (update.meta?.changes === 0) {
      const latestOrder = await database.prepare(`
        SELECT payment_status, payment_reference
        FROM orders
        WHERE id = ?
        LIMIT 1
      `).bind(reference).first();

      if (latestOrder?.payment_status === "paid") {
        if (latestOrder.payment_reference !== paymentReference) {
          console.error(
            "Concurrent payment reference mismatch for order:",
            reference
          );
          return response(
            409,
            "Payment reference mismatch for already-paid order."
          );
        }

        return response(
          200,
          "Payment already recorded."
        );
      }

      return response(
        409,
        "Order payment status could not be updated."
      );
    }

    return response(
      200,
      "Payment successfully verified."
    );

  } catch (error) {
    console.error("PayFast ITN error:", error);

    return response(
      500,
      "Notification processing failed."
    );
  }
}