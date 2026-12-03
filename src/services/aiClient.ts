import {
  ExtractedTransactionDraft,
  FinancialSummary,
  Transaction,
} from '../types/finance';
import {
  buildLocalAssistantAnswer,
  buildLocalInsightsSummary,
} from '../utils/aiFallbacks';
import {
  extractDateFromText,
  formatINR,
  getTodayIso,
  parseTransactionLocally,
} from '../utils/finance';
import { getSupabaseClient } from './supabase';

export interface SmartInsightsAIResponse {
  headline: string;
  narrative: string;
  actionSteps: string[];
  source: 'gemini' | 'local';
  error?: string;
}

export interface AssistantAIResponse {
  answer: string;
  source: 'gemini' | 'local';
  error?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const supabase = await getSupabaseClient();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        headers['Authorization'] = `Bearer ${data.session.access_token}`;
      }
    }
  } catch {
    // Keep base headers for offline / local mode
  }
  return headers;
}

function resolveFriendlyError(status: number, serverError?: string): string {
  if (status === 401) {
    return 'Sign in with an approved account to access live Gemini AI. Displaying calculated summary.';
  }
  if (status === 403) {
    return 'Account access is pending administrator approval. Displaying calculated summary.';
  }
  if (status === 429) {
    return serverError || 'AI rate limit or usage quota reached. Displaying calculated summary.';
  }
  if (status === 502 || status === 503) {
    return serverError || 'Gemini service temporarily unreachable. Displaying calculated summary.';
  }
  return serverError || 'Live AI unavailable. Displaying calculated summary.';
}

export async function categorizeWithAI(
  text: string,
  referenceDate?: string
): Promise<ExtractedTransactionDraft | null> {
  const effectiveRef = referenceDate || getTodayIso();
  const localDateInfo = extractDateFromText(text, effectiveRef);
  let errorMsg: string | undefined;

  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/ai/categorize', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text,
        defaultDate: effectiveRef,
        userReferenceDate: effectiveRef,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data && typeof data.amount === 'number' && data.amount > 0) {
        let finalDate = typeof data.date === 'string' && data.date.trim() ? data.date.trim() : effectiveRef;

        // If user explicitly stated a relative/specific date, never allow AI to default back to today's date
        if (localDateInfo.hasExplicitDate) {
          if (finalDate === effectiveRef && localDateInfo.date !== effectiveRef) {
            finalDate = localDateInfo.date;
          }
        }

        return {
          type: data.type === 'income' ? 'income' : 'expense',
          amount: Math.round(data.amount),
          category: String(data.category || 'Other'),
          description: String(data.description || 'Transaction'),
          date: finalDate,
          confidence: 'high',
          source: 'gemini',
        };
      }
    } else {
      const errJson = await res.json().catch(() => ({}));
      errorMsg = resolveFriendlyError(res.status, errJson.error);
    }
  } catch {
    errorMsg = 'Network offline. Using local transaction parser.';
  }

  const localDraft = parseTransactionLocally(text, effectiveRef);
  if (localDraft) {
    return {
      ...localDraft,
      source: 'local',
      error: errorMsg,
    };
  }
  return null;
}

export async function askAssistantWithAI(
  question: string,
  summary: FinancialSummary,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  transactions: Transaction[] = []
): Promise<AssistantAIResponse> {
  let errorMsg: string | undefined;

  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        question,
        summary,
        history,
        transactions: transactions.slice(0, 25).map((t) => ({
          date: t.date,
          type: t.type,
          category: t.category,
          description: t.description,
          amount: t.amount,
        })),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data && typeof data.answer === 'string' && data.answer.trim()) {
        return { answer: data.answer.trim(), source: 'gemini' };
      }
    } else {
      const errJson = await res.json().catch(() => ({}));
      errorMsg = resolveFriendlyError(res.status, errJson.error);
    }
  } catch {
    errorMsg = 'Network offline. Showing local calculated answer.';
  }

  return {
    answer: buildLocalAssistantAnswer(question, summary),
    source: 'local',
    error: errorMsg,
  };
}

export async function generateInsightsWithAI(
  summary: FinancialSummary,
  transactions: Transaction[] = []
): Promise<SmartInsightsAIResponse> {
  let errorMsg: string | undefined;

  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/ai/insights', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        summary,
        transactions: transactions.slice(0, 25).map((t) => ({
          date: t.date,
          type: t.type,
          category: t.category,
          description: t.description,
          amount: t.amount,
        })),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data && typeof data.headline === 'string' && typeof data.narrative === 'string') {
        return {
          headline: data.headline,
          narrative: data.narrative,
          actionSteps: Array.isArray(data.actionSteps) ? data.actionSteps : [],
          source: 'gemini',
        };
      }
    } else {
      const errJson = await res.json().catch(() => ({}));
      errorMsg = resolveFriendlyError(res.status, errJson.error);
    }
  } catch {
    errorMsg = 'Network offline. Showing locally calculated insights.';
  }

  const topCat = summary.highestSpendingCategory;
  const warnings = summary.budgetUsages.filter((b) => b.level !== 'normal');
  const discretionary = summary.categoryBreakdown.find(
    (c) => c.category === 'Shopping' || c.category === 'Entertainment'
  );

  let headline = `You've saved ${formatINR(summary.totalSavings)} this month (${summary.savingsPercentage.toFixed(0)}% savings rate).`;
  if (summary.totalSavings < 0) {
    headline = `Expenses exceeded income by ${formatINR(Math.abs(summary.totalSavings))} this month.`;
  } else if (warnings.length > 0) {
    headline = `${warnings.length} budget categor${warnings.length > 1 ? 'ies are' : 'y is'} near or over limits.`;
  }

  const narrative = buildLocalInsightsSummary(summary);

  const actionSteps: string[] = [];
  if (topCat) {
    actionSteps.push(
      `Audit ${topCat.category} spending (${formatINR(topCat.amount)}) — aim to reduce discretionary charges by 10%.`
    );
  }
  if (warnings.length > 0) {
    actionSteps.push(
      `Review budget alerts in ${warnings.map((w) => w.category).join(', ')} to prevent further overspending.`
    );
  } else {
    actionSteps.push('All category budgets are healthy. Maintain current discipline through month-end.');
  }
  if (discretionary && discretionary.amount > 3000) {
    actionSteps.push(
      `Consider setting aside 20% of ${discretionary.category} spending into a dedicated recurring deposit.`
    );
  } else {
    actionSteps.push('Channel any surplus balance into your emergency fund or target savings goal.');
  }

  return {
    headline,
    narrative,
    actionSteps,
    source: 'local',
    error: errorMsg,
  };
}
