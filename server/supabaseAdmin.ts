import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let cachedConfigSig = '';

export function getServerSupabaseConfig(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
} {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceRoleKey };
}

export function isServerSupabaseConfigured(): boolean {
  const { url, serviceRoleKey } = getServerSupabaseConfig();
  return Boolean(url && serviceRoleKey);
}

/**
 * Returns a server-only Supabase client authenticated with the service role key.
 * Returns null if SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY are not yet configured.
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  const { url, serviceRoleKey } = getServerSupabaseConfig();
  if (!url || !serviceRoleKey) return null;

  const sig = `${url}|${serviceRoleKey.slice(0, 12)}`;
  if (cachedAdminClient && cachedConfigSig === sig) {
    return cachedAdminClient;
  }

  cachedAdminClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedConfigSig = sig;
  return cachedAdminClient;
}
