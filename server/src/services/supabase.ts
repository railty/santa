import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { config } from "../config.js";

export const supabaseAdmin: SupabaseClient | null = config.supabase.enabled
  ? createClient(config.supabase.url, config.supabase.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;

export interface VerifiedUser {
  id: string;
  email: string;
  user: User;
}

/**
 * Verifies a Supabase Bearer JWT from the Authorization header and ensures
 * the user has upgraded out of anonymous guest mode (has a verified email).
 */
export async function verifyAuthenticatedUser(
  authHeader: string | undefined,
): Promise<{ ok: true; user: VerifiedUser } | { ok: false; status: number; error: string }> {
  if (!supabaseAdmin) {
    return { ok: false, status: 500, error: "Supabase is not configured on the server" };
  }

  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: "Please sign in with your email or Google before generating a video.",
    };
  }

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) {
    return {
      ok: false,
      status: 401,
      error: "Your session expired. Please sign in again.",
    };
  }

  const isAnonymous = Boolean(data.user.is_anonymous || !data.user.email);
  if (isAnonymous || !data.user.email) {
    return {
      ok: false,
      status: 403,
      error: "Please add your email or continue with Google so we can email you when the video is ready.",
    };
  }

  return {
    ok: true,
    user: {
      id: data.user.id,
      email: data.user.email,
      user: data.user,
    },
  };
}
