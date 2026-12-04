import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  BackendSupabaseValidationResult,
  validateBackendSupabaseConfig,
} from './supabaseGuard';

const SUPABASE_ENV_KEYS = [
  'SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_ANON_KEY',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
] as const;

// Matches Vite's development-mode env file precedence (highest to lowest).
const DEV_ENV_FILES = [
  '.env.development.local',
  '.env.local',
  '.env.development',
] as const;

export interface LoadServerEnvOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
}

function normalizeUrlForConflictCheck(raw: string): string {
  const trimmed = raw.trim();
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed;
  }
}

function validateAndCollectDevEnvConflicts(
  cwd: string,
  targetEnv: Record<string, string | undefined>
): Array<{ fileName: string; filePath: string }> {
  const existingFiles: Array<{ fileName: string; filePath: string }> = [];
  const seenBackendUrls: Array<{ fileName: string; normalized: string }> = [];
  const seenFrontendUrls: Array<{ fileName: string; normalized: string }> = [];
  const seenValuesByKey = new Map<string, { fileName: string; value: string }>();

  for (const fileName of DEV_ENV_FILES) {
    const filePath = path.resolve(cwd, fileName);
    if (!fs.existsSync(filePath)) continue;

    existingFiles.push({ fileName, filePath });
    const parsed = dotenv.parse(fs.readFileSync(filePath, 'utf8'));

    if (typeof parsed.NODE_ENV === 'string' && parsed.NODE_ENV.trim() === 'production') {
      throw new Error(
        `[Supabase Safety Guard] Refusing NODE_ENV=production inside ${fileName}. ` +
          'Local development env files cannot switch the server into production mode.'
      );
    }

    const backendUrl = parsed.SUPABASE_URL?.trim();
    if (backendUrl) {
      seenBackendUrls.push({
        fileName,
        normalized: normalizeUrlForConflictCheck(backendUrl),
      });
    }

    const frontendUrl = parsed.VITE_SUPABASE_URL?.trim();
    if (frontendUrl) {
      seenFrontendUrls.push({
        fileName,
        normalized: normalizeUrlForConflictCheck(frontendUrl),
      });
    }

    for (const key of SUPABASE_ENV_KEYS) {
      const val = parsed[key]?.trim();
      if (!val) continue;
      const prev = seenValuesByKey.get(key);
      if (prev && prev.value !== val) {
        throw new Error(
          `[Supabase Safety Guard] Conflicting ${key} configuration between ${prev.fileName} and ${fileName}.`
        );
      }
      if (!prev) {
        seenValuesByKey.set(key, { fileName, value: val });
      }
    }
  }

  if (seenBackendUrls.length > 1) {
    const first = seenBackendUrls[0];
    for (const entry of seenBackendUrls.slice(1)) {
      if (entry.normalized !== first.normalized) {
        throw new Error(
          `[Supabase Safety Guard] Conflicting SUPABASE_URL across ${first.fileName} and ${entry.fileName}.`
        );
      }
    }
  }

  if (seenFrontendUrls.length > 1) {
    const first = seenFrontendUrls[0];
    for (const entry of seenFrontendUrls.slice(1)) {
      if (entry.normalized !== first.normalized) {
        throw new Error(
          `[Supabase Safety Guard] Conflicting VITE_SUPABASE_URL across ${first.fileName} and ${entry.fileName}.`
        );
      }
    }
  }

  // Also detect conflicts between shell-provided Vite/Backend URLs and dev env files.
  const shellBackend = targetEnv.SUPABASE_URL?.trim();
  const shellFrontend = targetEnv.VITE_SUPABASE_URL?.trim();
  if (shellBackend && seenBackendUrls.length > 0) {
    const shellNorm = normalizeUrlForConflictCheck(shellBackend);
    for (const entry of seenBackendUrls) {
      if (entry.normalized !== shellNorm) {
        throw new Error(
          `[Supabase Safety Guard] Conflicting SUPABASE_URL between process environment and ${entry.fileName}.`
        );
      }
    }
  }
  if (shellFrontend && seenFrontendUrls.length > 0) {
    const shellNorm = normalizeUrlForConflictCheck(shellFrontend);
    for (const entry of seenFrontendUrls) {
      if (entry.normalized !== shellNorm) {
        throw new Error(
          `[Supabase Safety Guard] Conflicting VITE_SUPABASE_URL between process environment and ${entry.fileName}.`
        );
      }
    }
  }

  return existingFiles;
}

/**
 * Loads environment variables with strict local isolation in non-production mode:
 * 1. Rejects NODE_ENV=production when running via `npm run dev` (npm_lifecycle_event === 'dev').
 * 2. Shell environment variables have highest precedence (unless conflicting with dev files).
 * 3. Aligns with Vite development files in exact precedence:
 *    `.env.development.local` > `.env.local` > `.env.development`, failing closed on conflicts
 *    or NODE_ENV=production inside any dev env file.
 * 4. `.env` is loaded only as a fallback for non-Supabase variables in non-production
 *    and is blocked from injecting Supabase credentials or flipping NODE_ENV to production.
 */
export function loadIsolatedServerEnv(
  options: LoadServerEnvOptions = {}
): { mode: 'development' | 'production' } {
  const cwd = options.cwd ?? process.cwd();
  const targetEnv = options.env ?? process.env;

  if (targetEnv.npm_lifecycle_event === 'dev' && targetEnv.NODE_ENV === 'production') {
    throw new Error(
      '[Supabase Safety Guard] Refusing NODE_ENV=production when running "npm run dev". ' +
        'Local development cannot bypass the local-only Supabase guard. Use "npm start" for production.'
    );
  }

  const envPath = path.resolve(cwd, '.env');
  const isProd = targetEnv.NODE_ENV === 'production';

  if (!isProd) {
    const devFiles = validateAndCollectDevEnvConflicts(cwd, targetEnv);
    for (const { filePath } of devFiles) {
      dotenv.config({
        path: filePath,
        processEnv: targetEnv as Record<string, string>,
        override: false,
        quiet: true,
      });
    }

    const allowedSupabaseKeys = new Set<string>();
    for (const key of SUPABASE_ENV_KEYS) {
      if (targetEnv[key] !== undefined) {
        allowedSupabaseKeys.add(key);
      }
    }
    const hadNodeEnv = targetEnv.NODE_ENV !== undefined;

    if (fs.existsSync(envPath)) {
      dotenv.config({
        path: envPath,
        processEnv: targetEnv as Record<string, string>,
        override: false,
        quiet: true,
      });
    }

    // Never inherit Supabase URLs/keys or production NODE_ENV from `.env` in dev mode.
    for (const key of SUPABASE_ENV_KEYS) {
      if (!allowedSupabaseKeys.has(key)) {
        delete targetEnv[key];
      }
    }
    if (!hadNodeEnv && targetEnv.NODE_ENV === 'production') {
      targetEnv.NODE_ENV = 'development';
    }

    return { mode: 'development' };
  }

  if (fs.existsSync(envPath)) {
    dotenv.config({
      path: envPath,
      processEnv: targetEnv as Record<string, string>,
      override: false,
      quiet: true,
    });
  }

  return { mode: 'production' };
}

export type SupabaseAdminClientFactory = (
  url: string,
  secretKey: string
) => SupabaseClient;

export interface InitializeBackendSupabaseOptions {
  env?: Record<string, string | undefined>;
  clientFactory?: SupabaseAdminClientFactory;
}

export interface InitializedBackendSupabase {
  mode: 'development' | 'production';
  supabaseUrl: string;
  supabasePublishableKey: string;
  supabaseAdmin: SupabaseClient | null;
}

/**
 * Validates backend Supabase configuration BEFORE creating any Supabase client
 * or allowing any database/network calls. Throws immediately on validation failure.
 */
export function initializeBackendSupabase(
  options: InitializeBackendSupabaseOptions = {}
): InitializedBackendSupabase {
  const env = options.env ?? process.env;
  const validation: BackendSupabaseValidationResult = validateBackendSupabaseConfig({
    nodeEnv: env.NODE_ENV,
    supabaseUrl: env.SUPABASE_URL,
    supabaseSecretKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY,
    viteSupabaseUrl: env.VITE_SUPABASE_URL,
    viteSupabaseAnonKey: env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY,
  });

  if (!validation.ok) {
    throw new Error(`[Supabase Safety Guard] ${validation.error}`);
  }

  const factory: SupabaseAdminClientFactory =
    options.clientFactory ??
    ((url, key) =>
      createClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }));

  let supabaseAdmin: SupabaseClient | null = null;
  if (validation.supabaseUrl && validation.supabaseSecretKey) {
    supabaseAdmin = factory(validation.supabaseUrl, validation.supabaseSecretKey);
  }

  return {
    mode: validation.mode,
    supabaseUrl: validation.supabaseUrl,
    supabasePublishableKey: validation.supabasePublishableKey,
    supabaseAdmin,
  };
}
