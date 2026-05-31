import { serve } from "https://deno.land/std@0.210.0/http/server.ts";
import { handleOptions, withCors } from "../_shared/cors.ts";
import { jsonResponse } from "../_shared/response.ts";
import { getSupabaseClient } from "../_shared/supabase.ts";

serve(async (req) => {
  const options = handleOptions(req);
  if (options) {
    return options;
  }

  if (req.method !== "GET") {
    return withCors(jsonResponse({ error: "Method not allowed" }, 405));
  }

  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "published";
  const category = url.searchParams.get("category");
  const query = url.searchParams.get("q");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 20), 50);
  const offset = Number(url.searchParams.get("offset") ?? 0);

  const supabase = getSupabaseClient();
  let dbQuery = supabase
    .from("ads")
    .select(
      "id, title, description, price, currency, category, location, status, created_at, published_at, images_count, views_count",
      { count: "exact" },
    )
    .order("created_at", { ascending: false });

  if (status !== "all") {
    dbQuery = dbQuery.eq("status", status);
  }

  if (category) {
    dbQuery = dbQuery.eq("category", category);
  }

  if (query) {
    const escaped = query.replace(/%/g, "\\%");
    dbQuery = dbQuery.or(`title.ilike.%${escaped}%,description.ilike.%${escaped}%`);
  }

  dbQuery = dbQuery.range(offset, offset + Math.max(limit, 1) - 1);

  const { data, error, count } = await dbQuery;

  if (error) {
    return withCors(jsonResponse({ error: error.message }, 400));
  }

  return withCors(jsonResponse({ data, count, limit, offset }));
});
