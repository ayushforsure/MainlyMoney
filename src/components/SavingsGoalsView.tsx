import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BookOpen,
  Laptop,
  Plane,
  Plus,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { AFFORDABLE_ITEMS } from '../data/demoData';
import { SavingsGoal } from '../types/finance';
import {
  calculateSIP,
  computeGoalProgress,
  formatINR,
  formatMonthLabel,
} from '../utils/finance';

interface SavingsGoalsViewProps {
  goals: SavingsGoal[];
  monthlySavingsSurplus: number;
  onAddGoal: (goal: Omit<SavingsGoal, 'id' | 'createdAt'>) => void;
  onUpdateGoalSavings: (id: string, nextSavings: number) => void;
  onDeleteGoal: (id: string) => void;
}

const GOAL_PRESETS: SavingsGoal['presetType'][] = [
  'Smartphone',
  'Laptop',
  'Vacation',
  'Emergency fund',
  'Education',
  'Personal purchases',
  'Custom',
];

function getAffordIcon(category: string) {
  switch (category) {
    case 'Electronics':
      return Laptop;
    case 'Travel':
      return Plane;
    case 'Education':
      return BookOpen;
    default:
      return ShoppingBag;
  }
}

export function SavingsGoalsView({
  goals,
  monthlySavingsSurplus,
  onAddGoal,
  onUpdateGoalSavings,
  onDeleteGoal,
}: SavingsGoalsViewProps) {
  // "What if you saved ₹500 instead?" motivator
  const [habitMonthlySave, setHabitMonthlySave] = useState(500);
  const [habitReturnRate, setHabitReturnRate] = useState(10);

  // Add Goal Form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [presetType, setPresetType] = useState<SavingsGoal['presetType']>('Smartphone');
  const [targetAmount, setTargetAmount] = useState('25000');
  const [currentSavings, setCurrentSavings] = useState('2500');
  const [monthlyContribution, setMonthlyContribution] = useState('2500');
  const [targetDate, setTargetDate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Contribution increment input per goal
  const [depositAmounts, setDepositAmounts] = useState<Record<string, string>>({});

  const y3 = useMemo(
    () => calculateSIP(habitMonthlySave, habitReturnRate, 3),
    [habitMonthlySave, habitReturnRate]
  );
  const y5 = useMemo(
    () => calculateSIP(habitMonthlySave, habitReturnRate, 5),
    [habitMonthlySave, habitReturnRate]
  );
  const y10 = useMemo(
    () => calculateSIP(habitMonthlySave, habitReturnRate, 10),
    [habitMonthlySave, habitReturnRate]
  );

  const habitChartData = [
    { horizon: '1 Year (Cash)', value: habitMonthlySave * 12 },
    { horizon: '3 Years (Est.)', value: y3.estimatedFinalValue },
    { horizon: '5 Years (Est.)', value: y5.estimatedFinalValue },
    { horizon: '10 Years (Est.)', value: y10.estimatedFinalValue },
  ];

  const handleCreateGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(targetAmount);
    const current = Number(currentSavings);
    const monthly = Number(monthlyContribution);

    if (!goalName.trim()) {
      setFormError('Please enter a goal name.');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      setFormError('Target amount must be greater than ₹0.');
      return;
    }
    if (!Number.isFinite(current) || current < 0) {
      setFormError('Current savings cannot be negative.');
      return;
    }
    if (!Number.isFinite(monthly) || monthly <= 0) {
      setFormError('Monthly contribution must be greater than ₹0.');
      return;
    }

    onAddGoal({
      name: goalName.trim(),
      presetType,
      targetAmount: Math.round(target),
      currentSavings: Math.round(current),
      monthlyContribution: Math.round(monthly),
      targetDate: targetDate ? `${targetDate}-01` : undefined,
    });

    setGoalName('');
    setTargetDate('');
    setFormError(null);
    setShowCreateForm(false);
  };

  const handleAddDeposit = (goal: SavingsGoal) => {
    const raw = depositAmounts[goal.id] ?? String(goal.monthlyContribution);
    const delta = Number(raw);
    if (!Number.isFinite(delta) || delta <= 0) return;
    onUpdateGoalSavings(goal.id, Math.min(goal.targetAmount, goal.currentSavings + Math.round(delta)));
  };

  return (
    <div className="space-y-6">
      {/* Small Savings Motivator */}
      <section className="bg-slate-900 text-white rounded-xl p-6">
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-center">
          <div className="lg:col-span-3 space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <Sparkles className="w-4 h-4" />
              <span>Small savings today can create bigger possibilities tomorrow</span>
            </div>
            <h2 className="font-display font-bold text-2xl text-white">
              What if you saved {formatINR(habitMonthlySave)} a month instead?
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Cutting just {formatINR(habitMonthlySave)} in recurring impulse food or delivery spending saves{' '}
              <strong className="text-white">{formatINR(habitMonthlySave * 12)}</strong> every year. Here is what that single habit could accumulate over time using an illustrative {habitReturnRate}% annual return assumption (not guaranteed):
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
              <div>
                <label htmlFor="habit-amount" className="block text-xs text-slate-300 mb-1">
                  Monthly Habit Saved (₹)
                </label>
                <input
                  id="habit-amount"
                  type="number"
                  min={100}
                  step={100}
                  value={habitMonthlySave}
                  onChange={(e) => setHabitMonthlySave(Math.max(0, Number(e.target.value)))}
                  className="w-full h-9 px-3 rounded-lg bg-white/10 border border-white/20 text-white text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="habit-rate" className="block text-xs text-slate-300 mb-1">
                  Illustrative Annual Return (%)
                </label>
                <select
                  id="habit-rate"
                  value={habitReturnRate}
                  onChange={(e) => setHabitReturnRate(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg bg-slate-800 border border-white/20 text-white text-sm"
                >
                  <option value={7}>7% (Illustrative FD)</option>
                  <option value={10}>10% (Illustrative Balanced)</option>
                  <option value={12}>12% (Illustrative Growth)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                <span className="text-[11px] text-slate-400 block">Annual Saved</span>
                <span className="mt-1 font-mono font-bold text-base text-white tabular-nums block">
                  {formatINR(habitMonthlySave * 12)}
                </span>
              </div>
              <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                <span className="text-[11px] text-slate-400 block">3 Years (Est.)</span>
                <span className="mt-1 font-mono font-bold text-base text-emerald-400 tabular-nums block">
                  {formatINR(y3.estimatedFinalValue)}
                </span>
              </div>
              <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                <span className="text-[11px] text-slate-400 block">5 Years (Est.)</span>
                <span className="mt-1 font-mono font-bold text-base text-emerald-400 tabular-nums block">
                  {formatINR(y5.estimatedFinalValue)}
                </span>
              </div>
              <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                <span className="text-[11px] text-slate-400 block">10 Years (Est.)</span>
                <span className="mt-1 font-mono font-bold text-base text-emerald-400 tabular-nums block">
                  {formatINR(y10.estimatedFinalValue)}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-2 h-56 w-full bg-white/5 border border-white/10 rounded-xl p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={habitChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.12)" vertical={false} />
                <XAxis dataKey="horizon" tick={{ fontSize: 10, fill: '#cbd5e1' }} />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  tick={{ fontSize: 10, fill: '#cbd5e1' }}
                />
                <Tooltip
                  formatter={(v) => formatINR(Number(v))}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    color: '#fff',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="value" name="Estimated Value" fill="#10b981" radius={[6, 6, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Personal Savings Goals */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              Your Personal Savings Goals
            </h2>
            <p className="text-xs text-slate-500">
              Track progress, add contributions, and see your estimated completion month.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>New Savings Goal</span>
          </button>
        </div>

        {showCreateForm && (
          <form
            onSubmit={handleCreateGoal}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <h3 className="font-display font-semibold text-sm text-slate-900">
              Create Personal Savings Goal
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label htmlFor="goal-preset" className="block text-xs font-medium text-slate-700 mb-1">
                  Goal Category
                </label>
                <select
                  id="goal-preset"
                  value={presetType}
                  onChange={(e) => {
                    const next = e.target.value as SavingsGoal['presetType'];
                    setPresetType(next);
                    if (!goalName && next !== 'Custom') setGoalName(next);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {GOAL_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="goal-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Goal Name
                </label>
                <input
                  id="goal-name"
                  type="text"
                  required
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="e.g. New Smartphone"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label htmlFor="goal-target" className="block text-xs font-medium text-slate-700 mb-1">
                  Target Amount (₹)
                </label>
                <input
                  id="goal-target"
                  type="number"
                  min={100}
                  required
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="goal-current" className="block text-xs font-medium text-slate-700 mb-1">
                  Current Savings (₹)
                </label>
                <input
                  id="goal-current"
                  type="number"
                  min={0}
                  required
                  value={currentSavings}
                  onChange={(e) => setCurrentSavings(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="goal-monthly" className="block text-xs font-medium text-slate-700 mb-1">
                  Monthly Contribution (₹)
                </label>
                <input
                  id="goal-monthly"
                  type="number"
                  min={100}
                  required
                  value={monthlyContribution}
                  onChange={(e) => setMonthlyContribution(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="goal-target-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Target Date (Optional)
                </label>
                <input
                  id="goal-target-date"
                  type="month"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
            </div>
            {formError && <p className="text-xs text-rose-600 font-medium">{formError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
              >
                Save Goal
              </button>
            </div>
          </form>
        )}

        {goals.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <Target className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="mt-2 text-sm text-slate-600">
              No personal savings goals yet. Create your first goal to track your dream milestone.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {goals.map((goal) => {
              const prog = computeGoalProgress(goal);
              const depositVal = depositAmounts[goal.id] ?? String(goal.monthlyContribution);
              return (
                <div
                  key={goal.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs text-slate-500 block">
                          {goal.presetType}
                        </span>
                        <h3 className="font-display font-semibold text-base text-slate-900">
                          {goal.name}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        aria-label={`Delete goal '${goal.name}'`}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-4 space-y-2">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">Progress</span>
                        <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                          {prog.progressPercent}%
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 rounded-full transition-all"
                          style={{ width: `${prog.progressPercent}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-xs text-slate-600 tabular-nums font-mono">
                        <span>{formatINR(goal.currentSavings)} saved</span>
                        <span>Target {formatINR(goal.targetAmount)}</span>
                      </div>
                    </div>

                    <dl className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Remaining</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(prog.remainingAmount)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Monthly Plan</dt>
                        <dd className="font-mono font-medium text-slate-700 tabular-nums">
                          {formatINR(goal.monthlyContribution)}/mo
                        </dd>
                      </div>
                      {prog.targetDate && (
                        <div className="flex justify-between">
                          <dt className="text-slate-500">Target Date</dt>
                          <dd className="font-semibold text-slate-800">
                            {formatMonthLabel(prog.targetDate.slice(0, 7))}
                          </dd>
                        </div>
                      )}
                      {prog.requiredMonthlyContribution !== null &&
                        prog.requiredMonthlyContribution !== undefined &&
                        prog.requiredMonthlyContribution > 0 && (
                          <div className="flex justify-between">
                            <dt className="text-slate-500">Required Deposit</dt>
                            <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                              {formatINR(prog.requiredMonthlyContribution)}/mo
                            </dd>
                          </div>
                        )}
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Est. Completion</dt>
                        <dd className="font-semibold text-emerald-700">
                          {prog.estimatedCompletionDate}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {prog.remainingAmount > 0 && (
                    <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                      <label htmlFor={`deposit-${goal.id}`} className="sr-only">
                        Add savings to {goal.name}
                      </label>
                      <input
                        id={`deposit-${goal.id}`}
                        type="number"
                        min={100}
                        step={500}
                        value={depositVal}
                        onChange={(e) =>
                          setDepositAmounts({ ...depositAmounts, [goal.id]: e.target.value })
                        }
                        className="w-24 h-8 px-2 rounded-md border border-slate-300 text-xs font-mono tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddDeposit(goal)}
                        className="flex-1 h-8 px-3 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-md whitespace-nowrap"
                      >
                        Add Contribution
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* What Could I Afford? */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              What Could I Afford?
            </h2>
            <p className="text-xs text-slate-500">
              Illustrative estimated prices (not verified live retail quotes) compared against your current monthly surplus ({formatINR(monthlySavingsSurplus)}/mo).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {AFFORDABLE_ITEMS.map((item) => {
            const Icon = item.title.includes('Smartphone') ? Smartphone : getAffordIcon(item.category);
            const monthsNeeded =
              monthlySavingsSurplus > 0
                ? Math.ceil(item.estimatedPrice / monthlySavingsSurplus)
                : null;
            return (
              <div
                key={item.id}
                className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-xs text-slate-500 block">
                      {item.category} · Estimated Price
                    </span>
                    <h3 className="font-display font-semibold text-sm text-slate-900 mt-0.5">
                      {item.title}
                    </h3>
                  </div>
                  <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div>
                  <p className="font-mono font-bold text-lg text-slate-900 tabular-nums">
                    ~{formatINR(item.estimatedPrice)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-700 font-medium">
                    {monthsNeeded !== null
                      ? `~${monthsNeeded} ${monthsNeeded === 1 ? 'month' : 'months'} of your current monthly savings`
                      : `Save ${formatINR(Math.ceil(item.estimatedPrice / 6))}/mo to afford in 6 months`}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">{item.note}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
