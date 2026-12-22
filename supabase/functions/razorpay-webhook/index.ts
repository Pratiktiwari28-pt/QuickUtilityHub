import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const encoder = new TextEncoder();

function toHex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    const webhookSecret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!webhookSecret || !supabaseUrl || !serviceKey) return new Response("Webhook is not configured", { status: 503 });

    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature") ?? "";
    const expected = await hmacSha256(webhookSecret, rawBody);
    if (!signature || !safeEqual(signature, expected)) return new Response("Invalid signature", { status: 401 });

    const event = JSON.parse(rawBody);
    const subscription = event?.payload?.subscription?.entity;
    if (!subscription?.id) return new Response("Ignored", { status: 200 });

    const admin = createClient(supabaseUrl, serviceKey);
    const notes = subscription.notes ?? {};
    const userId = notes.user_id;
    const planCode = notes.plan_code;
    if (!userId || !["monthly", "yearly"].includes(planCode)) {
      console.error("Webhook missing expected subscription notes", subscription.id);
      return new Response("Subscription metadata missing", { status: 400 });
    }

    const statusByEvent: Record<string, string> = {
      "subscription.authenticated": "authenticated",
      "subscription.activated": "active",
      "subscription.charged": "active",
      "subscription.pending": "pending",
      "subscription.halted": "halted",
      "subscription.paused": "paused",
      "subscription.resumed": "active",
      "subscription.cancelled": "cancelled",
      "subscription.completed": "completed",
    };
    const status = statusByEvent[event.event];
    if (!status) return new Response("Event ignored", { status: 200 });

    const { error } = await admin.from("pro_memberships").upsert({
      user_id: userId, provider: "razorpay", provider_subscription_id: subscription.id,
      plan_code: planCode, status, current_start: subscription.current_start ?? null,
      current_end: subscription.current_end ?? null, updated_at: new Date().toISOString(),
    }, { onConflict: "provider_subscription_id" });
    if (error) {
      console.error("Webhook membership update failed", error.message);
      return new Response("Could not update membership", { status: 500 });
    }

    // Store successful subscription charges once per Razorpay payment ID.
    if (event.event === "subscription.charged") {
      const payment = event?.payload?.payment?.entity;
      if (payment?.id && Number.isInteger(payment.amount) && payment.amount >= 0) {
        const paidAt = payment.created_at ? new Date(payment.created_at * 1000).toISOString() : new Date().toISOString();
        const { error: paymentError } = await admin.from("pro_payment_events").upsert({
          provider: "razorpay", provider_payment_id: payment.id,
          provider_subscription_id: subscription.id, user_id: userId, plan_code: planCode,
          amount_paise: payment.amount, currency: payment.currency ?? "INR",
          payment_status: payment.status ?? "captured", paid_at: paidAt,
        }, { onConflict: "provider_payment_id" });
        if (paymentError) {
          console.error("Payment revenue record failed", paymentError.message);
          return new Response("Could not record payment", { status: 500 });
        }
      } else {
        console.error("Subscription charge event did not contain a usable payment entity", subscription.id);
      }
    }
    return new Response("ok", { status: 200 });
  } catch (error) {
    console.error("Webhook processing error", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});