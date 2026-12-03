import {
  BudgetAlertLevel,
  BudgetUsage,
  CategoryBreakdownItem,
  CategoryBudget,
  EXPENSE_CATEGORIES,
  ExpenseCategory,
  ExtractedTransactionDraft,
  FinancialHealthScore,
  FinancialSummary,
  GoalProgress,
  HealthScoreComponent,
  INCOME_CATEGORIES,
  MonthlyTrendPoint,
  SavingsGoal,
  Transaction,
  UnusualSpendItem,
} from '../types/finance';

export function getTodayIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatINR(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNeg = safe < 0;
  const abs = Math.abs(safe);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(abs);
  return `${isNeg ? '-' : ''}₹${formatted}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month || month < 1 || month > 12) return monthKey;
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export function getPreviousMonthKey(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  let year = Number(yearStr);
  let month = Number(monthStr) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getAvailableMonths(transactions: Transaction[], fallbackMonth?: string): string[] {
  const defaultFallback = fallbackMonth || getCurrentMonthKey();
  const set = new Set<string>([defaultFallback]);
  for (const tx of transactions) {
    if (tx.date && tx.date.length >= 7) {
      set.add(tx.date.slice(0, 7));
    }
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function getBudgetAlertLevel(percentage: number): BudgetAlertLevel {
  if (percentage >= 100) return 'exceeded';
  if (percentage >= 90) return 'critical';
  if (percentage >= 70) return 'warning';
  return 'normal';
}

export function getBudgetRecommendation(
  category: ExpenseCategory,
  level: BudgetAlertLevel,
  remaining: number
): string {
  if (level === 'exceeded') {
    const over = Math.abs(remaining);
    return `Exceeded by ${formatINR(over)}. Pause discretionary ${category.toLowerCase()} spending this month or reallocate from an under-utilised category.`;
  }
  if (level === 'critical') {
    return `Only ${formatINR(remaining)} left (90%+ used). Hold off on non-urgent ${category.toLowerCase()} purchases until next month.`;
  }
  if (level === 'warning') {
    return `${formatINR(remaining)} remaining (70%+ used). Space out remaining ${category.toLowerCase()} expenses across the rest of the month.`;
  }
  return `On track with ${formatINR(remaining)} remaining in your ${category.toLowerCase()} budget.`;
}

export function computeBudgetUsages(
  transactions: Transaction[],
  budgets: CategoryBudget[],
  monthKey: string
): BudgetUsage[] {
  const monthExpenses = transactions.filter(
    (t) => t.type === 'expense' && t.date.startsWith(monthKey)
  );

  const spentByCategory = new Map<string, number>();
  for (const tx of monthExpenses) {
    spentByCategory.set(tx.category, (spentByCategory.get(tx.category) ?? 0) + tx.amount);
  }

  return budgets.map((b) => {
    const spent = spentByCategory.get(b.category) ?? 0;
    const allocated = Math.max(0, b.limit);
    const remaining = allocated - spent;
    const percentage = allocated > 0 ? Math.round((spent / allocated) * 1000) / 10 : spent > 0 ? 100 : 0;
    const level = getBudgetAlertLevel(percentage);
    return {
      category: b.category,
      allocated,
      spent,
      remaining,
      percentage,
      level,
      recommendation: getBudgetRecommendation(b.category, level, remaining),
    };
  });
}

export function computeMonthlySummary(
  transactions: Transaction[],
  budgets: CategoryBudget[],
  monthKey: string,
  referenceDateIso?: string
): FinancialSummary {
  const effectiveRefDate = referenceDateIso || getTodayIso();
  const monthTxs = transactions.filter((t) => t.date.startsWith(monthKey));
  const prevMonthKey = getPreviousMonthKey(monthKey);
  const prevMonthTxs = transactions.filter((t) => t.date.startsWith(prevMonthKey));

  const monthlyIncome = monthTxs
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  const totalExpenses = monthTxs
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const previousMonthExpenses = prevMonthTxs
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const remainingBalance = monthlyIncome - totalExpenses;
  const totalSavings = Math.max(0, remainingBalance);
  const savingsPercentage =
    monthlyIncome > 0 ? Math.round(((monthlyIncome - totalExpenses) / monthlyIncome) * 1000) / 10 : 0;

  const totalBudgetAllocated = budgets.reduce((sum, b) => sum + Math.max(0, b.limit), 0);
  const budgetUtilisationPercentage =
    totalBudgetAllocated > 0
      ? Math.round((totalExpenses / totalBudgetAllocated) * 1000) / 10
      : 0;

  // Days elapsed in month for daily average
  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = y && m ? new Date(y, m, 0).getDate() : 30;
  let daysElapsedInMonth = daysInMonth;
  if (effectiveRefDate.startsWith(monthKey)) {
    const dayPart = Number(effectiveRefDate.slice(8, 10));
    daysElapsedInMonth = Math.max(1, Math.min(daysInMonth, dayPart || 1));
  }
  const averageDailyExpense = Math.round(totalExpenses / daysElapsedInMonth);

  // Category breakdown
  const catMap = new Map<string, number>();
  for (const tx of monthTxs) {
    if (tx.type === 'expense') {
      catMap.set(tx.category, (catMap.get(tx.category) ?? 0) + tx.amount);
    }
  }

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(catMap.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      percentage: totalExpenses > 0 ? Math.round((amount / totalExpenses) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const highestSpendingCategory = categoryBreakdown.length > 0 ? categoryBreakdown[0] : null;

  const budgetUsages = computeBudgetUsages(transactions, budgets, monthKey);

  const monthOverMonthChangePercent =
    previousMonthExpenses > 0
      ? Math.round(((totalExpenses - previousMonthExpenses) / previousMonthExpenses) * 1000) / 10
      : null;

  // Unusual category expenditure increases vs previous month
  const prevCatMap = new Map<string, number>();
  for (const tx of prevMonthTxs) {
    if (tx.type === 'expense') {
      prevCatMap.set(tx.category, (prevCatMap.get(tx.category) ?? 0) + tx.amount);
    }
  }

  const unusualIncreases: UnusualSpendItem[] = [];
  if (prevMonthTxs.length > 0) {
    for (const item of categoryBreakdown) {
      const prev = prevCatMap.get(item.category) ?? 0;
      const deltaAmount = item.amount - prev;
      if (prev > 0) {
        const changePercent = Math.round((deltaAmount / prev) * 1000) / 10;
        if (changePercent >= 25 && deltaAmount >= 500) {
          unusualIncreases.push({
            category: item.category,
            currentSpent: item.amount,
            previousSpent: prev,
            changePercent,
            deltaAmount,
          });
        }
      } else if (deltaAmount >= 1500) {
        unusualIncreases.push({
          category: item.category,
          currentSpent: item.amount,
          previousSpent: 0,
          changePercent: 100,
          deltaAmount,
        });
      }
    }
  }
  unusualIncreases.sort((a, b) => b.deltaAmount - a.deltaAmount);

  return {
    month: monthKey,
    monthlyIncome,
    totalExpenses,
    remainingBalance,
    totalSavings,
    savingsPercentage,
    totalBudgetAllocated,
    budgetUtilisationPercentage,
    averageDailyExpense,
    daysElapsedInMonth,
    highestSpendingCategory,
    categoryBreakdown,
    budgetUsages,
    previousMonthExpenses,
    monthOverMonthChangePercent,
    unusualIncreases,
    transactionCount: monthTxs.length,
  };
}

export function computeMonthlyTrends(
  transactions: Transaction[],
  monthsCount = 6
): MonthlyTrendPoint[] {
  const months = getAvailableMonths(transactions).slice(0, monthsCount).reverse();
  return months.map((month) => {
    const txs = transactions.filter((t) => t.date.startsWith(month));
    const income = txs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const expenses = txs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    return {
      month,
      label: formatMonthLabel(month),
      income,
      expenses,
      savings: Math.max(0, income - expenses),
    };
  });
}

// Fixed Deposit Compound Interest Calculator
// Standard Indian bank FD compounds quarterly (n = 4)
export interface FDCalculationResult {
  principal: number;
  annualRate: number;
  years: number;
  compoundingPerYear: number;
  maturityValue: number;
  estimatedInterest: number;
  yearlySchedule: Array<{ year: number; label: string; principal: number; value: number; interest: number }>;
}

export function calculateFixedDeposit(
  principal: number,
  annualRatePercent: number,
  years: number,
  compoundingPerYear = 4
): FDCalculationResult {
  const p = Math.max(0, principal);
  const r = Math.max(0, annualRatePercent) / 100;
  const t = Math.max(0, years);
  const n = Math.max(1, compoundingPerYear);

  const maturityValue = Math.round(p * Math.pow(1 + r / n, n * t));
  const estimatedInterest = Math.max(0, maturityValue - p);

  const wholeYears = Math.max(1, Math.ceil(t));
  const yearlySchedule = [];
  for (let yr = 1; yr <= wholeYears; yr++) {
    const effectiveT = Math.min(yr, t);
    const value = Math.round(p * Math.pow(1 + r / n, n * effectiveT));
    yearlySchedule.push({
      year: yr,
      label: `Yr ${yr}`,
      principal: Math.round(p),
      value,
      interest: Math.max(0, value - Math.round(p)),
    });
  }

  return {
    principal: Math.round(p),
    annualRate: annualRatePercent,
    years: t,
    compoundingPerYear: n,
    maturityValue,
    estimatedInterest,
    yearlySchedule,
  };
}

// Mutual Fund SIP Calculator (monthly compounding formula)
// FV = P * [((1 + i)^n - 1) / i] * (1 + i)
export interface SIPCalculationResult {
  monthlyInvestment: number;
  annualRate: number;
  years: number;
  totalInvested: number;
  estimatedFinalValue: number;
  estimatedReturns: number;
  yearlySchedule: Array<{ year: number; label: string; invested: number; returns: number; totalValue: number }>;
}

export function calculateSIP(
  monthlyInvestment: number,
  annualRatePercent: number,
  years: number
): SIPCalculationResult {
  const p = Math.max(0, monthlyInvestment);
  const t = Math.max(0, years);
  const months = Math.round(t * 12);
  const monthlyRate = Math.max(0, annualRatePercent) / 12 / 100;

  const totalInvested = Math.round(p * months);
  let estimatedFinalValue = totalInvested;
  if (monthlyRate > 0 && months > 0) {
    estimatedFinalValue = Math.round(
      p * ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate) * (1 + monthlyRate)
    );
  }
  const estimatedReturns = Math.max(0, estimatedFinalValue - totalInvested);

  const wholeYears = Math.max(1, Math.ceil(t));
  const yearlySchedule = [];
  for (let yr = 1; yr <= wholeYears; yr++) {
    const mCount = Math.min(yr * 12, months);
    const invested = Math.round(p * mCount);
    let val = invested;
    if (monthlyRate > 0 && mCount > 0) {
      val = Math.round(
        p * ((Math.pow(1 + monthlyRate, mCount) - 1) / monthlyRate) * (1 + monthlyRate)
      );
    }
    yearlySchedule.push({
      year: yr,
      label: `Yr ${yr}`,
      invested,
      returns: Math.max(0, val - invested),
      totalValue: val,
    });
  }

  return {
    monthlyInvestment: Math.round(p),
    annualRate: annualRatePercent,
    years: t,
    totalInvested,
    estimatedFinalValue,
    estimatedReturns,
    yearlySchedule,
  };
}

export interface ScenarioComparisonPoint {
  name: string;
  rate: number;
  instrumentType: 'FD' | 'Mutual Fund';
  totalInvested: number;
  estimatedReturns: number;
  finalValue: number;
}

export function compareMonthlyInvestmentScenarios(
  monthlyInvestment: number,
  years: number
): ScenarioComparisonPoint[] {
  const scenarios: Array<{ name: string; rate: number; instrumentType: 'FD' | 'Mutual Fund' }> = [
    { name: 'FD (7% Illustrative)', rate: 7, instrumentType: 'FD' },
    { name: 'MF (10% Illustrative)', rate: 10, instrumentType: 'Mutual Fund' },
    { name: 'MF (12% Illustrative)', rate: 12, instrumentType: 'Mutual Fund' },
    { name: 'MF (15% Illustrative)', rate: 15, instrumentType: 'Mutual Fund' },
  ];

  return scenarios.map((sc) => {
    const res = calculateSIP(monthlyInvestment, sc.rate, years);
    return {
      name: sc.name,
      rate: sc.rate,
      instrumentType: sc.instrumentType,
      totalInvested: res.totalInvested,
      estimatedReturns: res.estimatedReturns,
      finalValue: res.estimatedFinalValue,
    };
  });
}

// Savings Goal Progress
export function computeGoalProgress(
  goal: SavingsGoal,
  referenceDate = new Date()
): GoalProgress {
  const target = Math.max(1, goal.targetAmount);
  const current = Math.max(0, goal.currentSavings);
  const remainingAmount = Math.max(0, target - current);
  const progressPercent = Math.min(100, Math.round((current / target) * 1000) / 10);

  let requiredMonthlyContribution: number | null = null;
  if (goal.targetDate && remainingAmount > 0) {
    const [tYear, tMonth] = goal.targetDate.split('-').map(Number);
    if (tYear && tMonth) {
      const monthsDiff =
        (tYear - referenceDate.getFullYear()) * 12 +
        (tMonth - (referenceDate.getMonth() + 1));
      const effectiveMonths = Math.max(1, monthsDiff);
      requiredMonthlyContribution = Math.ceil(remainingAmount / effectiveMonths);
    }
  }

  if (remainingAmount === 0) {
    return {
      progressPercent: 100,
      remainingAmount: 0,
      monthsToComplete: 0,
      estimatedCompletionDate: 'Goal achieved',
      targetDate: goal.targetDate,
      requiredMonthlyContribution: 0,
    };
  }

  if (goal.monthlyContribution <= 0) {
    let est = 'Set a monthly contribution';
    if (goal.targetDate) {
      est = `Target: ${formatMonthLabel(goal.targetDate.slice(0, 7))}`;
    }
    return {
      progressPercent,
      remainingAmount,
      monthsToComplete: null,
      estimatedCompletionDate: est,
      targetDate: goal.targetDate,
      requiredMonthlyContribution,
    };
  }

  const monthsToComplete = Math.ceil(remainingAmount / goal.monthlyContribution);
  const est = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth() + monthsToComplete,
    1
  );
  const estimatedCompletionDate = est.toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });

  return {
    progressPercent,
    remainingAmount,
    monthsToComplete,
    estimatedCompletionDate,
    targetDate: goal.targetDate,
    requiredMonthlyContribution,
  };
}

// Inflation & Purchasing Power Calculator
export interface InflationCalculationResult {
  currentPrice: number;
  inflationRate: number;
  years: number;
  futurePrice: number;
  additionalRequired: number;
  purchasingPowerLossPercent: number;
  yearlySchedule: Array<{ year: number; label: string; currentBaseline: number; projectedPrice: number }>;
}

export function calculateInflationProjection(
  currentPrice: number,
  annualInflationPercent: number,
  years: number
): InflationCalculationResult {
  const p = Math.max(0, currentPrice);
  const r = Math.max(0, annualInflationPercent) / 100;
  const n = Math.max(0, years);

  const futurePrice = Math.round(p * Math.pow(1 + r, n));
  const additionalRequired = Math.max(0, futurePrice - p);
  const realValueOfTodaysMoney = futurePrice > 0 ? p / futurePrice : 1;
  const purchasingPowerLossPercent = Math.round((1 - realValueOfTodaysMoney) * 1000) / 10;

  const wholeYears = Math.max(1, Math.ceil(n));
  const yearlySchedule = [
    { year: 0, label: 'Today', currentBaseline: Math.round(p), projectedPrice: Math.round(p) },
  ];
  for (let yr = 1; yr <= wholeYears; yr++) {
    const effYr = Math.min(yr, n);
    yearlySchedule.push({
      year: yr,
      label: `Yr ${yr}`,
      currentBaseline: Math.round(p),
      projectedPrice: Math.round(p * Math.pow(1 + r, effYr)),
    });
  }

  return {
    currentPrice: Math.round(p),
    inflationRate: annualInflationPercent,
    years: n,
    futurePrice,
    additionalRequired,
    purchasingPowerLossPercent,
    yearlySchedule,
  };
}

// Deterministic NLP Fallback Expense/Income Parser
const KEYWORD_CATEGORY_MAP: Array<{ keywords: string[]; category: ExpenseCategory }> = [
  {
    keywords: ['lunch', 'dinner', 'breakfast', 'food', 'coffee', 'tea', 'chai', 'pizza', 'burger', 'biryani', 'groceries', 'grocery', 'snack', 'restaurant', 'cafe', 'swiggy', 'zomato', 'tiffin', 'meal'],
    category: 'Food & Dining',
  },
  {
    keywords: ['uber', 'ola', 'cab', 'auto', 'rickshaw', 'metro', 'bus', 'petrol', 'diesel', 'fuel', 'parking', 'toll', 'commute', 'rapido'],
    category: 'Transportation',
  },
  {
    keywords: ['flight', 'train', 'hotel', 'trip', 'vacation', 'irctc', 'ticket', 'hostel', 'booking'],
    category: 'Travel',
  },
  {
    keywords: ['electricity', 'water', 'internet', 'wifi', 'broadband', 'bill', 'recharge', 'mobile', 'gas', 'dth', 'utility', 'utilities', 'postpaid'],
    category: 'Bills & Utilities',
  },
  {
    keywords: ['rent', 'maintenance', 'housing', 'deposit', 'flat', 'apartment', 'pg'],
    category: 'Housing',
  },
  {
    keywords: ['book', 'course', 'tuition', 'college', 'exam', 'fees', 'workshop', 'udemy', 'coursera', 'stationery', 'notebook'],
    category: 'Education',
  },
  {
    keywords: ['movie', 'netflix', 'spotify', 'concert', 'game', 'cinema', 'pvr', 'inox', 'party', 'club', 'subscription'],
    category: 'Entertainment',
  },
  {
    keywords: ['doctor', 'medicine', 'pharmacy', 'hospital', 'clinic', 'dental', 'health', 'checkup', 'lab', 'apollo'],
    category: 'Healthcare',
  },
  {
    keywords: ['shirt', 'shoes', 'clothes', 'amazon', 'flipkart', 'myntra', 'shopping', 'jacket', 'bag', 'watch', 'gift'],
    category: 'Shopping',
  },
];

const INCOME_KEYWORDS = ['salary', 'earned', 'received', 'credited', 'freelance', 'allowance', 'dividend', 'interest', 'bonus', 'stipend', 'income', 'refund'];

const MONTH_NAMES_MAP: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

const WEEKDAY_NAMES_MAP: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

export interface ExtractedDateResult {
  date: string; // YYYY-MM-DD
  hasExplicitDate: boolean;
  matchedPhrase?: string;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const parts = isoDate.split('-').map(Number);
  const year = parts[0];
  const month = parts[1] || 1;
  const day = parts[2] || 1;
  const dt = new Date(year, month - 1, day);
  dt.setDate(dt.getDate() + days);
  const y = String(dt.getFullYear()).padStart(4, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractDateFromText(
  text: string,
  referenceDateIso?: string
): ExtractedDateResult {
  const effectiveRef = referenceDateIso || getTodayIso();
  const refParts = effectiveRef.split('-').map(Number);
  const refYear = refParts[0] || new Date().getFullYear();
  const lower = text.toLowerCase();

  // 1. Specific explicit date: YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d\d)[-\/](0?[1-9]|1[0-2])[-\/](0?[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const y = String(isoMatch[1]).padStart(4, '0');
    const m = String(isoMatch[2]).padStart(2, '0');
    const d = String(isoMatch[3]).padStart(2, '0');
    return {
      date: `${y}-${m}-${d}`,
      hasExplicitDate: true,
      matchedPhrase: isoMatch[0],
    };
  }

  // 2. Specific explicit date: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = text.match(/\b(0?[1-9]|[12]\d|3[01])[-\/\.](0?[1-9]|1[0-2])[-\/\.](20\d\d)\b/);
  if (dmyMatch) {
    const y = String(dmyMatch[3]).padStart(4, '0');
    const m = String(dmyMatch[2]).padStart(2, '0');
    const d = String(dmyMatch[1]).padStart(2, '0');
    return {
      date: `${y}-${m}-${d}`,
      hasExplicitDate: true,
      matchedPhrase: dmyMatch[0],
    };
  }

  // 3. Specific explicit date: 15th November 2026, 15 Nov 2026, 15 November
  const monthWords = Object.keys(MONTH_NAMES_MAP).join('|');
  const dMonthYRegex = new RegExp(
    '\\b(0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?(?:\\s+|-)(?:of\\s+)?(' +
      monthWords +
      ')(?:(?:\\s+|-|,\\s*)(20\\d\\d))?\\b',
    'i'
  );
  const dMonthYMatch = text.match(dMonthYRegex);
  if (dMonthYMatch) {
    const d = String(dMonthYMatch[1]).padStart(2, '0');
    const m = String(MONTH_NAMES_MAP[dMonthYMatch[2].toLowerCase()]).padStart(2, '0');
    const y = String(dMonthYMatch[3] ? Number(dMonthYMatch[3]) : refYear).padStart(4, '0');
    return {
      date: `${y}-${m}-${d}`,
      hasExplicitDate: true,
      matchedPhrase: dMonthYMatch[0],
    };
  }

  // 4. Specific explicit date: November 15, 2026, Nov 15th, 2026, November 15
  const monthDYRegex = new RegExp(
    '\\b(' +
      monthWords +
      ')(?:\\s+|-)(0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?(?:(?:\\s+|-|,\\s*)(20\\d\\d))?\\b',
    'i'
  );
  const monthDYMatch = text.match(monthDYRegex);
  if (monthDYMatch) {
    const m = String(MONTH_NAMES_MAP[monthDYMatch[1].toLowerCase()]).padStart(2, '0');
    const d = String(monthDYMatch[2]).padStart(2, '0');
    const y = String(monthDYMatch[3] ? Number(monthDYMatch[3]) : refYear).padStart(4, '0');
    return {
      date: `${y}-${m}-${d}`,
      hasExplicitDate: true,
      matchedPhrase: monthDYMatch[0],
    };
  }

  // 5. Relative: Day before yesterday / the day before yesterday
  const dayBeforeYestMatch = text.match(/\b(?:the\s+)?day\s+before\s+yesterday\b/i);
  if (dayBeforeYestMatch) {
    return {
      date: addDaysToIsoDate(effectiveRef, -2),
      hasExplicitDate: true,
      matchedPhrase: dayBeforeYestMatch[0],
    };
  }

  // 6. Relative: Yesterday / yesterday's
  const yestMatch = text.match(/\byesterday(?:'s)?\b/i);
  if (yestMatch) {
    return {
      date: addDaysToIsoDate(effectiveRef, -1),
      hasExplicitDate: true,
      matchedPhrase: yestMatch[0],
    };
  }

  // 7. Relative: Day after tomorrow
  const dayAfterTomMatch = text.match(/\b(?:the\s+)?day\s+after\s+tomorrow\b/i);
  if (dayAfterTomMatch) {
    return {
      date: addDaysToIsoDate(effectiveRef, 2),
      hasExplicitDate: true,
      matchedPhrase: dayAfterTomMatch[0],
    };
  }

  // 8. Relative: Tomorrow
  const tomMatch = text.match(/\btomorrow(?:'s)?\b/i);
  if (tomMatch) {
    return {
      date: addDaysToIsoDate(effectiveRef, 1),
      hasExplicitDate: true,
      matchedPhrase: tomMatch[0],
    };
  }

  // 9. Relative: Today
  const todayMatch = text.match(/\btoday(?:'s)?\b/i);
  if (todayMatch) {
    return {
      date: effectiveRef,
      hasExplicitDate: true,
      matchedPhrase: todayMatch[0],
    };
  }

  // 10. Relative: N days ago / back / earlier (e.g. "2 days ago", "5 days ago")
  const nDaysAgoMatch = text.match(/\b(\d+)\s+days?\s+(?:ago|back|earlier)\b/i);
  if (nDaysAgoMatch) {
    const days = parseInt(nDaysAgoMatch[1], 10);
    return {
      date: addDaysToIsoDate(effectiveRef, -days),
      hasExplicitDate: true,
      matchedPhrase: nDaysAgoMatch[0],
    };
  }

  // 11. Relative: a couple of days ago
  const coupleMatch = text.match(/\ba\s+couple\s+(?:of\s+)?days?\s+ago\b/i);
  if (coupleMatch) {
    return {
      date: addDaysToIsoDate(effectiveRef, -2),
      hasExplicitDate: true,
      matchedPhrase: coupleMatch[0],
    };
  }

  // 12. Relative: a few days ago
  const fewMatch = text.match(/\ba\s+few\s+days?\s+ago\b/i);
  if (fewMatch) {
    return {
      date: addDaysToIsoDate(effectiveRef, -3),
      hasExplicitDate: true,
      matchedPhrase: fewMatch[0],
    };
  }

  // 13. Relative: last week / a week ago / 1 week ago
  const lastWeekMatch = text.match(/\b(?:last\s+week|a\s+week\s+ago|1\s+week\s+ago)\b/i);
  if (lastWeekMatch) {
    return {
      date: addDaysToIsoDate(effectiveRef, -7),
      hasExplicitDate: true,
      matchedPhrase: lastWeekMatch[0],
    };
  }

  // 14. Relative: last Monday, Tuesday, etc.
  const weekdayWords = Object.keys(WEEKDAY_NAMES_MAP).join('|');
  const lastWeekdayMatch = text.match(
    new RegExp('\\b(?:last|past)\\s+(' + weekdayWords + ')\\b', 'i')
  );
  if (lastWeekdayMatch) {
    const dt = new Date(refParts[0], refParts[1] - 1, refParts[2]);
    const currentDay = dt.getDay();
    const targetDay = WEEKDAY_NAMES_MAP[lastWeekdayMatch[1].toLowerCase()];
    let diff = (currentDay - targetDay + 7) % 7;
    if (diff === 0) diff = 7;
    dt.setDate(dt.getDate() - diff);
    const y = String(dt.getFullYear()).padStart(4, '0');
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return {
      date: `${y}-${m}-${d}`,
      hasExplicitDate: true,
      matchedPhrase: lastWeekdayMatch[0],
    };
  }

  // 15. Relative: on Monday / this Monday
  const onWeekdayMatch = text.match(
    new RegExp('\\b(?:on|this)\\s+(' + weekdayWords + ')\\b', 'i')
  );
  if (onWeekdayMatch) {
    const dt = new Date(refParts[0], refParts[1] - 1, refParts[2]);
    const currentDay = dt.getDay();
    const targetDay = WEEKDAY_NAMES_MAP[onWeekdayMatch[1].toLowerCase()];
    let diff = (currentDay - targetDay + 7) % 7;
    dt.setDate(dt.getDate() - diff);
    const y = String(dt.getFullYear()).padStart(4, '0');
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return {
      date: `${y}-${m}-${d}`,
      hasExplicitDate: true,
      matchedPhrase: onWeekdayMatch[0],
    };
  }

  return {
    date: effectiveRef,
    hasExplicitDate: false,
    matchedPhrase: undefined,
  };
}

export function parseTransactionLocally(
  input: string,
  referenceDateIso?: string
): ExtractedTransactionDraft | null {
  const cleaned = input.trim();
  if (!cleaned) return null;

  const effectiveRefDate = referenceDateIso || getTodayIso();

  // Extract first currency/numeric amount
  const amountMatch = cleaned.replace(/,/g, '').match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i);
  if (!amountMatch) return null;
  const amount = Number(amountMatch[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  // Extract date using local reference
  const dateInfo = extractDateFromText(cleaned, effectiveRefDate);

  const lower = cleaned.toLowerCase();
  const isIncome = INCOME_KEYWORDS.some((kw) => lower.includes(kw));

  let category: string = 'Other';
  if (isIncome) {
    if (lower.includes('salary') || lower.includes('stipend')) category = 'Salary';
    else if (lower.includes('freelance') || lower.includes('client')) category = 'Freelance';
    else if (lower.includes('allowance') || lower.includes('pocket')) category = 'Allowance';
    else if (lower.includes('dividend') || lower.includes('interest')) category = 'Dividend & Interest';
    else category = INCOME_CATEGORIES[4];
  } else {
    for (const entry of KEYWORD_CATEGORY_MAP) {
      if (entry.keywords.some((kw) => lower.includes(kw))) {
        category = entry.category;
        break;
      }
    }
    if (!EXPENSE_CATEGORIES.includes(category as ExpenseCategory)) {
      category = 'Other';
    }
  }

  // Extract concise description, stripping date phrase if detected
  let desc = cleaned;
  if (dateInfo.matchedPhrase) {
    const esc = dateInfo.matchedPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    desc = desc.replace(new RegExp('\\b' + esc + '\\b', 'gi'), ' ');
  }

  desc = desc
    .replace(/^(i\s+)?(spent|paid|bought|got|received|earned|added|logged)\s+/i, '')
    .replace(/(?:₹|rs\.?|inr)\s*\d[\d,]*(?:\.\d{1,2})?/gi, '')
    .replace(/\b\d[\d,]*(?:\.\d{1,2})?\b/g, '')
    .replace(/^\s*(on|for|at|from|towards|rupees)\s+/i, '')
    .replace(/\s+(on|for|at|from|towards)\s*$/i, '')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (!desc) {
    desc = category;
  } else {
    desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  }

  return {
    type: isIncome ? 'income' : 'expense',
    amount,
    category,
    description: desc,
    date: dateInfo.date,
    confidence: category === 'Other' ? 'medium' : 'high',
    source: 'local',
  };
}

// Duplicate Transaction Detection
export function isDuplicateTransaction(
  existingTransactions: Transaction[],
  candidate: Omit<Transaction, 'id'>,
  excludeId?: string
): boolean {
  const candDesc = candidate.description.trim().toLowerCase();
  const candCat = candidate.category.trim().toLowerCase();
  const candDate = candidate.date.trim();
  const candAmount = Math.round(candidate.amount * 100) / 100;
  const candType = candidate.type;

  return existingTransactions.some((tx) => {
    if (excludeId && tx.id === excludeId) return false;
    if (tx.date !== candDate) return false;
    if (tx.type !== candType) return false;
    if (Math.abs(tx.amount - candAmount) > 0.01) return false;
    const txDesc = tx.description.trim().toLowerCase();
    const txCat = tx.category.trim().toLowerCase();
    return txDesc === candDesc || txCat === candCat;
  });
}

// CSV Export with Spreadsheet Formula Injection Protection
export function sanitizeCSVField(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return '';
  let str = String(value);

  // Prevent Spreadsheet Formula Injection (CSV injection)
  // If first character is =, +, -, @, tab, or carriage return, prepend a single quote '
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  // If string contains comma, quote, or newline, wrap in double quotes and escape internal quotes
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateTransactionsCSV(transactions: Transaction[]): string {
  const headers = ['Date', 'Type', 'Category', 'Description', 'Amount (INR)'];
  const rows = transactions.map((tx) => [
    sanitizeCSVField(tx.date),
    sanitizeCSVField(tx.type),
    sanitizeCSVField(tx.category),
    sanitizeCSVField(tx.description),
    sanitizeCSVField(tx.amount),
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function downloadTransactionsCSV(
  transactions: Transaction[],
  filename?: string
): void {
  const csvContent = generateTransactionsCSV(transactions);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename || `MainlyMoney_Transactions_${getTodayIso()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// Educational Financial Health Score (0-100 across 5 components)
export function calculateFinancialHealthScore(
  summary: FinancialSummary,
  goals: SavingsGoal[] = []
): FinancialHealthScore {
  // 1. Savings Rate (0-20 points)
  let savingsScore = 0;
  if (summary.monthlyIncome > 0) {
    if (summary.savingsPercentage >= 20) {
      savingsScore = 20;
    } else if (summary.savingsPercentage > 0) {
      savingsScore = Math.round(4 + (summary.savingsPercentage / 20) * 15);
    } else {
      savingsScore = 0;
    }
  } else {
    savingsScore = 10;
  }

  // 2. Budget Management (0-20 points)
  const exceededCount = summary.budgetUsages.filter((b) => b.level === 'exceeded').length;
  const criticalCount = summary.budgetUsages.filter((b) => b.level === 'critical').length;
  let budgetScore = 20;
  if (summary.totalBudgetAllocated > 0) {
    if (summary.budgetUtilisationPercentage > 100) {
      budgetScore = Math.max(0, 12 - exceededCount * 4);
    } else if (exceededCount > 0) {
      budgetScore = Math.max(5, 15 - exceededCount * 3);
    } else if (criticalCount > 0) {
      budgetScore = Math.max(12, 18 - criticalCount * 2);
    } else {
      budgetScore = 20;
    }
  }

  // 3. Expense Control (0-20 points)
  const essentials = ['Housing', 'Bills & Utilities', 'Healthcare'];
  const essentialSpend = summary.categoryBreakdown
    .filter((c) => essentials.includes(c.category))
    .reduce((sum, c) => sum + c.amount, 0);
  const discretionarySpend = summary.totalExpenses - essentialSpend;
  const discretionaryRatio = summary.totalExpenses > 0 ? (discretionarySpend / summary.totalExpenses) * 100 : 0;
  let expenseControlScore = 20;
  if (discretionaryRatio <= 30) {
    expenseControlScore = 20;
  } else if (discretionaryRatio <= 50) {
    expenseControlScore = 16;
  } else if (discretionaryRatio <= 70) {
    expenseControlScore = 11;
  } else {
    expenseControlScore = Math.max(4, Math.round(20 - (discretionaryRatio - 30) * 0.3));
  }

  // 4. Spending Consistency (0-20 points)
  let consistencyScore = 18;
  if (summary.monthOverMonthChangePercent !== null) {
    const absChange = Math.abs(summary.monthOverMonthChangePercent);
    if (absChange <= 10) {
      consistencyScore = 20;
    } else if (absChange <= 25) {
      consistencyScore = 15;
    } else if (absChange <= 50) {
      consistencyScore = 10;
    } else {
      consistencyScore = 6;
    }
  }

  // 5. Emergency Savings Progress (0-20 points)
  const targetEmergencyFund = Math.max(10000, summary.totalExpenses * 3);
  const emergencyGoal = goals.find((g) => g.presetType === 'Emergency fund');
  const availableCushion = (emergencyGoal ? emergencyGoal.currentSavings : 0) + summary.totalSavings;
  const cushionRatio = targetEmergencyFund > 0 ? (availableCushion / targetEmergencyFund) * 100 : 0;
  let emergencyScore = 10;
  if (cushionRatio >= 100) {
    emergencyScore = 20;
  } else if (cushionRatio >= 50) {
    emergencyScore = 15;
  } else if (cushionRatio >= 25) {
    emergencyScore = 11;
  } else {
    emergencyScore = Math.max(4, Math.round((cushionRatio / 25) * 10));
  }

  const overallScore = Math.min(
    100,
    Math.max(0, savingsScore + budgetScore + expenseControlScore + consistencyScore + emergencyScore)
  );

  let grade: 'Excellent' | 'Good' | 'Fair' | 'Needs Attention' = 'Fair';
  if (overallScore >= 80) grade = 'Excellent';
  else if (overallScore >= 65) grade = 'Good';
  else if (overallScore >= 50) grade = 'Fair';
  else grade = 'Needs Attention';

  const components: HealthScoreComponent[] = [
    {
      id: 'savings',
      name: 'Savings Rate',
      score: savingsScore,
      maxScore: 20,
      status: savingsScore >= 16 ? 'Excellent' : savingsScore >= 12 ? 'Good' : savingsScore >= 8 ? 'Fair' : 'Needs Attention',
      explanation: `Current savings rate is ${summary.savingsPercentage}% of income (${formatINR(summary.totalSavings)} surplus).`,
      suggestion: summary.savingsPercentage >= 20 ? 'Maintain this disciplined 20%+ savings habit.' : `Aim to increase monthly savings by ${formatINR(Math.round(summary.monthlyIncome * 0.05))} to reach the 20% mark.`,
    },
    {
      id: 'budget',
      name: 'Budget Management',
      score: budgetScore,
      maxScore: 20,
      status: budgetScore >= 18 ? 'Excellent' : budgetScore >= 14 ? 'Good' : budgetScore >= 10 ? 'Fair' : 'Needs Attention',
      explanation: `${exceededCount === 0 ? 'All categories within allocated limits' : `${exceededCount} category budget(s) exceeded`} (${summary.budgetUtilisationPercentage}% total utilisation).`,
      suggestion: exceededCount > 0 ? 'Reallocate discretionary budget limits or defer purchases in exceeded categories.' : 'Keep monitoring alert thresholds as the month progresses.',
    },
    {
      id: 'expense_control',
      name: 'Expense Control',
      score: expenseControlScore,
      maxScore: 20,
      status: expenseControlScore >= 18 ? 'Excellent' : expenseControlScore >= 14 ? 'Good' : expenseControlScore >= 10 ? 'Fair' : 'Needs Attention',
      explanation: `Discretionary / flexible spending represents ${Math.round(discretionaryRatio)}% of total monthly expenses.`,
      suggestion: discretionaryRatio > 40 ? 'Review shopping and dining spending to direct 10% towards your savings goals.' : 'Healthy balance between fixed necessities and flexible spending.',
    },
    {
      id: 'consistency',
      name: 'Spending Consistency',
      score: consistencyScore,
      maxScore: 20,
      status: consistencyScore >= 18 ? 'Excellent' : consistencyScore >= 14 ? 'Good' : consistencyScore >= 10 ? 'Fair' : 'Needs Attention',
      explanation: summary.monthOverMonthChangePercent !== null ? `Month-over-month expenses shifted by ${summary.monthOverMonthChangePercent > 0 ? '+' : ''}${summary.monthOverMonthChangePercent}%.` : 'Baseline spending consistency active.',
      suggestion: Math.abs(summary.monthOverMonthChangePercent ?? 0) > 20 ? 'Smooth out large one-time expenses by planning contributions across multiple months.' : 'Predictable monthly spending patterns observed.',
    },
    {
      id: 'emergency',
      name: 'Emergency Buffer',
      score: emergencyScore,
      maxScore: 20,
      status: emergencyScore >= 18 ? 'Excellent' : emergencyScore >= 14 ? 'Good' : emergencyScore >= 10 ? 'Fair' : 'Needs Attention',
      explanation: `Liquid savings buffer covers approximately ${Math.round(cushionRatio)}% of the 3-month expense benchmark (${formatINR(targetEmergencyFund)}).`,
      suggestion: cushionRatio < 100 ? `Build an Emergency Fund goal to cover at least 3 months of essential living expenses.` : 'Strong financial buffer protecting against unexpected emergencies.',
    },
  ];

  return {
    overallScore,
    grade,
    summary: `Your educational financial profile scores ${overallScore}/100 (${grade}) for ${formatMonthLabel(summary.month)}.`,
    components,
    disclaimer: 'Educational indicator only. This is not a credit score, credit rating, or regulated financial advisory assessment.',
  };
}

// Google AI Studio Workflow: Verified Summary Payload and Formatted Text
export function generateAIStudioSummaryPayload(
  summary: FinancialSummary,
  healthScore?: FinancialHealthScore
) {
  return {
    application: 'MainlyMoney',
    exportedAt: new Date().toISOString(),
    month: summary.month,
    currency: 'INR (₹)',
    totals: {
      monthlyIncome: summary.monthlyIncome,
      totalExpenses: summary.totalExpenses,
      remainingBalance: summary.remainingBalance,
      savingsPercentage: summary.savingsPercentage,
      averageDailyExpense: summary.averageDailyExpense,
      daysElapsed: summary.daysElapsedInMonth,
    },
    budgetStatus: {
      totalBudgetAllocated: summary.totalBudgetAllocated,
      utilisationPercentage: summary.budgetUtilisationPercentage,
      alerts: summary.budgetUsages
        .filter((b) => b.level !== 'normal')
        .map((b) => ({
          category: b.category,
          limit: b.allocated,
          spent: b.spent,
          percentage: b.percentage,
          level: b.level,
        })),
    },
    topSpendingCategory: summary.highestSpendingCategory,
    categoryBreakdown: summary.categoryBreakdown,
    unusualIncreases: summary.unusualIncreases,
    educationalHealthScore: healthScore
      ? { score: healthScore.overallScore, grade: healthScore.grade }
      : undefined,
  };
}

export function generateAIStudioSummaryText(
  summary: FinancialSummary,
  healthScore?: FinancialHealthScore
): string {
  const monthName = formatMonthLabel(summary.month);
  const alerts = summary.budgetUsages.filter((b) => b.level !== 'normal');
  const alertStr =
    alerts.length > 0
      ? alerts
          .map(
            (a) =>
              `${a.category} (${a.percentage}%, spent ${formatINR(a.spent)}/${formatINR(a.allocated)})`
          )
          .join(', ')
      : 'None (all budgets healthy)';

  return `=== MAINLYMONEY VERIFIED FINANCIAL SUMMARY ===
Month: ${monthName}
Generated On: ${getTodayIso()}
Currency: INR (₹)

1. OVERALL TOTALS:
- Total Income: ${formatINR(summary.monthlyIncome)}
- Total Expenses: ${formatINR(summary.totalExpenses)}
- Net Balance: ${formatINR(summary.remainingBalance)}
- Savings Rate: ${summary.savingsPercentage}%
- Daily Average Spend: ${formatINR(summary.averageDailyExpense)}/day

2. BUDGET DISCIPLINE:
- Total Budget: ${formatINR(summary.totalBudgetAllocated)}
- Budget Utilisation: ${summary.budgetUtilisationPercentage}%
- Active Alerts: ${alertStr}

3. CATEGORY BREAKDOWN:
${summary.categoryBreakdown.map((c) => `- ${c.category}: ${formatINR(c.amount)} (${c.percentage}%)`).join('\n')}

4. EDUCATIONAL HEALTH SCORE:
${healthScore ? `- Score: ${healthScore.overallScore}/100 (${healthScore.grade})` : '- Not calculated'}

=== PROMPT FOR GOOGLE AI STUDIO / GEMINI ===
Act as MainlyMoney AI, an empathetic personal budgeting and wealth education coach for Indian users. Analyze this verified monthly financial summary. Provide 3 highly specific, encouraging, actionable money-saving and investing recommendations tailored strictly to these verified numbers. Do not invent ungrounded balances or recommend specific stocks/funds. Format with short paragraphs and bullet points under 200 words.`;
}
