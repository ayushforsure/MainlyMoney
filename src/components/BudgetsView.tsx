import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  X,
} from 'lucide-react';
import {
  BudgetAlertLevel,
  CategoryBudget,
  ExpenseCategory,
  FinancialSummary,
} from '../types/finance';
import { formatINR, formatMonthLabel } from '../utils/finance';

interface BudgetsViewProps {
  summary: FinancialSummary;
  budgets: CategoryBudget[];
  onUpdateBudget: (category: ExpenseCategory, limit: number) => void;
}

const ALERT_META: Record<
  BudgetAlertLevel,
  { label: string; textClass: string; barClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  normal: {
    label: 'On Track',
    textClass: 'text-emerald-700',
    barClass: 'bg-emerald-600',
    Icon: CheckCircle2,
  },
  warning: {
    label: '70%+ Warning',
    textClass: 'text-amber-700',
    barClass: 'bg-amber-500',
    Icon: AlertTriangle,
  },
  critical: {
    label: '90%+ Critical',
    textClass: 'text-orange-700',
    barClass: 'bg-orange-500',
    Icon: AlertTriangle,
  },
  exceeded: {
    label: '100%+ Over Budget',
    textClass: 'text-rose-700',
    barClass: 'bg-rose-600',
    Icon: AlertCircle,
  },
};

export function BudgetsView({
  summary,
  budgets,
  onUpdateBudget,
}: BudgetsViewProps) {
  const [editingCategory, setEditingCategory] = useState<ExpenseCategory | null>(null);
  const [draftLimit, setDraftLimit] = useState('');

  const monthLabel = formatMonthLabel(summary.month);
  const totalRemaining = summary.totalBudgetAllocated - summary.totalExpenses;

  const warningCount = summary.budgetUsages.filter((b) => b.level !== 'normal').length;

  const startEdit = (category: ExpenseCategory, currentLimit: number) => {
    setEditingCategory(category);
    setDraftLimit(String(currentLimit));
  };

  const saveEdit = (category: ExpenseCategory) => {
    const val = Number(draftLimit);
    if (Number.isFinite(val) && val >= 0) {
      onUpdateBudget(category, Math.round(val));
    }
    setEditingCategory(null);
  };

  return (
    <div className="space-y-6">
      {/* Overall Budget Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Allocated ({monthLabel})</p>
          <p className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatINR(summary.totalBudgetAllocated)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Spent</p>
          <p className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatINR(summary.totalExpenses)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Budget Remaining</p>
          <p
            className={`mt-2 text-2xl font-display font-bold tabular-nums ${
              totalRemaining >= 0 ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            {formatINR(totalRemaining)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Active Threshold Alerts</p>
          <p
            className={`mt-2 text-2xl font-display font-bold tabular-nums ${
              warningCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {warningCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Thresholds trigger at 70%, 90%, and 100%
          </p>
        </div>
      </section>

      {/* Category Budget Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-semibold text-base text-slate-900">
            Category Budgets ({budgets.length})
          </h2>
          <p className="text-xs text-slate-500">
            Click edit on any category to adjust its monthly ₹ limit.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {summary.budgetUsages.map((usage) => {
            const meta = ALERT_META[usage.level];
            const StatusIcon = meta.Icon;
            const isEditing = editingCategory === usage.category;

            return (
              <div
                key={usage.category}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display font-semibold text-base text-slate-900">
                        {usage.category}
                      </h3>
                      <div className={`mt-1 inline-flex items-center gap-1.5 text-xs font-semibold ${meta.textClass}`}>
                        <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>{meta.label}</span>
                      </div>
                    </div>

                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          saveEdit(usage.category);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <label htmlFor={`budget-input-${usage.category}`} className="sr-only">
                          Monthly budget for {usage.category}
                        </label>
                        <input
                          id={`budget-input-${usage.category}`}
                          type="number"
                          min={0}
                          step={100}
                          value={draftLimit}
                          onChange={(e) => setDraftLimit(e.target.value)}
                          className="w-28 h-8 px-2 rounded-md border border-slate-300 text-sm font-mono tabular-nums"
                          autoFocus
                        />
                        <button
                          type="submit"
                          aria-label={`Save budget for ${usage.category}`}
                          className="p-1.5 bg-emerald-600 text-white rounded-md hover:bg-emerald-700"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCategory(null)}
                          aria-label={`Cancel editing ${usage.category}`}
                          className="p-1.5 bg-slate-100 text-slate-600 rounded-md hover:bg-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startEdit(usage.category, usage.allocated)}
                        aria-label={`Edit budget for ${usage.category}`}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Limit</span>
                      </button>
                    )}
                  </div>

                  {/* Figures Grid */}
                  <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500 block">Allocated</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(usage.allocated)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Spent</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(usage.spent)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Remaining</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          usage.remaining >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatINR(usage.remaining)}
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-500">Utilisation</span>
                      <span className={`font-mono font-semibold tabular-nums ${meta.textClass}`}>
                        {usage.percentage}%
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${meta.barClass}`}
                        style={{ width: `${Math.min(100, usage.percentage)}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Practical Recommendation */}
                <p className="text-xs text-slate-600 pt-3 border-t border-slate-100 leading-relaxed">
                  {usage.recommendation}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
