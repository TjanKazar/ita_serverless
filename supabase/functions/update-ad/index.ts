import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";
import { requireUser } from "../_shared/auth.ts";

type UpdateAdPayload = {
  id: string;
  title?: string;
  description?: string;
  price?: number | string;
  currency?: string;
  category?: string;
  location?: string;
  status?: string;
};

const allowedStatuses = new Set(["draft", "published", "sold", "archived"]);

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "PATCH") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const auth = await requireUser(req);
  if ("error" in auth) {
    return withCors(auth.error);
  }

  const payload = await readJson<UpdateAdPayload>(req);
  if (!payload) {
    return withCors(jsonResponse({ error: "Invalid JSON" }, 400));
  }

  if (!payload.id) {
    return withCors(jsonResponse({ error: "id is required" }, 400));
  }

  const updates: Record<string, unknown> = {};

  if (typeof payload.title === "string") {
    const title = payload.title.trim();
    if (title.length < 3) {
      return withCors(jsonResponse({ error: "Title is too short" }, 400));
    }
    updates.title = title;
  }

  if (typeof payload.description === "string") {
    updates.description = payload.description;
  }

  if (payload.price !== undefined) {
    const priceValue = typeof payload.price === "string"
      ? Number(payload.price)
      : payload.price;
    if (!Number.isFinite(priceValue)) {
      return withCors(jsonResponse({ error: "Price must be a number" }, 400));
    }
    updates.price = priceValue;
  }

  if (typeof payload.currency === "string") {
    updates.currency = payload.currency;
  }

  if (typeof payload.category === "string") {
    const category = payload.category.trim();
    if (!category) {
      return withCors(jsonResponse({ error: "Category is required" }, 400));
    }
    updates.category = category;
  }

  if (typeof payload.location === "string") {
    updates.location = payload.location;
  }

  if (typeof payload.status === "string") {
    if (!allowedStatuses.has(payload.status)) {
      return withCors(jsonResponse({ error: "Invalid status" }, 400));
    }
    updates.status = payload.status;
    if (payload.status === "published") {
      updates.published_at = new Date().toISOString();
    }
  }

  if (Object.keys(updates).length === 0) {
    return withCors(jsonResponse({ error: "No fields to update" }, 400));
  }

  const supabase = getSupabaseClient({ authToken: auth.token });
  const { data, error } = await supabase
    .from("ads")
    .update(updates)
    .eq("id", payload.id)
    .select()
    .single();

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  return withCors(jsonResponse({ data }));
});
