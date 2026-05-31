import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

type RollupPayload = {
  day?: string;
};

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const payload = await readJson<RollupPayload>(req);
  const targetDay = payload?.day ?? formatDate(new Date(Date.now() - 86400000));

  const supabase = getSupabaseClient({ useServiceRole: true });
  const { error } = await supabase.rpc("rollup_ad_metrics", {
    target_day: targetDay,
  });

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  return withCors(jsonResponse({ ok: true, day: targetDay }));
});
