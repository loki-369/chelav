import { createBrowserClient } from "@supabase/ssr";

function cleanSupabaseUrl(rawUrl: string): string {
  let cleaned = rawUrl.trim();
  // Remove trailing slashes and /rest/v1 if accidentally included
  cleaned = cleaned.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  return cleaned;
}

export function createClient() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!rawUrl || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY environment variables."
    );
  }

  const url = cleanSupabaseUrl(rawUrl);
  return createBrowserClient(url, key);
}
