import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  IndianRupee,
  PiggyBank,
  Wallet,
} from 'lucide-react';
import {
  FinancialSummary,
  MonthlyTrendPoint,
  NavSection,
  Transaction,
} from '../types/finance';
import { formatINR, formatMonthLabel } from '../utils/finance';

interface DashboardViewProps {
  summary: FinancialSummary;
  trends: MonthlyTrendPoint[];
  recentTransactions: Transaction[];
  onNavigate: (section: NavSection) => void;
}

const CHART_COLORS = [
  '#0f172a',
  '#059669',
  '#0284c7',
  '#d97706',
  '#7c3aed',
  '#dc2626',
  '#0d9488',
  '#475569',
  '#ca8a04',
  '#64748b',
];

export function DashboardView({
  summary,
  trends,
  recentTransactions,
  onNavigate,
}: DashboardViewProps) {
  const monthLabel = formatMonthLabel(summary.month);

  const highlights: Array<{ title: string; detail: string; tone: 'positive' | 'warning' | 'neutral' }> = [];

  if (summary.highestSpendingCategory) {
    highlights.push({
      title: `Top spend: ${summary.highestSpendingCategory.category}`,
      detail: `${formatINR(summary.highestSpendingCategory.amount)} (${summary.highestSpendingCategory.percentage}% of ${monthLabel} expenses)`,
      tone: 'neutral',
    });
  }

  if (summary.savingsPercentage >= 20) {
    highlights.push({
      title: `Strong ${summary.savingsPercentage}% savings rate`,
      detail: `You saved ${formatINR(summary.totalSavings)} in ${monthLabel}, exceeding the 20% benchmark.`,
      tone: 'positive',
    });
  } else if (summary.monthlyIncome > 0) {
    highlights.push({
      title: `Savings rate at ${summary.savingsPercentage}%`,
      detail: `Aim for ${formatINR(Math.round(summary.monthlyIncome * 0.2))} (20%) to accelerate your goals.`,
      tone: 'warning',
    });
  }

  const flaggedBudgets = summary.budgetUsages.filter((b) => b.level !== 'normal');
  if (flaggedBudgets.length > 0) {
    highlights.push({
      title: `${flaggedBudgets.length} budget ${flaggedBudgets.length === 1 ? 'alert' : 'alerts'} active`,
      detail: `${flaggedBudgets[0].category} is at ${flaggedBudgets[0].percentage}% utilisation.`,
      tone: 'warning',
    });
  } else if (summary.totalBudgetAllocated > 0) {
    highlights.push({
      title: 'All category budgets healthy',
      detail: `Overall utilisation is ${summary.budgetUtilisationPercentage}% of ${formatINR(summary.totalBudgetAllocated)}.`,
      tone: 'positive',
    });
  }

  const incomeVsExpenseData = [
    {
      name: monthLabel,
      Income: summary.monthlyIncome,
      Expenses: summary.totalExpenses,
      Savings: summary.totalSavings,
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <section aria-label="Monthly financial metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Monthly Income</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatINR(summary.monthlyIncome)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Recorded credits in {monthLabel}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Expenses</span>
            <ArrowDownRight className="w-4 h-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatINR(summary.totalExpenses)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Avg {formatINR(summary.averageDailyExpense)}/day across {summary.daysElapsedInMonth} days
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Remaining Balance</span>
            <Wallet className="w-4 h-4 text-slate-500" />
          </div>
          <p
            className={`mt-2 text-2xl font-display font-bold tabular-nums ${
              summary.remainingBalance >= 0 ? 'text-slate-900' : 'text-rose-600'
            }`}
          >
            {formatINR(summary.remainingBalance)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Income minus expenses for {monthLabel}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Savings</span>
            <PiggyBank className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-display font-bold text-emerald-700 tabular-nums">
            {formatINR(summary.totalSavings)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Net surplus retained this month
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Savings Percentage</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <p
            className={`mt-2 text-2xl font-display font-bold tabular-nums ${
              summary.savingsPercentage >= 20
                ? 'text-emerald-700'
                : summary.savingsPercentage > 0
                ? 'text-slate-900'
                : 'text-rose-600'
            }`}
          >
            {summary.savingsPercentage}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Benchmark target: 20% or higher
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Monthly Budget Utilisation</span>
            <span
              className={`text-xs font-semibold ${
                summary.budgetUtilisationPercentage >= 100
                  ? 'text-rose-600'
                  : summary.budgetUtilisationPercentage >= 70
                  ? 'text-amber-600'
                  : 'text-emerald-700'
              }`}
            >
              {summary.budgetUtilisationPercentage >= 100
                ? 'Over'
                : summary.budgetUtilisationPercentage >= 70
                ? 'Watch'
                : 'Healthy'}
            </span>
          </div>
          <p className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {summary.budgetUtilisationPercentage}%
          </p>
          <div className="mt-2 h-2 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                summary.budgetUtilisationPercentage >= 100
                  ? 'bg-rose-600'
                  : summary.budgetUtilisationPercentage >= 90
                  ? 'bg-orange-500'
                  : summary.budgetUtilisationPercentage >= 70
                  ? 'bg-amber-500'
                  : 'bg-emerald-600'
              }`}
              style={{ width: `${Math.min(100, summary.budgetUtilisationPercentage)}%` }}
            />
          </div>
        </div>
      </section>

      {/* Personalised Highlights Strip */}
      <section aria-label="Personalised financial highlights" className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 className="font-display font-semibold text-base text-slate-900">
            Personalised Financial Highlights
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('insights')}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Open Smart Insights</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 divide-y md:divide-y-0 md:divide-x divide-slate-100">
          {highlights.map((h, idx) => (
            <div key={idx} className={idx > 0 ? 'pt-3 md:pt-0 md:pl-4' : ''}>
              <div className="flex items-center gap-2">
                {h.tone === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <h3 className="text-sm font-semibold text-slate-900">{h.title}</h3>
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">{h.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Charts Row: Income vs Expenses + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900">
                Income vs Expenses ({monthLabel})
              </h2>
              <p className="text-xs text-slate-500">
                Comparison of total inflow, outflow, and retained savings
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={incomeVsExpenseData} barGap={12}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  tick={{ fontSize: 12, fill: '#475569' }}
                />
                <Tooltip
                  formatter={(value) => formatINR(Number(value))}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Income" fill="#0f172a" radius={[6, 6, 0, 0]} maxBarSize={64} isAnimationActive={false} />
                <Bar dataKey="Expenses" fill="#e11d48" radius={[6, 6, 0, 0]} maxBarSize={64} isAnimationActive={false} />
                <Bar dataKey="Savings" fill="#059669" radius={[6, 6, 0, 0]} maxBarSize={64} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900">
                Category-wise Expense Breakdown
              </h2>
              <p className="text-xs text-slate-500">
                Share of {monthLabel} spending across categories
              </p>
            </div>
          </div>
          {summary.categoryBreakdown.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-slate-500">
              <p>No expenses recorded for {monthLabel}.</p>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="mt-3 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg"
              >
                Log First Expense
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={summary.categoryBreakdown}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={50}
                      outerRadius={82}
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {summary.categoryBreakdown.map((_, idx) => (
                        <Cell
                          key={idx}
                          fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value) => formatINR(Number(value))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {summary.categoryBreakdown.map((item, idx) => (
                  <li
                    key={item.category}
                    className="flex items-center justify-between text-xs py-1 border-b border-slate-100 last:border-0"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        aria-hidden="true"
                      />
                      <span className="text-slate-700 truncate">{item.category}</span>
                    </div>
                    <span className="font-mono font-medium text-slate-900 tabular-nums shrink-0 ml-2">
                      {formatINR(item.amount)} · {item.percentage}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Monthly Spending Trends Chart */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              Monthly Spending & Savings Trends
            </h2>
            <p className="text-xs text-slate-500">
              Multi-month progression of income, expenses, and net savings
            </p>
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trends}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
              <YAxis
                tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                tick={{ fontSize: 12, fill: '#475569' }}
              />
              <Tooltip
                formatter={(value) => formatINR(Number(value))}
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Area
                type="monotone"
                dataKey="income"
                name="Income"
                stroke="#0f172a"
                fill="#0f172a"
                fillOpacity={0.08}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="expenses"
                name="Expenses"
                stroke="#e11d48"
                fill="#e11d48"
                fillOpacity={0.1}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="savings"
                name="Savings"
                stroke="#059669"
                fill="#059669"
                fillOpacity={0.14}
                strokeWidth={2}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Bottom Row: Recent Transactions & Budget Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Recent Transactions
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentTransactions.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No transactions in {monthLabel} yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentTransactions.slice(0, 6).map((tx) => (
                <div
                  key={tx.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{tx.description}</p>
                    <p className="text-xs text-slate-500">
                      {tx.category} <span aria-hidden="true">·</span> {tx.date}
                    </p>
                  </div>
                  <span
                    className={`font-mono font-semibold tabular-nums shrink-0 ${
                      tx.type === 'income' ? 'text-emerald-700' : 'text-slate-900'
                    }`}
                  >
                    {tx.type === 'income' ? '+' : '-'}
                    {formatINR(tx.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Budget Progress
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('budgets')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1"
            >
              <span>Manage budgets</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-3.5">
            {summary.budgetUsages
              .slice()
              .sort((a, b) => b.percentage - a.percentage)
              .slice(0, 6)
              .map((b) => (
                <div key={b.category}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-800">{b.category}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {formatINR(b.spent)} / {formatINR(b.allocated)}{' '}
                      <span
                        className={`font-semibold ${
                          b.level === 'exceeded'
                            ? 'text-rose-600'
                            : b.level === 'critical'
                            ? 'text-orange-600'
                            : b.level === 'warning'
                            ? 'text-amber-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        ({b.percentage}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        b.level === 'exceeded'
                          ? 'bg-rose-600'
                          : b.level === 'critical'
                          ? 'bg-orange-500'
                          : b.level === 'warning'
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                      }`}
                      style={{ width: `${Math.min(100, b.percentage)}%` }}
                    />
                  </div>
                </div>
              ))}
          </div>
        </section>
      </div>
    </div>
  );
}
