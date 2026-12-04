import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  resolveFrontendSupabaseConfig,
  validateBackendSupabaseConfig,
  validateLocalSupabaseUrl,
} from './supabaseGuard';
import {
  initializeBackendSupabase,
  loadIsolatedServerEnv,
} from './serverEnv';
import { createGuardedSupabaseClient } from '../services/supabase';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const TSX_CLI_PATH = path.resolve(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs');
const SERVER_ENTRY_PATH = path.resolve(REPO_ROOT, 'server.ts');

function buildCleanChildEnv(
  overrides: Record<string, string | undefined>
): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  const passthroughKeys = [
    'PATH',
    'Path',
    'SystemRoot',
    'ComSpec',
    'PATHEXT',
    'TEMP',
    'TMP',
    'APPDATA',
    'LOCALAPPDATA',
    'USERPROFILE',
    'HOME',
  ];
  for (const key of passthroughKeys) {
    if (process.env[key] !== undefined) {
      clean[key] = process.env[key];
    }
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

async function getUnusedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not determine port')));
        return;
      }
      const port = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function canConnectToPort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(300);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function runServerChildProcess(
  cwd: string,
  envOverrides: Record<string, string | undefined>
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI_PATH, SERVER_ENTRY_PATH], {
      cwd,
      env: buildCleanChildEnv(envOverrides),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Server child process did not exit within timeout. stdout=${stdout} stderr=${stderr}`));
    }, 10000);

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

test('validateLocalSupabaseUrl accepts only http://127.0.0.1:54321 and http://localhost:54321', () => {
  assert.deepEqual(validateLocalSupabaseUrl('http://127.0.0.1:54321'), {
    ok: true,
    origin: 'http://127.0.0.1:54321',
  });
  assert.deepEqual(validateLocalSupabaseUrl('http://localhost:54321/'), {
    ok: true,
    origin: 'http://localhost:54321',
  });

  const invalidCases = [
    '',
    undefined,
    'not-a-url',
    'https://127.0.0.1:54321',
    'http://127.0.0.1:54322',
    'http://127.0.0.1:3000',
    'http://0.0.0.0:54321',
    'http://127.0.0.1:54321/rest/v1',
    'http://127.0.0.1:54321?foo=bar',
    'http://user:pass@127.0.0.1:54321',
  ];

  for (const candidate of invalidCases) {
    const res = validateLocalSupabaseUrl(candidate);
    assert.equal(res.ok, false, `Expected rejection for: ${String(candidate)}`);
  }
});

test('validateBackendSupabaseConfig rejects hosted Supabase URLs in non-production mode', () => {
  const res = validateBackendSupabaseConfig({
    nodeEnv: 'development',
    supabaseUrl: 'https://example-project.supabase.invalid',
    viteSupabaseUrl: 'https://example-project.supabase.invalid',
    supabaseSecretKey: 'test-secret',
    supabasePublishableKey: 'test-anon',
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.match(res.error, /Refusing non-local SUPABASE_URL/);
  }
});

test('validateBackendSupabaseConfig rejects mismatched frontend and backend origins', () => {
  const res = validateBackendSupabaseConfig({
    nodeEnv: 'development',
    supabaseUrl: 'http://127.0.0.1:54321',
    viteSupabaseUrl: 'http://localhost:54321',
    supabaseSecretKey: 'test-secret',
    supabasePublishableKey: 'test-anon',
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.match(res.error, /origin mismatch/i);
  }
});

test('initializeBackendSupabase fails before creating any client or making network requests on invalid config', () => {
  let clientFactoryCalls = 0;

  assert.throws(
    () =>
      initializeBackendSupabase({
        env: {
          NODE_ENV: 'development',
          SUPABASE_URL: 'https://hosted-prod.supabase.invalid',
          VITE_SUPABASE_URL: 'https://hosted-prod.supabase.invalid',
          SUPABASE_SECRET_KEY: 'secret',
          SUPABASE_PUBLISHABLE_KEY: 'anon',
        },
        clientFactory: () => {
          clientFactoryCalls++;
          throw new Error('Should not be called');
        },
      }),
    /Supabase Safety Guard/
  );

  assert.equal(clientFactoryCalls, 0);
});

test('createGuardedSupabaseClient rejects hosted URLs and missing dev URLs without calling fetch(/api/auth/config) or createClient', async () => {
  let fetchCalls = 0;
  let clientFactoryCalls = 0;

  const missingResult = await createGuardedSupabaseClient({
    isDev: true,
    viteUrl: undefined,
    viteAnonKey: undefined,
    fetchConfig: async () => {
      fetchCalls++;
      return { supabaseUrl: 'https://hosted-prod.supabase.invalid', supabaseAnonKey: 'prod-key' };
    },
    clientFactory: () => {
      clientFactoryCalls++;
      throw new Error('Should not be called');
    },
  });

  assert.equal(missingResult.client, null);
  assert.ok(missingResult.error);
  assert.equal(fetchCalls, 0);
  assert.equal(clientFactoryCalls, 0);

  const hostedResult = await createGuardedSupabaseClient({
    isDev: true,
    viteUrl: 'https://hosted-prod.supabase.invalid',
    viteAnonKey: 'prod-anon-key',
    fetchConfig: async () => {
      fetchCalls++;
      return null;
    },
    clientFactory: () => {
      clientFactoryCalls++;
      throw new Error('Should not be called');
    },
  });

  assert.equal(hostedResult.client, null);
  assert.match(hostedResult.error || '', /Refusing non-local VITE_SUPABASE_URL/);
  assert.equal(fetchCalls, 0);
  assert.equal(clientFactoryCalls, 0);
});

test('resolveFrontendSupabaseConfig preserves /api/auth/config fallback in production mode', async () => {
  let fetchCalls = 0;
  const prodRes = await resolveFrontendSupabaseConfig({
    isDev: false,
    viteUrl: '',
    viteAnonKey: '',
    fetchConfig: async () => {
      fetchCalls++;
      return {
        supabaseUrl: 'https://hosted-prod.supabase.invalid',
        supabaseAnonKey: 'prod-anon-key',
      };
    },
  });

  assert.equal(fetchCalls, 1);
  assert.deepEqual(prodRes, {
    ok: true,
    url: 'https://hosted-prod.supabase.invalid',
    anonKey: 'prod-anon-key',
  });
});

test('loadIsolatedServerEnv rejects NODE_ENV=production when npm_lifecycle_event is "dev"', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-env-dev-bypass-'));
  try {
    assert.throws(
      () =>
        loadIsolatedServerEnv({
          cwd: tmpDir,
          env: {
            npm_lifecycle_event: 'dev',
            NODE_ENV: 'production',
          },
        }),
      /Refusing NODE_ENV=production when running "npm run dev"/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('loadIsolatedServerEnv rejects NODE_ENV=production inside .env.local', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-env-local-prod-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'NODE_ENV=production',
        'SUPABASE_URL=http://127.0.0.1:54321',
        'VITE_SUPABASE_URL=http://127.0.0.1:54321',
      ].join('\n'),
      'utf8'
    );

    assert.throws(
      () => loadIsolatedServerEnv({ cwd: tmpDir, env: {} }),
      /Refusing NODE_ENV=production inside \.env\.local/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('loadIsolatedServerEnv fails closed on conflicting Vite development env files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-env-vite-conflict-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'SUPABASE_URL=http://127.0.0.1:54321',
        'VITE_SUPABASE_URL=http://127.0.0.1:54321',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.env.development'),
      'VITE_SUPABASE_URL=http://localhost:54321\n',
      'utf8'
    );

    assert.throws(
      () => loadIsolatedServerEnv({ cwd: tmpDir, env: {} }),
      /Conflicting VITE_SUPABASE_URL configuration between \.env\.local and \.env\.development/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('loadIsolatedServerEnv aligns Vite dev precedence (.env.development.local > .env.local > .env.development > .env) and isolates .env secrets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-env-test-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      [
        'NODE_ENV=production',
        'SUPABASE_URL=https://hosted-prod.supabase.invalid',
        'SUPABASE_SECRET_KEY=prod-secret-must-not-leak',
        'SUPABASE_SERVICE_ROLE_KEY=prod-service-role-must-not-leak',
        'GEMINI_API_KEY=shared-dev-gemini-key',
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(tmpDir, '.env.development'),
      'CUSTOM_FLAG=from-env-development\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'SUPABASE_URL=http://127.0.0.1:54321',
        'VITE_SUPABASE_URL=http://127.0.0.1:54321',
        'SUPABASE_PUBLISHABLE_KEY=local-anon-key',
        'SUPABASE_SECRET_KEY=local-secret-key',
        'CUSTOM_FLAG=from-env-local',
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(tmpDir, '.env.development.local'),
      'CUSTOM_FLAG=from-env-development-local\n',
      'utf8'
    );

    const mockEnv: Record<string, string | undefined> = {};
    const { mode } = loadIsolatedServerEnv({ cwd: tmpDir, env: mockEnv });

    assert.equal(mode, 'development');
    assert.equal(mockEnv.NODE_ENV, 'development');
    assert.equal(mockEnv.SUPABASE_URL, 'http://127.0.0.1:54321');
    assert.equal(mockEnv.VITE_SUPABASE_URL, 'http://127.0.0.1:54321');
    assert.equal(mockEnv.SUPABASE_SECRET_KEY, 'local-secret-key');
    assert.equal(mockEnv.GEMINI_API_KEY, 'shared-dev-gemini-key');
    assert.equal(mockEnv.CUSTOM_FLAG, 'from-env-development-local');
    // Unset in dev env files -> must NOT inherit from .env
    assert.equal(mockEnv.SUPABASE_SERVICE_ROLE_KEY, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('initializeBackendSupabase and createGuardedSupabaseClient initialize successfully against local Supabase', async () => {
  const backend = initializeBackendSupabase({
    env: {
      NODE_ENV: 'development',
      SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_PUBLISHABLE_KEY: 'local-test-anon-key',
      SUPABASE_SECRET_KEY: 'local-test-service-role-key',
    },
  });

  assert.equal(backend.mode, 'development');
  assert.equal(backend.supabaseUrl, 'http://127.0.0.1:54321');
  assert.ok(backend.supabaseAdmin);

  let fetchCalls = 0;
  const frontend = await createGuardedSupabaseClient({
    isDev: true,
    viteUrl: 'http://127.0.0.1:54321',
    viteAnonKey: 'local-test-anon-key',
    fetchConfig: async () => {
      fetchCalls++;
      return null;
    },
  });

  assert.equal(fetchCalls, 0);
  assert.ok(frontend.client);
  assert.equal(frontend.error, undefined);
});

test('server.ts child process exits non-zero before DB calls or app.listen() when given invalid hosted/non-local Supabase URL', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-srv-hosted-'));
  let spyHits = 0;
  const spyServer = http.createServer((_req, res) => {
    spyHits++;
    res.writeHead(200);
    res.end('{}');
  });

  try {
    await new Promise<void>((resolve) => spyServer.listen(0, '127.0.0.1', resolve));
    const spyAddr = spyServer.address();
    assert.ok(spyAddr && typeof spyAddr !== 'string');
    const unusedAppPort = await getUnusedPort();

    // 1. Point at local spy server (non-54321 port) to prove zero outbound HTTP requests occur.
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        `SUPABASE_URL=http://127.0.0.1:${spyAddr.port}`,
        `VITE_SUPABASE_URL=http://127.0.0.1:${spyAddr.port}`,
        'SUPABASE_PUBLISHABLE_KEY=test-anon',
        'SUPABASE_SECRET_KEY=test-secret',
      ].join('\n'),
      'utf8'
    );

    const spyResult = await runServerChildProcess(tmpDir, {
      NODE_ENV: 'development',
      PORT: String(unusedAppPort),
    });

    assert.notEqual(spyResult.code, 0);
    assert.equal(spyHits, 0, 'Expected zero outbound network requests before guard failure');
    assert.match(spyResult.stderr, /\[Supabase Safety Guard\]/);
    assert.doesNotMatch(spyResult.stdout, /Supabase admin client initialized/);
    assert.doesNotMatch(spyResult.stdout, /listening on/i);
    assert.equal(await canConnectToPort(unusedAppPort), false);

    // 2. Point at a hosted *.supabase.invalid URL (never resolves or contacts real network).
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'SUPABASE_URL=https://invalid-hosted-test.supabase.invalid',
        'VITE_SUPABASE_URL=https://invalid-hosted-test.supabase.invalid',
        'SUPABASE_PUBLISHABLE_KEY=test-anon',
        'SUPABASE_SECRET_KEY=test-secret',
      ].join('\n'),
      'utf8'
    );

    const hostedResult = await runServerChildProcess(tmpDir, {
      NODE_ENV: 'development',
      PORT: String(unusedAppPort),
    });

    assert.notEqual(hostedResult.code, 0);
    assert.match(hostedResult.stderr, /Refusing non-local SUPABASE_URL/);
    assert.doesNotMatch(hostedResult.stdout, /Supabase admin client initialized/);
    assert.doesNotMatch(hostedResult.stdout, /listening on/i);
    assert.equal(await canConnectToPort(unusedAppPort), false);
  } finally {
    await new Promise<void>((resolve) => spyServer.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('server.ts child process rejects NODE_ENV=production during npm run dev, NODE_ENV=production inside .env.local, conflicting Vite files, and URL mismatch', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-srv-scenarios-'));
  try {
    const unusedAppPort = await getUnusedPort();

    // Scenario A: NODE_ENV=production during npm run dev (npm_lifecycle_event=dev)
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      'SUPABASE_URL=https://invalid-hosted-test.supabase.invalid\n',
      'utf8'
    );
    const devBypassResult = await runServerChildProcess(tmpDir, {
      npm_lifecycle_event: 'dev',
      NODE_ENV: 'production',
      PORT: String(unusedAppPort),
    });
    assert.notEqual(devBypassResult.code, 0);
    assert.match(devBypassResult.stderr, /Refusing NODE_ENV=production when running "npm run dev"/);
    assert.doesNotMatch(devBypassResult.stdout, /listening on/i);

    // Scenario B: NODE_ENV=production inside .env.local
    fs.rmSync(path.join(tmpDir, '.env'), { force: true });
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'NODE_ENV=production',
        'SUPABASE_URL=http://127.0.0.1:54321',
        'VITE_SUPABASE_URL=http://127.0.0.1:54321',
      ].join('\n'),
      'utf8'
    );
    const localProdResult = await runServerChildProcess(tmpDir, {
      PORT: String(unusedAppPort),
    });
    assert.notEqual(localProdResult.code, 0);
    assert.match(localProdResult.stderr, /Refusing NODE_ENV=production inside \.env\.local/);
    assert.doesNotMatch(localProdResult.stdout, /listening on/i);

    // Scenario C: Conflicting Vite env files (.env.local vs .env.development)
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'SUPABASE_URL=http://127.0.0.1:54321',
        'VITE_SUPABASE_URL=http://127.0.0.1:54321',
        'SUPABASE_PUBLISHABLE_KEY=test-anon',
        'SUPABASE_SECRET_KEY=test-secret',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.env.development'),
      'VITE_SUPABASE_URL=http://localhost:54321\n',
      'utf8'
    );
    const conflictResult = await runServerChildProcess(tmpDir, {
      PORT: String(unusedAppPort),
    });
    assert.notEqual(conflictResult.code, 0);
    assert.match(conflictResult.stderr, /Conflicting VITE_SUPABASE_URL/);
    assert.doesNotMatch(conflictResult.stdout, /listening on/i);

    // Scenario D: Frontend/backend URL mismatch
    fs.rmSync(path.join(tmpDir, '.env.development'), { force: true });
    fs.writeFileSync(
      path.join(tmpDir, '.env.local'),
      [
        'SUPABASE_URL=http://127.0.0.1:54321',
        'VITE_SUPABASE_URL=http://localhost:54321',
        'SUPABASE_PUBLISHABLE_KEY=test-anon',
        'SUPABASE_SECRET_KEY=test-secret',
      ].join('\n'),
      'utf8'
    );
    const mismatchResult = await runServerChildProcess(tmpDir, {
      PORT: String(unusedAppPort),
    });
    assert.notEqual(mismatchResult.code, 0);
    assert.match(mismatchResult.stderr, /origin mismatch/i);
    assert.doesNotMatch(mismatchResult.stdout, /listening on/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
