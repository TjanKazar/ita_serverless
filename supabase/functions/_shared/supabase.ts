import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

type ClientOptions = {
  authToken?: string;
  useServiceRole?: boolean;
};

export function getSupabaseClient(options: ClientOptions = {}): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const key = options.useServiceRole ? serviceKey : anonKey;

  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL or key env vars.");
  }

  const headers: Record<string, string> = {};
  if (options.authToken) {
    headers["Authorization"] = `Bearer ${options.authToken}`;
  }

  return createClient(url, key, { global: { headers } });
}
