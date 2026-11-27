import { createClient as createSupabaseClient } from "@supabase/supabase-js";

function cleanSupabaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
}

/**
 * Creates a server-side Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Only use this for operations that encounter database-level privilege errors (e.g. permission denied)
 * and ALWAYS enforce user_id explicitly in the query payload and filters!
 */
export function createAdminClient() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!rawUrl || !serviceKey) {
    return null;
  }

  const url = cleanSupabaseUrl(rawUrl);
  return createSupabaseClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
