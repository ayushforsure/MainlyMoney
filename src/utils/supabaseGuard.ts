export const ALLOWED_LOCAL_SUPABASE_ORIGINS = [
  'http://127.0.0.1:54321',
  'http://localhost:54321',
] as const;

export type AllowedLocalSupabaseOrigin = (typeof ALLOWED_LOCAL_SUPABASE_ORIGINS)[number];

export type UrlValidationResult =
  | { ok: true; origin: AllowedLocalSupabaseOrigin }
  | { ok: false; error: string };

/**
 * Validates that a Supabase API URL is strictly one of the local CLI endpoints:
 * http://127.0.0.1:54321 or http://localhost:54321.
 * No remote URLs, non-standard ports, HTTPS, or extra path segments are permitted.
 */
export function validateLocalSupabaseUrl(
  rawUrl: string | undefined | null,
  varName = 'SUPABASE_URL'
): UrlValidationResult {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      error: `${varName} is missing. In non-production mode it must be set to http://127.0.0.1:54321 or http://localhost:54321.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: `${varName} is not a valid URL.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: `${varName} must not contain credentials.`,
    };
  }

  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    return {
      ok: false,
      error: `${varName} must be a bare origin without a path (${parsed.origin}).`,
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      error: `${varName} must not contain query parameters or hash fragments.`,
    };
  }

  const origin = parsed.origin;
  if (
    parsed.protocol !== 'http:' ||
    !ALLOWED_LOCAL_SUPABASE_ORIGINS.includes(origin as AllowedLocalSupabaseOrigin)
  ) {
    return {
      ok: false,
      error:
        `Refusing non-local ${varName} ("${origin}") in non-production mode. ` +
        `Only ${ALLOWED_LOCAL_SUPABASE_ORIGINS.join(' or ')} is allowed.`,
    };
  }

  return {
    ok: true,
    origin: origin as AllowedLocalSupabaseOrigin,
  };
}

export interface BackendSupabaseEnvInput {
  nodeEnv?: string;
  supabaseUrl?: string;
  supabaseSecretKey?: string;
  supabasePublishableKey?: string;
  viteSupabaseUrl?: string;
  viteSupabaseAnonKey?: string;
}

export type BackendSupabaseValidationResult =
  | {
      ok: true;
      mode: 'development' | 'production';
      supabaseUrl: string;
      supabasePublishableKey: string;
      supabaseSecretKey: string;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Validates backend Supabase configuration before creating any client or making network calls.
 * In non-production mode, enforces strict local-only URLs and exact frontend/backend origin parity.
 */
export function validateBackendSupabaseConfig(
  input: BackendSupabaseEnvInput
): BackendSupabaseValidationResult {
  const isProd = input.nodeEnv === 'production';
  const backendUrl = typeof input.supabaseUrl === 'string' ? input.supabaseUrl.trim() : '';
  const secretKey = typeof input.supabaseSecretKey === 'string' ? input.supabaseSecretKey.trim() : '';
  const publishableKey =
    typeof input.supabasePublishableKey === 'string' ? input.supabasePublishableKey.trim() : '';

  if (isProd) {
    return {
      ok: true,
      mode: 'production',
      supabaseUrl: backendUrl,
      supabasePublishableKey: publishableKey,
      supabaseSecretKey: secretKey,
    };
  }

  const backendCheck = validateLocalSupabaseUrl(backendUrl, 'SUPABASE_URL');
  if (!backendCheck.ok) {
    return backendCheck;
  }

  const viteUrl = typeof input.viteSupabaseUrl === 'string' ? input.viteSupabaseUrl.trim() : '';
  const frontendCheck = validateLocalSupabaseUrl(viteUrl, 'VITE_SUPABASE_URL');
  if (!frontendCheck.ok) {
    return frontendCheck;
  }

  if (backendCheck.origin !== frontendCheck.origin) {
    return {
      ok: false,
      error:
        `Frontend/backend Supabase origin mismatch: SUPABASE_URL is "${backendCheck.origin}" ` +
        `while VITE_SUPABASE_URL is "${frontendCheck.origin}". Both must match exactly.`,
    };
  }

  if (!publishableKey) {
    return {
      ok: false,
      error:
        'SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) is required in non-production mode (set in .env.local).',
    };
  }

  if (!secretKey) {
    return {
      ok: false,
      error:
        'SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is required in non-production mode (set in .env.local).',
    };
  }

  return {
    ok: true,
    mode: 'development',
    supabaseUrl: backendCheck.origin,
    supabasePublishableKey: publishableKey,
    supabaseSecretKey: secretKey,
  };
}

export interface FrontendSupabaseResolveOptions {
  isDev: boolean;
  viteUrl?: string;
  viteAnonKey?: string;
  fetchConfig?: () => Promise<{ supabaseUrl?: string; supabaseAnonKey?: string } | null>;
}

export type FrontendSupabaseResolution =
  | { ok: true; url: string; anonKey: string }
  | { ok: false; error: string };

/**
 * Resolves frontend Supabase credentials safely.
 * In Vite dev mode, requires explicit VITE_SUPABASE_* local variables and never falls back to /api/auth/config.
 * In production builds, preserves fallback to /api/auth/config when VITE_SUPABASE_* is omitted.
 */
export async function resolveFrontendSupabaseConfig(
  options: FrontendSupabaseResolveOptions
): Promise<FrontendSupabaseResolution> {
  const viteUrl = typeof options.viteUrl === 'string' ? options.viteUrl.trim() : '';
  const viteAnonKey = typeof options.viteAnonKey === 'string' ? options.viteAnonKey.trim() : '';

  if (options.isDev) {
    const urlCheck = validateLocalSupabaseUrl(viteUrl, 'VITE_SUPABASE_URL');
    if (!urlCheck.ok) {
      return urlCheck;
    }

    if (!viteAnonKey) {
      return {
        ok: false,
        error:
          'VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY) is missing in development mode.',
      };
    }

    return {
      ok: true,
      url: urlCheck.origin,
      anonKey: viteAnonKey,
    };
  }

  // Production mode: preserve existing VITE_* or /api/auth/config fallback
  let url = viteUrl;
  let anonKey = viteAnonKey;

  if ((!url || !anonKey) && options.fetchConfig) {
    try {
      const remoteConfig = await options.fetchConfig();
      if (remoteConfig) {
        url = (remoteConfig.supabaseUrl || '').trim();
        anonKey = (remoteConfig.supabaseAnonKey || '').trim();
      }
    } catch {
      // Fall back to offline / demo mode if config endpoint is unreachable
    }
  }

  if (!url || !anonKey) {
    return {
      ok: false,
      error: 'Supabase configuration is unavailable.',
    };
  }

  return {
    ok: true,
    url,
    anonKey,
  };
}
