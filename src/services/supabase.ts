import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  FrontendSupabaseResolveOptions,
  resolveFrontendSupabaseConfig,
} from '../utils/supabaseGuard';

let supabaseInstance: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient | null> | null = null;

export type FrontendClientFactory = (
  url: string,
  anonKey: string
) => SupabaseClient;

export interface GuardedFrontendClientOptions extends FrontendSupabaseResolveOptions {
  clientFactory?: FrontendClientFactory;
}

/**
 * Resolves configuration and creates a Supabase client only if safety validation passes.
 * Never invokes clientFactory or fetchConfig on invalid dev configuration.
 */
export async function createGuardedSupabaseClient(
  options: GuardedFrontendClientOptions
): Promise<{ client: SupabaseClient | null; error?: string }> {
  const resolution = await resolveFrontendSupabaseConfig({
    isDev: options.isDev,
    viteUrl: options.viteUrl,
    viteAnonKey: options.viteAnonKey,
    fetchConfig: options.fetchConfig,
  });

  if (!resolution.ok) {
    return { client: null, error: resolution.error };
  }

  const factory: FrontendClientFactory =
    options.clientFactory ??
    ((url, anonKey) =>
      createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      }));

  return {
    client: factory(resolution.url, resolution.anonKey),
  };
}

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (supabaseInstance) return supabaseInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const isDev = Boolean(import.meta.env.DEV);
    const { client, error } = await createGuardedSupabaseClient({
      isDev,
      viteUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
      viteAnonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY ||
        import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined,
      fetchConfig: async () => {
        const res = await fetch('/api/auth/config');
        if (!res.ok) return null;
        return (await res.json()) as {
          supabaseUrl?: string;
          supabaseAnonKey?: string;
        };
      },
    });

    if (!client) {
      if (isDev && error) {
        console.error(`[Supabase Safety Guard] ${error}`);
      }
      return null;
    }

    supabaseInstance = client;
    return supabaseInstance;
  })();

  return initPromise;
}

export function getSyncSupabaseClient(): SupabaseClient | null {
  return supabaseInstance;
}
