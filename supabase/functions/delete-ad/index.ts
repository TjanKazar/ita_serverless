import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";
import { requireUser } from "../_shared/auth.ts";

type DeleteAdPayload = {
  id?: string;
};

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "DELETE") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const auth = await requireUser(req);
  if ("error" in auth) {
    return withCors(auth.error);
  }

  const url = new URL(req.url);
  let adId = url.searchParams.get("id");

  if (!adId) {
    const payload = await readJson<DeleteAdPayload>(req);
    adId = payload?.id ?? null;
  }

  if (!adId) {
    return withCors(jsonResponse({ error: "id is required" }, 400));
  }

  const supabase = getSupabaseClient({ authToken: auth.token });
  const { data, error } = await supabase
    .from("ads")
    .update({ status: "archived" })
    .eq("id", adId)
    .select()
    .single();

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  return withCors(jsonResponse({ data }));
});
