import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) return reply({ error: "Sign in is required." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const razorpayKeyId = Deno.env.get("RAZORPAY_KEY_ID");
    const razorpayKeySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
    if (!supabaseUrl || !serviceKey || !razorpayKeyId || !razorpayKeySecret) {
      return reply({ error: "PRO billing is not configured yet." }, 503);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData.user) return reply({ error: "Invalid sign-in session." }, 401);

    const body = await req.json().catch(() => ({}));
    const planCode = body?.plan;
    if (planCode !== "monthly" && planCode !== "yearly") {
      return reply({ error: "Choose a valid PRO plan." }, 400);
    }

    // Razorpay plan IDs are identifiers, not credentials. Keep the selected
    // approved plan IDs in server-side code; API credentials remain secrets.
    const planId = planCode === "monthly"
      ? "plan_UF4xrRd6Wsx9dZ"
      : "plan_UF502KYsR9MojL";

    const auth = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
    const response = await fetch("https://api.razorpay.com/v1/subscriptions", {
      method: "POST",
      headers: {
        "Authorization": `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        plan_id: planId,
        total_count: planCode === "monthly" ? 120 : 10,
        quantity: 1,
        customer_notify: true,
        notes: {
          user_id: userData.user.id,
          plan_code: planCode,
          product: "QuickUtilityHub PRO",
        },
      }),
    });

    const result = await response.json();
    if (!response.ok) {
      console.error("Razorpay subscription creation failed", response.status);
      return reply({ error: "Could not start checkout. Please try again later." }, 502);
    }

    const { error: insertError } = await admin.from("pro_memberships").upsert({
      user_id: userData.user.id,
      provider: "razorpay",
      provider_subscription_id: result.id,
      plan_code: planCode,
      status: result.status ?? "created",
    }, { onConflict: "provider_subscription_id" });

    if (insertError) {
      console.error("Membership record insert failed", insertError.message);
      return reply({ error: "Could not save subscription record." }, 500);
    }

    return reply({
      subscription_id: result.id,
      razorpay_key_id: razorpayKeyId,
      status: result.status,
      plan: planCode,
      amount_inr: planCode === "monthly" ? 99 : 799,
      message: "Subscription created. Complete Razorpay checkout to authorize billing.",
    });
  } catch (error) {
    console.error("Create subscription error", error);
    return reply({ error: "Unexpected server error." }, 500);
  }
});
