import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) {
      return Response.json({ is_pro: false, error: "Sign in required." }, { status: 401, headers: corsHeaders });
    }

    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) {
      return Response.json({ is_pro: false, error: "Membership service not configured." }, { status: 503, headers: corsHeaders });
    }

    const admin = createClient(url, key);
    const { data: userData, error: authError } = await admin.auth.getUser(token);
    if (authError || !userData.user) {
      return Response.json({ is_pro: false, error: "Invalid session." }, { status: 401, headers: corsHeaders });
    }

    const now = Math.floor(Date.now() / 1000);
    const { data, error } = await admin.from("pro_memberships")
      .select("plan_code,status,current_end")
      .eq("user_id", userData.user.id)
      .eq("status", "active")
      .gt("current_end", now)
      .order("current_end", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    return Response.json({
      is_pro: Boolean(data),
      plan: data?.plan_code ?? null,
      valid_until: data?.current_end ?? null,
    }, { headers: corsHeaders });
  } catch (error) {
    console.error("PRO access check failed", error);
    return Response.json({ is_pro: false, error: "Could not verify membership." }, { status: 500, headers: corsHeaders });
  }
});
