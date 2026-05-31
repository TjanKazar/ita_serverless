import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

type SignupPayload = {
  user_id: string;
  email?: string | null;
  phone?: string | null;
};

function makeUsername(userId: string, email?: string | null): string {
  if (email) {
    const base = email.split("@")[0]?.trim();
    if (base) {
      return base.slice(0, 32);
    }
  }
  return `user_${userId.slice(0, 8)}`;
}

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const payload = await readJson<SignupPayload>(req);
  if (!payload?.user_id) {
    return withCors(jsonResponse({ error: "Invalid payload" }, 400));
  }

  const username = makeUsername(payload.user_id, payload.email);

  const supabase = getSupabaseClient({ useServiceRole: true });
  await supabase.from("profiles").upsert({
    user_id: payload.user_id,
    username,
    display_name: username,
  });

  await supabase.from("notifications").insert({
    user_id: payload.user_id,
    type: "welcome",
    payload: {
      email: payload.email,
    },
  });

  return withCors(jsonResponse({ ok: true }));
});
