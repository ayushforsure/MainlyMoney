import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  Info,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  FinancialHealthScore,
  FinancialSummary,
  ImportedAIRecommendation,
  SavingsGoal,
  Transaction,
} from '../types/finance';
import {
  calculateFinancialHealthScore,
  formatINR,
  formatMonthLabel,
  generateAIStudioSummaryPayload,
  generateAIStudioSummaryText,
  getTodayIso,
} from '../utils/finance';
import {
  generateInsightsWithAI,
  SmartInsightsAIResponse,
} from '../services/aiClient';
import {
  loadImportedRecommendations,
  saveImportedRecommendations,
} from '../services/storage';

interface SmartInsightsViewProps {
  summary: FinancialSummary;
  goals?: SavingsGoal[];
  transactions?: Transaction[];
}

export function SmartInsightsView({ summary, goals = [], transactions = [] }: SmartInsightsViewProps) {
  const [aiInsights, setAiInsights] = useState<SmartInsightsAIResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importHeadline, setImportHeadline] = useState('');
  const [importNarrative, setImportNarrative] = useState('');
  const [importActions, setImportActions] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const [importedRecs, setImportedRecs] = useState<ImportedAIRecommendation[]>(
    () => loadImportedRecommendations()
  );

  const monthLabel = formatMonthLabel(summary.month);

  const healthScore = useMemo(
    () => calculateFinancialHealthScore(summary, goals),
    [summary, goals]
  );

  const currentMonthImport = useMemo(
    () => importedRecs.find((r) => r.month === summary.month),
    [importedRecs, summary.month]
  );

  const fetchInsights = async () => {
    setLoading(true);
    const result = await generateInsightsWithAI(summary, transactions);
    setAiInsights(result);
    setLoading(false);
  };

  useEffect(() => {
    void fetchInsights();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.month, summary.totalExpenses, summary.monthlyIncome, summary.totalBudgetAllocated, transactions.length]);

  const budgetWarnings = summary.budgetUsages.filter((b) => b.level !== 'normal');
  const topDiscretionary = summary.categoryBreakdown.find(
    (c) => !['Housing', 'Bills & Utilities', 'Healthcare'].includes(c.category)
  );
  const potentialMonthlySave = topDiscretionary ? Math.round(topDiscretionary.amount * 0.15) : 0;

  // Google AI Studio Workflow Actions
  const handleCopySummaryAndPrompt = async () => {
    const text = generateAIStudioSummaryText(summary, healthScore);
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleDownloadJSON = () => {
    const data = generateAIStudioSummaryPayload(summary, healthScore);
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MainlyMoney_Summary_${summary.month}_${getTodayIso()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTXT = () => {
    const text = generateAIStudioSummaryText(summary, healthScore);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MainlyMoney_Summary_${summary.month}_${getTodayIso()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveImportedRec = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importHeadline.trim() || !importNarrative.trim()) {
      setImportError('Please enter a headline and narrative summary.');
      return;
    }

    const steps = importActions
      .split('\n')
      .map((s) => s.trim().replace(/^[-*•\d.]+\s*/, ''))
      .filter(Boolean);

    const newRec: ImportedAIRecommendation = {
      id: `rec-${Date.now()}`,
      month: summary.month,
      source: 'google_ai_studio_import',
      headline: importHeadline.trim(),
      narrative: importNarrative.trim(),
      actionSteps: steps.length > 0 ? steps : ['Follow the recommended strategy.'],
      importedAt: getTodayIso(),
    };

    const nextList = [newRec, ...importedRecs.filter((r) => r.month !== summary.month)];
    setImportedRecs(nextList);
    saveImportedRecommendations(nextList);
    setShowImportModal(false);
    setImportHeadline('');
    setImportNarrative('');
    setImportActions('');
    setImportError(null);
  };

  return (
    <div className="space-y-6">
      {/* Educational Financial Health Score Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="font-display font-bold text-lg text-slate-900">
                Educational Financial Health Score
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 max-w-xl">
              An educational multi-factor indicator evaluating your savings habit, budget adherence, discretionary control, and safety cushion.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="font-mono text-3xl font-extrabold text-slate-900 tracking-tight">
                {healthScore.overallScore}
                <span className="text-base text-slate-400 font-normal">/100</span>
              </div>
              <span
                className={`inline-block px-2.5 py-0.5 mt-1 text-xs font-semibold rounded-full ${
                  healthScore.grade === 'Excellent'
                    ? 'bg-emerald-100 text-emerald-800'
                    : healthScore.grade === 'Good'
                    ? 'bg-teal-100 text-teal-800'
                    : healthScore.grade === 'Fair'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {healthScore.grade}
              </span>
            </div>
          </div>
        </div>

        {/* 5 Component Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 pt-5">
          {healthScore.components.map((c) => (
            <div
              key={c.id}
              className="bg-slate-50 border border-slate-200/80 rounded-lg p-3.5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-slate-800">{c.name}</span>
                  <span className="font-mono text-xs font-bold text-slate-900">
                    {c.score}/{c.maxScore}
                  </span>
                </div>
                <div className="w-full bg-slate-200 h-1.5 rounded-full mt-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      c.score >= 16
                        ? 'bg-emerald-600'
                        : c.score >= 12
                        ? 'bg-teal-600'
                        : c.score >= 8
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                    }`}
                    style={{ width: `${(c.score / c.maxScore) * 100}%` }}
                  />
                </div>
                <p className="mt-2 text-[11px] text-slate-600 leading-snug">
                  {c.explanation}
                </p>
              </div>
              <p className="mt-2.5 pt-2 border-t border-slate-200/60 text-[10px] text-slate-500 leading-tight">
                <strong>Tip:</strong> {c.suggestion}
              </p>
            </div>
          ))}
        </div>

        {/* Mandatory Educational Disclaimer */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-start gap-2 text-[11px] text-slate-500">
          <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <p>{healthScore.disclaimer}</p>
        </div>
      </section>

      {/* Google AI Studio Workflow Hub */}
      <section className="bg-slate-900 text-white rounded-xl p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
              <Sparkles className="w-4 h-4" />
              <span>Google AI Studio & Gemini Workflow Hub</span>
            </div>
            <h3 className="font-display font-semibold text-base text-white">
              Verified Financial Summary Export & Prompt Engineering
            </h3>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Export your pre-computed {monthLabel} numbers as structured JSON or plain text. Copy a pre-grounded prompt to run directly in Google AI Studio, and import external recommendations back into MainlyMoney.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopySummaryAndPrompt}
              className="px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg inline-flex items-center gap-1.5 transition-colors shadow-2xs"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied Prompt & Summary!' : 'Copy Summary & Prompt'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJSON}
              className="px-2.5 py-2 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg inline-flex items-center gap-1 transition-colors"
              title="Download structured JSON"
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTXT}
              className="px-2.5 py-2 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg inline-flex items-center gap-1 transition-colors"
              title="Download plain text summary"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>TXT</span>
            </button>

            <a
              href="https://aistudio.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Google AI Studio</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="px-3 py-2 text-xs font-semibold bg-white text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Import AI Recommendation</span>
            </button>
          </div>
        </div>

        {/* Imported Recommendation Display (if present for this month) */}
        {currentMonthImport && (
          <div className="mt-4 p-4 rounded-lg bg-emerald-950/60 border border-emerald-500/40 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Imported from Google AI Studio (Verified Manually)
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                Imported on {currentMonthImport.importedAt}
              </span>
            </div>
            <h4 className="font-display font-bold text-sm text-white">
              {currentMonthImport.headline}
            </h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              {currentMonthImport.narrative}
            </p>
            {currentMonthImport.actionSteps.length > 0 && (
              <ul className="mt-2 space-y-1">
                {currentMonthImport.actionSteps.map((step, idx) => (
                  <li key={idx} className="text-xs text-emerald-200 flex items-start gap-1.5">
                    <span className="font-mono text-emerald-400">•</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Gemini Live Personalised Analysis Card */}
      <section className="bg-slate-900 text-white rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-semibold">
              <Sparkles className="w-4 h-4" />
              <span>Personalised Financial Explanation ({monthLabel})</span>
              {aiInsights && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                    aiInsights.source === 'gemini'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'bg-slate-700 text-slate-300 border border-slate-600'
                  }`}
                >
                  {aiInsights.source === 'gemini' ? 'Gemini AI Live' : 'Calculated Local Analysis'}
                </span>
              )}
            </div>
            <h2 className="font-display font-bold text-xl text-white">
              {loading && !aiInsights
                ? 'Analysing your financial patterns...'
                : aiInsights?.headline ?? 'Your Monthly Spending Overview'}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => void fetchInsights()}
            disabled={loading}
            className="px-3.5 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh AI Insights'}</span>
          </button>
        </div>

        {aiInsights?.error && (
          <div className="mt-3 p-3 bg-amber-500/15 border border-amber-500/30 rounded-lg text-xs text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{aiInsights.error}</span>
          </div>
        )}

        <p className="mt-3 text-sm text-slate-200 leading-relaxed max-w-3xl">
          {aiInsights?.narrative}
        </p>

        {aiInsights && aiInsights.actionSteps.length > 0 && (
          <div className="mt-5 pt-4 border-t border-white/10">
            <p className="text-xs font-semibold text-slate-400 mb-2.5">
              Recommended Actions Based on Your Real Figures
            </p>
            <ul className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {aiInsights.actionSteps.map((step, i) => (
                <li
                  key={i}
                  className="bg-white/5 border border-white/10 rounded-lg p-3.5 text-xs text-slate-100 leading-relaxed"
                >
                  <span className="font-mono text-emerald-400 font-semibold mr-1.5">
                    0{i + 1}.
                  </span>
                  {step}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Analytical Breakdown Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Highest Spending Category</p>
          <p className="mt-2 text-lg font-display font-bold text-slate-900">
            {summary.highestSpendingCategory?.category ?? 'None yet'}
          </p>
          <p className="mt-1 text-xs font-mono text-slate-600 tabular-nums">
            {summary.highestSpendingCategory
              ? `${formatINR(summary.highestSpendingCategory.amount)} (${summary.highestSpendingCategory.percentage}%)`
              : '₹0'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Month-over-Month Change</p>
          <div className="mt-2 flex items-center gap-1.5">
            {summary.monthOverMonthChangePercent === null ? (
              <span className="text-lg font-display font-bold text-slate-900">
                No prior baseline
              </span>
            ) : (
              <>
                {summary.monthOverMonthChangePercent > 0 ? (
                  <ArrowUpRight className="w-5 h-5 text-rose-600" />
                ) : (
                  <ArrowDownRight className="w-5 h-5 text-emerald-600" />
                )}
                <span
                  className={`text-lg font-display font-bold tabular-nums ${
                    summary.monthOverMonthChangePercent > 0
                      ? 'text-rose-600'
                      : 'text-emerald-700'
                  }`}
                >
                  {summary.monthOverMonthChangePercent > 0 ? '+' : ''}
                  {summary.monthOverMonthChangePercent}%
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Prior month: {formatINR(summary.previousMonthExpenses)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Average Daily Expense</p>
          <p className="mt-2 text-lg font-display font-bold text-slate-900 tabular-nums">
            {formatINR(summary.averageDailyExpense)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Calculated over {summary.daysElapsedInMonth} days
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Savings Opportunity (15% trim)</p>
          <p className="mt-2 text-lg font-display font-bold text-emerald-700 tabular-nums">
            {formatINR(potentialMonthlySave)}/mo
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {topDiscretionary
              ? `By trimming ${topDiscretionary.category} by 15%`
              : 'Log discretionary spends to identify savings'}
          </p>
        </div>
      </section>

      {/* Unusual Expenditure Increases & Budget Warnings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-slate-700" />
            <h3 className="font-display font-semibold text-base text-slate-900">
              Unusual Expenditure Increases
            </h3>
          </div>
          {summary.unusualIncreases.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No unusual category spikes detected compared to the previous month.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.unusualIncreases.map((item) => (
                <div key={item.category} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{item.category}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Prior month: {formatINR(item.previousSpent)} → Now: {formatINR(item.currentSpent)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono text-sm font-semibold text-rose-600 tabular-nums block">
                      +{formatINR(item.deltaAmount)}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      +{item.changePercent}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h3 className="font-display font-semibold text-base text-slate-900">
              Budget Warnings & Thresholds
            </h3>
          </div>
          {budgetWarnings.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              <span>All category budgets are below the 70% warning mark.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {budgetWarnings.map((w) => (
                <div key={w.category} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{w.category}</span>
                    <span
                      className={`text-xs font-semibold font-mono tabular-nums ${
                        w.level === 'exceeded'
                          ? 'text-rose-600'
                          : w.level === 'critical'
                          ? 'text-orange-600'
                          : 'text-amber-700'
                      }`}
                    >
                      {w.percentage}% used ({formatINR(w.spent)} / {formatINR(w.allocated)})
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{w.recommendation}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Import AI Studio Recommendation Modal */}
      {showImportModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 id="import-modal-title" className="font-display font-bold text-base text-slate-900">
                  Import Recommendation ({monthLabel})
                </h3>
                <p className="text-xs text-slate-500">
                  Paste the response generated by Gemini in Google AI Studio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveImportedRec} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Headline / Key Takeaway
                </label>
                <input
                  type="text"
                  required
                  value={importHeadline}
                  onChange={(e) => setImportHeadline(e.target.value)}
                  placeholder="e.g. Prioritize emergency cushion and trim discretionary dining"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Narrative Interpretation
                </label>
                <textarea
                  rows={3}
                  required
                  value={importNarrative}
                  onChange={(e) => setImportNarrative(e.target.value)}
                  placeholder="Paste the 2-3 sentence overview provided by Gemini..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Action Steps (one per line)
                </label>
                <textarea
                  rows={3}
                  value={importActions}
                  onChange={(e) => setImportActions(e.target.value)}
                  placeholder="- Redirect ₹3,000 to emergency fund&#10;- Cap weekend dining to ₹1,500&#10;- Set up auto-deposit on payday"
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {importError && (
                <p className="text-xs text-rose-600 font-medium">{importError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  Save Recommendation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
