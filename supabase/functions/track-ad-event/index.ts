import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

type TrackEventPayload = {
  ad_id: string;
  event_type: "view" | "favorite" | "message";
};

const allowedEvents = new Set(["view", "favorite", "message"]);

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const payload = await readJson<TrackEventPayload>(req);
  if (!payload) {
    return withCors(jsonResponse({ error: "Invalid JSON" }, 400));
  }

  if (!payload.ad_id || !allowedEvents.has(payload.event_type)) {
    return withCors(jsonResponse({ error: "Invalid payload" }, 400));
  }

  let actorId: string | null = null;
  const authHeader = req.headers.get("Authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    const authClient = getSupabaseClient({ authToken: token });
    const { data } = await authClient.auth.getUser(token);
    actorId = data.user?.id ?? null;
  }

  const supabase = getSupabaseClient({ useServiceRole: true });
  const { error } = await supabase.from("ad_events").insert({
    ad_id: payload.ad_id,
    actor_id: actorId,
    event_type: payload.event_type,
  });

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  if (payload.event_type === "view") {
    await supabase.rpc("increment_ad_views", {
      p_ad_id: payload.ad_id,
      p_delta: 1,
    });
  }

  return withCors(jsonResponse({ ok: true }));
});
