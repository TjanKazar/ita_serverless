import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse, readJson } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";
import { requireUser } from "../_shared/auth.ts";

type CreateAdPayload = {
  title: string;
  description?: string;
  price: number | string;
  currency?: string;
  category: string;
  location?: string;
  status?: string;
};

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "POST") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const auth = await requireUser(req);
  if ("error" in auth) {
    return withCors(auth.error);
  }

  const payload = await readJson<CreateAdPayload>(req);
  if (!payload) {
    return withCors(jsonResponse({ error: "Invalid JSON" }, 400));
  }

  const title = typeof payload.title === "string" ? payload.title.trim() : "";
  const category = typeof payload.category === "string" ? payload.category.trim() : "";
  const priceValue = typeof payload.price === "string"
    ? Number(payload.price)
    : payload.price;

  if (title.length < 3) {
    return withCors(jsonResponse({ error: "Title is required" }, 400));
  }

  if (!category) {
    return withCors(jsonResponse({ error: "Category is required" }, 400));
  }

  if (!Number.isFinite(priceValue)) {
    return withCors(jsonResponse({ error: "Price must be a number" }, 400));
  }

  const status = payload.status === "published" ? "published" : "draft";
  const publishedAt = status === "published" ? new Date().toISOString() : null;

  const supabase = getSupabaseClient({ authToken: auth.token });
  const { data, error } = await supabase
    .from("ads")
    .insert({
      user_id: auth.user.id,
      title,
      description: payload.description ?? null,
      price: priceValue,
      currency: payload.currency ?? "EUR",
      category,
      location: payload.location ?? null,
      status,
      published_at: publishedAt,
    })
    .select()
    .single();

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  return withCors(jsonResponse({ data }, 201));
});
