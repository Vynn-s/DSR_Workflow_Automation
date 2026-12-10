import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (import.meta.env.DEV && (!url || !anonKey)) {
  console.warn("VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is not defined");
}

// Browser client: uses the public anon key only. Roles come from the backend, never from this client.
export const supabase = createClient(url ?? "", anonKey ?? "");
