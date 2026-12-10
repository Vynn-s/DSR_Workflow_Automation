import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import config from "./env";

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

// Service-role client: server-only. Verifies access tokens and manages auth users; never expose this key.
export const supabaseAdmin: SupabaseClient = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, clientOptions);

/** True if the email/password pair signs in. Uses a throwaway client so no session is kept. */
export async function verifyPassword(email: string, password: string): Promise<boolean> {
	const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, clientOptions);
	const { error } = await client.auth.signInWithPassword({ email, password });
	return !error;
}
