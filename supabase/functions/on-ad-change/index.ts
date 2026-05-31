import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

type AdRecord = {
  id: string;
  user_id: string;
  title?: string;
  description?: string;
  status?: string;
  price?: number | string;
};

type ChangePayload = {
  type?: string;
  record?: AdRecord;
  old?: AdRecord | null;
};

function toNumber(value: number | string | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  const parsed = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(parsed) ? parsed : null;
}

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const payload = await readJson<ChangePayload>(req);
  if (!payload?.record) {
    return withCors(jsonResponse({ error: "Missing record" }, 400));
  }

  const record = payload.record;
  const previous = payload.old ?? null;

  const supabase = getSupabaseClient({ useServiceRole: true });

  const blocklist = (Deno.env.get("BLOCKLIST_TERMS") ?? "")
    .split(",")
    .map((term) => term.trim())
    .filter(Boolean);

  if (blocklist.length) {
    const haystack = `${record.title ?? ""} ${record.description ?? ""}`.toLowerCase();
    const matched = blocklist.find((term) => haystack.includes(term.toLowerCase()));
    if (matched) {
      await supabase.rpc("flag_ad", {
        p_ad_id: record.id,
        p_reason: `blocked_term:${matched}`,
      });
    }
  }

  if (record.status === "published" && previous?.status !== "published") {
    await supabase.from("notifications").insert({
      user_id: record.user_id,
      type: "ad_published",
      payload: { ad_id: record.id },
    });
  }

  const oldPrice = toNumber(previous?.price);
  const newPrice = toNumber(record.price);
  if (oldPrice !== null && newPrice !== null && oldPrice > 0) {
    const threshold = Number(Deno.env.get("PRICE_DROP_THRESHOLD") ?? "0.2");
    const dropRatio = (oldPrice - newPrice) / oldPrice;
    if (dropRatio >= threshold) {
      await supabase.from("notifications").insert({
        user_id: record.user_id,
        type: "price_drop",
        payload: { ad_id: record.id, old_price: oldPrice, new_price: newPrice },
      });
    }
  }

  return withCors(jsonResponse({ ok: true }));
});
