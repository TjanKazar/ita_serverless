import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

type DispatchPayload = {
  notification_id: string;
};

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const payload = await readJson<DispatchPayload>(req);
  if (!payload?.notification_id) {
    return withCors(jsonResponse({ error: "Invalid payload" }, 400));
  }

  const supabase = getSupabaseClient({ useServiceRole: true });
  const { data, error } = await supabase
    .from("notifications")
    .select("id, user_id, type, payload, status")
    .eq("id", payload.notification_id)
    .maybeSingle();

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  if (!data || data.status !== "pending") {
    return withCors(jsonResponse({ ok: true }));
  }

  console.log("Dispatch notification", data.id, data.type, data.user_id);

  const { error: updateError } = await supabase
    .from("notifications")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", data.id);

  if (updateError) {
    return withCors(jsonResponse({ error: updateError.message }, 400));
  }

  return withCors(jsonResponse({ ok: true }));
});
