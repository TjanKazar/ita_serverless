import { getSupabaseClient } from "./supabase.ts";

type AuthResult =
  | { user: { id: string; email?: string }; token: string }
  | { error: Response };

export async function requireUser(req: Request): Promise<AuthResult> {
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";

  if (!token) {
    return { error: new Response("Unauthorized", { status: 401 }) };
  }

  const supabase = getSupabaseClient({ authToken: token });
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return { error: new Response("Unauthorized", { status: 401 }) };
  }

  return { user: data.user, token };
}
