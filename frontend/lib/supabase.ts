import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const SUPABASE_SETUP_MESSAGE =
  "Supabase is not configured. Copy frontend/.env.local.example to frontend/.env.local, " +
  "fill in your project URL and publishable key, then restart `npm run dev`.";

export function isSupabaseConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (client) return client;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) throw new Error(SUPABASE_SETUP_MESSAGE);

  client = createClient(url, key);
  return client;
}
