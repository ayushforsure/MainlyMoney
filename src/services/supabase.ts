import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabaseInstance: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient | null> | null = null;

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (supabaseInstance) return supabaseInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    let url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    let anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ||
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined;

    if (!url || !anonKey) {
      try {
        const res = await fetch('/api/auth/config');
        if (res.ok) {
          const data = await res.json();
          url = data.supabaseUrl;
          anonKey = data.supabaseAnonKey;
        }
      } catch {
        // Fall back to offline / demo mode
      }
    }

    if (url && anonKey) {
      supabaseInstance = createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
      return supabaseInstance;
    }

    return null;
  })();

  return initPromise;
}

export function getSyncSupabaseClient(): SupabaseClient | null {
  return supabaseInstance;
}

