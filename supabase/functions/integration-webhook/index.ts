import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

type IntegrationPayload = {
  source: string;
  event_type: string;
  payload?: unknown;
};

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const secret = Deno.env.get("INTEGRATION_WEBHOOK_SECRET") ?? "";
  if (!secret || req.headers.get("X-Webhook-Secret") !== secret) {
    return withCors(jsonResponse({ error: "Unauthorized" }, 401));
  }

  const payload = await readJson<IntegrationPayload>(req);
  if (!payload?.source || !payload?.event_type) {
    return withCors(jsonResponse({ error: "Invalid payload" }, 400));
  }

  const supabase = getSupabaseClient({ useServiceRole: true });
  const { error } = await supabase.from("integration_events").insert({
    source: payload.source,
    event_type: payload.event_type,
    payload: payload.payload ?? payload,
  });

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  return withCors(jsonResponse({ ok: true }));
});
