import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

type MediaPayload = {
  bucket_id: string;
  name: string;
  metadata?: Record<string, unknown>;
  owner?: string | null;
};

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const payload = await readJson<MediaPayload>(req);
  if (!payload?.bucket_id || !payload?.name) {
    return withCors(jsonResponse({ error: "Invalid payload" }, 400));
  }

  if (payload.bucket_id !== "ad-media") {
    return withCors(jsonResponse({ ok: true }));
  }

  const parts = payload.name.split("/");
  if (parts.length < 3 || parts[0] !== "ads") {
    return withCors(jsonResponse({ ok: true }));
  }

  const adId = parts[1];

  const supabase = getSupabaseClient({ useServiceRole: true });
  const { error } = await supabase.from("ad_images").upsert({
    ad_id: adId,
    object_path: payload.name,
  }, { onConflict: "object_path" });

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  await supabase.rpc("increment_ad_images", { p_ad_id: adId, p_delta: 1 });

  return withCors(jsonResponse({ ok: true }));
});
