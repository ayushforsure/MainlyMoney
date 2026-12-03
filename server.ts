import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const BOLNA_API_KEY = process.env.BOLNA_API_KEY || '';
const BOLNA_AGENT_ID = process.env.BOLNA_AGENT_ID || '';
const ALLOW_GUEST_AI = process.env.ALLOW_GUEST_AI === 'true';

// -----------------------------------------------------------------------------
// Supabase Service-Role Admin Client (Strictly Backend)
// -----------------------------------------------------------------------------
let supabaseAdmin: SupabaseClient | null = null;
if (SUPABASE_URL && SUPABASE_SECRET_KEY) {
  try {
    supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    console.log('[Auth] Supabase admin client initialized.');
  } catch (err) {
    console.warn('[Auth] Failed to initialize Supabase admin client:', err);
  }
} else {
  console.warn('[Auth] Supabase credentials missing. Cloud authentication disabled.');
}

// -----------------------------------------------------------------------------
// Gemini AI Client
// -----------------------------------------------------------------------------
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'mainlymoney-production',
      },
    },
  });
}

// -----------------------------------------------------------------------------
// System Controls & Kill Switches
// -----------------------------------------------------------------------------
interface SystemControls {
  gemini_kill_switch: boolean;
  bolna_kill_switch: boolean;
  global_ai_kill_switch: boolean;
  daily_user_gemini_limit: number;
  monthly_user_gemini_limit: number;
  daily_global_spend_cap_usd: number;
  monthly_global_spend_cap_usd: number;
  daily_user_voice_minutes: number;
}

let activeSettings: SystemControls = {
  gemini_kill_switch: false,
  bolna_kill_switch: false,
  global_ai_kill_switch: false,
  daily_user_gemini_limit: 10,
  monthly_user_gemini_limit: 150,
  daily_global_spend_cap_usd: 0.50,
  monthly_global_spend_cap_usd: 10.00,
  daily_user_voice_minutes: 5,
};

async function loadSystemSettingsFromDb() {
  if (!supabaseAdmin) return;
  try {
    const { data, error } = await supabaseAdmin.from('system_settings').select('key, value');
    if (!error && data) {
      for (const row of data) {
        if (row.key in activeSettings) {
          ((activeSettings as unknown) as Record<string, unknown>)[row.key] = row.value;
        }
      }
      console.log('[Settings] Loaded system controls from database.');
    }
  } catch {
    // Keep in-memory defaults if table is not yet created
  }
}

// -----------------------------------------------------------------------------
// In-Memory Rate Limiting & Concurrency Locks
// -----------------------------------------------------------------------------
const inFlightUsers = new Set<string>();
const userRecentRequests = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const windowMs = 60 * 1000; // 1 minute sliding window
  const maxPerMinute = 5; // Updated limit: max 5 requests per minute

  const timestamps = (userRecentRequests.get(userId) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxPerMinute) {
    const oldest = timestamps[0];
    const retryAfter = Math.ceil((oldest + windowMs - now) / 1000);
    return { allowed: false, retryAfter: Math.max(1, retryAfter) };
  }

  timestamps.push(now);
  userRecentRequests.set(userId, timestamps);
  return { allowed: true, retryAfter: 0 };
}

// In-memory usage fallback in case table query fails
interface InMemoryAiUsage {
  userId: string;
  tokens: number;
  costUsd: number;
  timestamp: number;
  success: boolean;
}
const localAiUsageLogs: InMemoryAiUsage[] = [];

async function logAiUsage(params: {
  userId: string | null;
  endpoint: string;
  model: string;
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  costUsd: number;
  success: boolean;
  errorMessage?: string;
}) {
  localAiUsageLogs.push({
    userId: params.userId || 'guest',
    tokens: params.totalTokens,
    costUsd: params.costUsd,
    timestamp: Date.now(),
    success: params.success,
  });

  if (!supabaseAdmin || !params.userId) return;

  try {
    await supabaseAdmin.from('ai_usage_logs').insert({
      user_id: params.userId,
      endpoint: params.endpoint,
      model: params.model,
      prompt_tokens: params.promptTokens,
      candidates_tokens: params.candidatesTokens,
      total_tokens: params.totalTokens,
      estimated_cost_usd: params.costUsd,
      success: params.success,
      error_message: params.errorMessage || null,
    });
  } catch (err) {
    console.warn('[UsageLog] Failed to persist AI usage to Supabase:', err);
  }
}

async function checkBudgetAndQuota(userId: string): Promise<{ allowed: boolean; reason?: string }> {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  // 1. Calculate local/global figures (only count successful calls towards quotas and spend)
  let dailyUserCalls = 0;
  let monthlyUserCalls = 0;
  let dailyGlobalSpend = 0;
  let monthlyGlobalSpend = 0;

  for (const log of localAiUsageLogs) {
    if (!log.success) continue;

    if (log.timestamp >= startOfDay) {
      dailyGlobalSpend += log.costUsd;
      if (log.userId === userId) dailyUserCalls++;
    }
    if (log.timestamp >= startOfMonth) {
      monthlyGlobalSpend += log.costUsd;
      if (log.userId === userId) monthlyUserCalls++;
    }
  }

  // 2. Query Supabase for persisted counts if available (only counting successful requests)
  if (supabaseAdmin && userId !== 'guest') {
    try {
      const todayIso = new Date(startOfDay).toISOString();
      const monthIso = new Date(startOfMonth).toISOString();

      const { count: dbDailyCount } = await supabaseAdmin
        .from('ai_usage_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('success', true)
        .gte('created_at', todayIso);

      if (typeof dbDailyCount === 'number') {
        dailyUserCalls = Math.max(dailyUserCalls, dbDailyCount);
      }

      const { count: dbMonthlyCount } = await supabaseAdmin
        .from('ai_usage_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('success', true)
        .gte('created_at', monthIso);

      if (typeof dbMonthlyCount === 'number') {
        monthlyUserCalls = Math.max(monthlyUserCalls, dbMonthlyCount);
      }
    } catch {
      // Fallback to in-memory counters
    }
  }

  if (dailyGlobalSpend >= activeSettings.daily_global_spend_cap_usd) {
    return {
      allowed: false,
      reason: `Daily system AI spend cap reached ($${activeSettings.daily_global_spend_cap_usd.toFixed(2)}). Live AI will resume tomorrow.`,
    };
  }

  if (monthlyGlobalSpend >= activeSettings.monthly_global_spend_cap_usd) {
    return {
      allowed: false,
      reason: `Monthly system AI budget limit reached ($${activeSettings.monthly_global_spend_cap_usd.toFixed(2)}).`,
    };
  }

  if (dailyUserCalls >= activeSettings.daily_user_gemini_limit) {
    return {
      allowed: false,
      reason: `You have reached your daily AI query limit (${activeSettings.daily_user_gemini_limit} queries/day). Reset at midnight.`,
    };
  }

  if (monthlyUserCalls >= activeSettings.monthly_user_gemini_limit) {
    return {
      allowed: false,
      reason: `You have reached your monthly AI query limit (${activeSettings.monthly_user_gemini_limit} queries/month).`,
    };
  }

  return { allowed: true };
}

// -----------------------------------------------------------------------------
// Authentication & Approval Middlewares
// -----------------------------------------------------------------------------
interface AuthenticatedProfile {
  id: string;
  email: string;
  fullName: string;
  role: 'user' | 'admin';
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  createdAt: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
}

interface AuthenticatedRequest extends Request {
  user?: User;
  profile?: AuthenticatedProfile;
}

async function authenticateToken(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    if (ALLOW_GUEST_AI) {
      req.user = undefined;
      req.profile = undefined;
      return next();
    }
    return res.status(401).json({
      error: 'Authentication required. Sign in with an approved account to access live AI.',
      requiresAuth: true,
    });
  }

  const token = authHeader.split(' ')[1];
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Supabase authentication service unavailable on server.' });
  }

  try {
    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !user) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }

    // Fetch user profile from public.profiles
    const { data: profileRow } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    let profile: AuthenticatedProfile | null = null;
    if (profileRow) {
      profile = {
        id: profileRow.id,
        email: profileRow.email,
        fullName: profileRow.full_name,
        role: profileRow.role,
        status: profileRow.status,
        createdAt: profileRow.created_at,
        approvedAt: profileRow.approved_at,
        approvedBy: profileRow.approved_by,
      };

      // Auto-bootstrap configured ADMIN_EMAIL if matching
      if (
        ADMIN_EMAIL &&
        user.email &&
        user.email.toLowerCase() === ADMIN_EMAIL &&
        (profile.role !== 'admin' || profile.status !== 'approved')
      ) {
        await supabaseAdmin
          .from('profiles')
          .update({
            role: 'admin',
            status: 'approved',
            approved_at: new Date().toISOString(),
          })
          .eq('id', user.id);

        profile.role = 'admin';
        profile.status = 'approved';
        console.log(`[Admin] Elevated configured admin user: ${user.email}`);
      }
    }

    req.user = user;
    req.profile = profile || undefined;
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Auth verification failed';
    return res.status(401).json({ error: message });
  }
}

function requireApprovedUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  void authenticateToken(req, res, () => {
    if (!req.user && ALLOW_GUEST_AI) {
      return next();
    }

    const profile = req.profile;
    if (!profile) {
      return res.status(403).json({
        error: 'User profile not found. Complete your registration.',
      });
    }

    if (profile.status !== 'approved') {
      return res.status(403).json({
        error: `Account status is ${profile.status}. Access is restricted pending administrator approval.`,
        status: profile.status,
      });
    }

    next();
  });
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  void authenticateToken(req, res, () => {
    const profile = req.profile;
    if (!profile || profile.role !== 'admin' || profile.status !== 'approved') {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    next();
  });
}

// -----------------------------------------------------------------------------
// Server Initialization
// -----------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Load database settings on startup
  await loadSystemSettingsFromDb();

  // 1. Health & Config Endpoints
  app.get('/api/health', (_req, res) => {
    const hasGemini = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    const hasSupabase = Boolean(supabaseAdmin);
    res.json({
      ok: true,
      aiConfigured: hasGemini,
      supabaseConfigured: hasSupabase,
      model: MODEL_NAME,
      allowGuestAi: ALLOW_GUEST_AI,
    });
  });

  app.get('/api/auth/config', (_req, res) => {
    res.json({
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: SUPABASE_PUBLISHABLE_KEY,
    });
  });

  app.get('/api/auth/profile', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
    if (!req.profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.json({ profile: req.profile });
  });

  app.post('/api/auth/bootstrap-admin', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user || !supabaseAdmin) {
      res.status(400).json({ error: 'Authentication required' });
      return;
    }

    const email = user.email?.toLowerCase() || '';
    if (!ADMIN_EMAIL || email !== ADMIN_EMAIL) {
      res.status(403).json({ error: 'Current user email does not match configured ADMIN_EMAIL.' });
      return;
    }

    try {
      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update({
          role: 'admin',
          status: 'approved',
          approved_at: new Date().toISOString(),
        })
        .eq('id', user.id)
        .select()
        .single();

      if (error) throw error;
      res.json({ ok: true, profile: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to bootstrap admin.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Administrator Endpoints (Protected by requireAdmin)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/users', requireAdmin, async (_req, res) => {
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable' });
      return;
    }

    try {
      const { data: profiles, error } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      // Fetch transaction & usage counts per user
      const usersWithStats = await Promise.all(
        (profiles || []).map(async (p) => {
          const { count: txCount } = await supabaseAdmin!
            .from('transactions')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', p.id);

          const { count: aiCount } = await supabaseAdmin!
            .from('ai_usage_logs')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', p.id);

          return {
            id: p.id,
            email: p.email,
            fullName: p.full_name,
            role: p.role,
            status: p.status,
            createdAt: p.created_at,
            approvedAt: p.approved_at,
            transactionCount: txCount || 0,
            aiRequestCount: aiCount || 0,
          };
        })
      );

      res.json({ users: usersWithStats });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch users' });
    }
  });

  app.post('/api/admin/users/:id/status', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const targetUserId = req.params.id;
    const { status, role } = req.body || {};

    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable' });
      return;
    }

    const validStatuses = ['pending', 'approved', 'rejected', 'suspended'];
    if (status && !validStatuses.includes(status)) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }

    try {
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (status) {
        updates.status = status;
        if (status === 'approved') {
          updates.approved_at = new Date().toISOString();
          updates.approved_by = req.user?.id || null;
        }
      }
      if (role && (role === 'user' || role === 'admin')) {
        updates.role = role;
      }

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update(updates)
        .eq('id', targetUserId)
        .select()
        .single();

      if (error) throw error;
      res.json({ ok: true, user: data });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update user' });
    }
  });

  app.get('/api/admin/metrics', requireAdmin, async (_req, res) => {
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable' });
      return;
    }

    try {
      const { data: profiles } = await supabaseAdmin.from('profiles').select('status, role');
      const totalUsers = profiles?.length || 0;
      const pendingUsers = profiles?.filter((p) => p.status === 'pending').length || 0;
      const approvedUsers = profiles?.filter((p) => p.status === 'approved').length || 0;
      const suspendedUsers = profiles?.filter((p) => p.status === 'suspended').length || 0;

      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

      const { data: monthLogs } = await supabaseAdmin
        .from('ai_usage_logs')
        .select('prompt_tokens, candidates_tokens, total_tokens, estimated_cost_usd, created_at, success')
        .gte('created_at', startOfMonth);

      let totalMonthlyTokens = 0;
      let totalMonthlyCostUsd = 0;
      let todayCalls = 0;
      let todayCostUsd = 0;

      for (const log of monthLogs || []) {
        if (!log.success) continue;
        totalMonthlyTokens += log.total_tokens || 0;
        totalMonthlyCostUsd += Number(log.estimated_cost_usd || 0);
        if (log.created_at >= startOfDay) {
          todayCalls++;
          todayCostUsd += Number(log.estimated_cost_usd || 0);
        }
      }

      // Voice sessions metrics
      const { data: voiceSessions } = await supabaseAdmin
        .from('voice_sessions')
        .select('duration_seconds, estimated_cost_usd, created_at')
        .gte('created_at', startOfMonth);

      const totalVoiceSessions = voiceSessions?.length || 0;
      const totalVoiceMinutes = Math.round(
        (voiceSessions || []).reduce((acc, s) => acc + (s.duration_seconds || 0), 0) / 60
      );

      res.json({
        users: {
          total: totalUsers,
          pending: pendingUsers,
          approved: approvedUsers,
          suspended: suspendedUsers,
        },
        gemini: {
          todayCalls,
          monthCalls: monthLogs?.length || 0,
          totalMonthlyTokens,
          todayCostUsd: Number(todayCostUsd.toFixed(4)),
          monthCostUsd: Number(totalMonthlyCostUsd.toFixed(4)),
          dailyBudgetCapUsd: activeSettings.daily_global_spend_cap_usd,
          monthlyBudgetCapUsd: activeSettings.monthly_global_spend_cap_usd,
        },
        voice: {
          totalSessions: totalVoiceSessions,
          totalMinutes: totalVoiceMinutes,
          dailyLimitMinutes: activeSettings.daily_user_voice_minutes,
        },
        settings: activeSettings,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch metrics' });
    }
  });

  app.get('/api/admin/settings', requireAdmin, (_req, res) => {
    res.json({ settings: activeSettings });
  });

  app.post('/api/admin/settings', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const newSettings = req.body?.settings;
    if (!newSettings || typeof newSettings !== 'object') {
      res.status(400).json({ error: 'Settings object is required' });
      return;
    }

    activeSettings = {
      ...activeSettings,
      ...newSettings,
    };

    if (supabaseAdmin) {
      try {
        const rows = Object.entries(activeSettings).map(([key, value]) => ({
          key,
          value,
          updated_at: new Date().toISOString(),
          updated_by: req.user?.id || null,
        }));
        await supabaseAdmin.from('system_settings').upsert(rows, { onConflict: 'key' });
      } catch (err) {
        console.warn('[Settings] Failed to persist settings to Supabase:', err);
      }
    }

    res.json({ ok: true, settings: activeSettings });
  });

  // ---------------------------------------------------------------------------
  // Helper: Gemini AI Wrapper with Concurrency, Rate Limiting & Spend Safeguards
  // ---------------------------------------------------------------------------
  async function executeGuardedGeminiCall<T>(
    req: AuthenticatedRequest,
    res: Response,
    endpointName: string,
    operation: (ai: GoogleGenAI) => Promise<{
      result: T;
      promptTokens?: number;
      candidatesTokens?: number;
      totalTokens?: number;
    }>
  ) {
    // 1. Global & Specific Kill Switches
    if (activeSettings.global_ai_kill_switch) {
      res.status(503).json({
        error: 'AI assistant is temporarily disabled by system administrator.',
        disabled: true,
      });
      return;
    }
    if (activeSettings.gemini_kill_switch) {
      res.status(503).json({
        error: 'Gemini AI features are currently paused by administrator.',
        disabled: true,
      });
      return;
    }

    const userId = req.user?.id || 'guest';

    // 2. Concurrency Lock: 1 simultaneous request per user
    if (inFlightUsers.has(userId)) {
      res.status(429).json({
        error: 'Another AI request is already in progress for your account. Please wait.',
      });
      return;
    }

    // 3. Sliding Window Rate Limiting (max 2/min)
    const rateCheck = checkRateLimit(userId);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Rate limit reached. Please wait ${rateCheck.retryAfter}s before sending another request.`,
        retryAfter: rateCheck.retryAfter,
      });
      return;
    }

    // 4. Daily & Monthly Quota & Spend Cap Checks
    const quotaCheck = await checkBudgetAndQuota(userId);
    if (!quotaCheck.allowed) {
      res.status(429).json({
        error: quotaCheck.reason || 'AI usage limit reached.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    inFlightUsers.add(userId);

    try {
      const opResult = await operation(ai);

      const promptTokens = opResult.promptTokens || 0;
      const candidatesTokens = opResult.candidatesTokens || 0;
      const totalTokens = opResult.totalTokens || promptTokens + candidatesTokens;

      // Flash token pricing (~$0.075 per 1M input, ~$0.30 per 1M output)
      const costUsd =
        (promptTokens * 0.000000075) + (candidatesTokens * 0.00000030);

      void logAiUsage({
        userId: req.user?.id || null,
        endpoint: endpointName,
        model: MODEL_NAME,
        promptTokens,
        candidatesTokens,
        totalTokens,
        costUsd,
        success: true,
      });

      res.json(opResult.result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI operation failed';

      void logAiUsage({
        userId: req.user?.id || null,
        endpoint: endpointName,
        model: MODEL_NAME,
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        success: false,
        errorMessage: message,
      });

      res.status(502).json({ error: message });
    } finally {
      inFlightUsers.delete(userId);
    }
  }

  // ---------------------------------------------------------------------------
  // AI Endpoints
  // ---------------------------------------------------------------------------
  // 1. Smart Expense / Income Extraction
  app.post('/api/ai/categorize', requireApprovedUser, async (req: AuthenticatedRequest, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const userReferenceDate =
      typeof req.body?.userReferenceDate === 'string' && req.body.userReferenceDate.trim()
        ? req.body.userReferenceDate.trim()
        : typeof req.body?.defaultDate === 'string' && req.body.defaultDate.trim()
        ? req.body.defaultDate.trim()
        : new Date().toISOString().slice(0, 10);

    if (!text) {
      res.status(400).json({ error: 'Input text is required.' });
      return;
    }

    await executeGuardedGeminiCall(req, res, '/api/ai/categorize', async (ai) => {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Extract a structured personal finance transaction from this user input: "${text}".
The user's current local calendar reference date (today) is: ${userReferenceDate}.`,
        config: {
          systemInstruction:
            'You are a strict financial transaction parser for an Indian personal budgeting app (default currency INR ₹). ' +
            'Classify expenses into exactly one of: Food & Dining, Shopping, Transportation, Education, Entertainment, Healthcare, Housing, Bills & Utilities, Travel, Other. ' +
            'Classify income into exactly one of: Salary, Freelance, Allowance, Dividend & Interest, Other. ' +
            'CRITICAL DATE PARSING RULES:\n' +
            '1. You MUST compute and resolve relative and explicit dates using the user\'s local calendar reference date.\n' +
            '2. "today" -> the reference date.\n' +
            '3. "yesterday" -> exactly 1 day before the reference date.\n' +
            '4. "day before yesterday" or "2 days ago" -> exactly 2 days before the reference date.\n' +
            '5. "tomorrow" -> exactly 1 day after the reference date.\n' +
            '6. "N days ago" -> exactly N days before the reference date.\n' +
            '7. "last <weekday>" (e.g. "last Friday", "last Monday") -> the date of the most recent past occurrence of that weekday.\n' +
            '8. "last week" -> exactly 7 days before the reference date.\n' +
            '9. Specific dates (e.g. "15 November 2026", "15 Nov", "15/11/2026") -> formatted as YYYY-MM-DD.\n' +
            '10. If NO date is specified anywhere in the input, default to the reference date.\n' +
            '11. NEVER replace an explicitly mentioned or relative date with today\'s date.\n' +
            'Keep description short, natural, and clean (omit amount and date words, e.g. "Dinner with friends"). Use YYYY-MM-DD for date.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              type: { type: Type.STRING, description: 'Either "expense" or "income"' },
              amount: { type: Type.NUMBER, description: 'Positive numeric amount in INR' },
              category: { type: Type.STRING, description: 'Matching category from the allowed list' },
              description: { type: Type.STRING, description: 'Short clean title of the transaction without date or amount words' },
              date: { type: Type.STRING, description: 'Resolved date in YYYY-MM-DD format' },
            },
            required: ['type', 'amount', 'category', 'description', 'date'],
          },
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw);
      const usage = response.usageMetadata;

      return {
        result: {
          ...parsed,
          source: 'gemini',
          confidence: 'high',
        },
        promptTokens: usage?.promptTokenCount,
        candidatesTokens: usage?.candidatesTokenCount,
        totalTokens: usage?.totalTokenCount,
      };
    });
  });

  // 2. MainlyMoney AI Conversational Assistant
  app.post('/api/ai/chat', requireApprovedUser, async (req: AuthenticatedRequest, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const summary = req.body?.summary;
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
    const rawTransactions = Array.isArray(req.body?.transactions) ? req.body.transactions : [];

    // Limit transaction context to latest 25 relevant items with privacy-safe attributes
    const transactions = rawTransactions.slice(0, 25).map((t: Record<string, unknown>) => ({
      date: String(t.date || ''),
      type: String(t.type || 'expense'),
      category: String(t.category || 'Other'),
      description: String(t.description || ''),
      amount: Number(t.amount || 0),
    }));

    if (!question || !summary) {
      res.status(400).json({ error: 'Question and financial summary are required.' });
      return;
    }

    await executeGuardedGeminiCall(req, res, '/api/ai/chat', async (ai) => {
      const historyText = history
        .map((m: { role: string; content: string }) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        .join('\n');

      const prompt = `Calculated User Financial Summary (authoritative computation in INR ₹):
${JSON.stringify(summary, null, 2)}

Recent Itemized Transactions for ${summary.month || 'Selected Month'} (latest up to 25 items):
${transactions.length > 0 ? JSON.stringify(transactions, null, 2) : '(none logged for this month yet)'}

Recent conversation:
${historyText || '(none)'}

User question: "${question}"`;

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You are MainlyMoney AI, a helpful personal budgeting and financial education assistant for Indian users (currency ₹). ' +
            'CRITICAL ACCURACY & GROUNDING RULES:\n' +
            '1. Answer the user\'s specific question directly, conversationally, and contextually. Do NOT simply repeat the general summary numbers unless specifically asked for an overview.\n' +
            '2. You have access to both the Calculated User Financial Summary AND the Recent Itemized Transactions. When the user asks about specific purchases, dates, categories, or recent spending, cite the relevant individual transactions accurately.\n' +
            '3. NEVER invent transactions, balances, numbers, dates, or accounts that are not present in the provided data.\n' +
            '4. Never provide regulated investment advice, recommend specific stocks or funds, or guarantee financial returns.\n' +
            '5. Keep responses concise, practical, encouraging, and formatted in clean plain paragraphs or short bullets (under 150 words).',
        },
      });

      const usage = response.usageMetadata;
      return {
        result: {
          answer: (response.text ?? '').trim(),
          source: 'gemini',
        },
        promptTokens: usage?.promptTokenCount,
        candidatesTokens: usage?.candidatesTokenCount,
        totalTokens: usage?.totalTokenCount,
      };
    });
  });

  // 3. Smart Spending Insights Explanation
  app.post('/api/ai/insights', requireApprovedUser, async (req: AuthenticatedRequest, res: Response) => {
    const summary = req.body?.summary;
    const rawTransactions = Array.isArray(req.body?.transactions) ? req.body.transactions : [];

    const transactions = rawTransactions.slice(0, 25).map((t: Record<string, unknown>) => ({
      date: String(t.date || ''),
      type: String(t.type || 'expense'),
      category: String(t.category || 'Other'),
      description: String(t.description || ''),
      amount: Number(t.amount || 0),
    }));

    if (!summary) {
      res.status(400).json({ error: 'Financial summary is required.' });
      return;
    }

    await executeGuardedGeminiCall(req, res, '/api/ai/insights', async (ai) => {
      const prompt = `Analyze this pre-calculated monthly financial summary (in INR ₹) and itemized transaction patterns to generate personalized budgeting insights:\n` +
        `Summary:\n${JSON.stringify(summary, null, 2)}\n\n` +
        `Recent Transactions (${summary.month}):\n${transactions.length > 0 ? JSON.stringify(transactions, null, 2) : '(none logged)'}`;

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You are MainlyMoney Smart Insights. Use ONLY the provided calculated figures and itemized transactions. Never invent transactions or numbers. Never give regulated investment advice. ' +
            'Return JSON with "headline" (1 concise sentence highlighting the primary financial takeaway or concern), "narrative" (2-3 sentences interpreting top category, month-over-month change, daily average, and budget status), and "actionSteps" (array of 3 specific, practical budgeting actions in ₹ referencing actual spending patterns).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              narrative: { type: Type.STRING },
              actionSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['headline', 'narrative', 'actionSteps'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const usage = response.usageMetadata;

      return {
        result: { ...parsed, source: 'gemini' },
        promptTokens: usage?.promptTokenCount,
        candidatesTokens: usage?.candidatesTokenCount,
        totalTokens: usage?.totalTokenCount,
      };
    });
  });

  // ---------------------------------------------------------------------------
  // Bolna.ai Voice Agent Session (Web Call SDK Architecture)
  // ---------------------------------------------------------------------------
  app.post('/api/voice/session', requireApprovedUser, async (req: AuthenticatedRequest, res: Response) => {
    if (activeSettings.global_ai_kill_switch) {
      res.status(503).json({ error: 'AI voice features are currently disabled by administrator.' });
      return;
    }
    if (activeSettings.bolna_kill_switch) {
      res.status(503).json({ error: 'Bolna voice agent is temporarily paused by administrator.' });
      return;
    }

    const userId = req.user?.id || 'guest';

    // Verify daily voice minutes
    if (supabaseAdmin && userId !== 'guest') {
      try {
        const todayIso = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
        const { data: todaySessions } = await supabaseAdmin
          .from('voice_sessions')
          .select('duration_seconds')
          .eq('user_id', userId)
          .gte('created_at', todayIso);

        const totalSecondsToday = (todaySessions || []).reduce((acc, s) => acc + (s.duration_seconds || 0), 0);
        const maxSeconds = activeSettings.daily_user_voice_minutes * 60;

        if (totalSecondsToday >= maxSeconds) {
          res.status(429).json({
            error: `You have reached your daily voice limit (${activeSettings.daily_user_voice_minutes} minutes/day).`,
          });
          return;
        }
      } catch {
        // Continue if logging table check fails
      }
    }

    // Check if Bolna credentials are configured
    if (!BOLNA_API_KEY || !BOLNA_AGENT_ID || BOLNA_API_KEY === 'MY_BOLNA_API_KEY') {
      res.status(503).json({
        ok: false,
        configured: false,
        message: 'Bolna Voice Agent credentials not yet configured. Browser Web Speech is active.',
      });
      return;
    }

    try {
      // In production with Bolna Web Call SDK, backend generates an authenticated call session
      const sessionResponse = await fetch('https://api.bolna.dev/agent/call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${BOLNA_API_KEY}`,
        },
        body: JSON.stringify({
          agent_id: BOLNA_AGENT_ID,
          recipient_data: {
            user_id: userId,
            user_name: req.profile?.fullName || 'MainlyMoney User',
          },
        }),
      });

      if (!sessionResponse.ok) {
        const errText = await sessionResponse.text();
        res.status(502).json({ error: `Bolna session creation failed: ${errText}` });
        return;
      }

      const sessionData = await sessionResponse.json();

      // Log voice session
      if (supabaseAdmin && userId !== 'guest') {
        await supabaseAdmin.from('voice_sessions').insert({
          user_id: userId,
          bolna_call_id: sessionData.call_id || sessionData.id || null,
          status: 'initiated',
        });
      }

      res.json({
        ok: true,
        configured: true,
        session: sessionData,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create voice session' });
    }
  });

  // ---------------------------------------------------------------------------
  // Static Assets / Vite Middleware
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MainlyMoney server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
