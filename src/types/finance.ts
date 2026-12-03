export type NavSection =
  | 'dashboard'
  | 'transactions'
  | 'budgets'
  | 'insights'
  | 'assistant'
  | 'grow'
  | 'goals'
  | 'inflation'
  | 'updates'
  | 'admin';

export const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Shopping',
  'Transportation',
  'Education',
  'Entertainment',
  'Healthcare',
  'Housing',
  'Bills & Utilities',
  'Travel',
  'Other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Allowance',
  'Dividend & Interest',
  'Other',
] as const;

export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];

export type TransactionType = 'expense' | 'income';

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  date: string; // YYYY-MM-DD
  isDemo?: boolean;
}

export interface CategoryBudget {
  category: ExpenseCategory;
  limit: number;
}

export interface SavingsGoal {
  id: string;
  name: string;
  presetType: 'Smartphone' | 'Laptop' | 'Vacation' | 'Emergency fund' | 'Education' | 'Personal purchases' | 'Custom';
  targetAmount: number;
  currentSavings: number;
  monthlyContribution: number;
  targetDate?: string; // YYYY-MM-DD or YYYY-MM
  createdAt: string;
  isDemo?: boolean;
}

export interface GoalProgress {
  progressPercent: number;
  remainingAmount: number;
  monthsToComplete: number | null;
  estimatedCompletionDate: string;
  targetDate?: string;
  requiredMonthlyContribution?: number | null;
}

export interface HealthScoreComponent {
  id: 'savings' | 'budget' | 'expense_control' | 'consistency' | 'emergency';
  name: string;
  score: number; // 0 to 20
  maxScore: 20;
  status: 'Excellent' | 'Good' | 'Fair' | 'Needs Attention';
  explanation: string;
  suggestion: string;
}

export interface FinancialHealthScore {
  overallScore: number; // 0 to 100
  grade: 'Excellent' | 'Good' | 'Fair' | 'Needs Attention';
  summary: string;
  components: HealthScoreComponent[];
  disclaimer: string;
}

export interface ImportedAIRecommendation {
  id: string;
  month: string;
  source: 'google_ai_studio_import' | 'manual_import';
  headline: string;
  narrative: string;
  actionSteps: string[];
  importedAt: string;
}

export type UserRole = 'user' | 'admin';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
}

export interface SystemSettings {
  geminiKillSwitch: boolean;
  bolnaKillSwitch: boolean;
  globalAiKillSwitch: boolean;
  dailyUserGeminiLimit: number;
  monthlyUserGeminiLimit: number;
  dailyGlobalSpendCapUsd: number;
  monthlyGlobalSpendCapUsd: number;
  dailyUserVoiceMinutes: number;
}

export interface UserPreferences {
  userName: string;
  selectedMonth: string; // YYYY-MM
  isDemoDataActive: boolean;
  defaultInflationRate: number;
  voiceAutoSpeak: boolean;
}

export interface ExtractedTransactionDraft {
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  date: string;
  confidence: 'high' | 'medium' | 'low';
  source: 'gemini' | 'local';
  error?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  source?: 'gemini' | 'local';
  error?: string;
}

export type BudgetAlertLevel = 'normal' | 'warning' | 'critical' | 'exceeded';

export interface BudgetUsage {
  category: ExpenseCategory;
  allocated: number;
  spent: number;
  remaining: number;
  percentage: number;
  level: BudgetAlertLevel;
  recommendation: string;
}

export interface CategoryBreakdownItem {
  category: string;
  amount: number;
  percentage: number;
}

export interface MonthlyTrendPoint {
  month: string;
  label: string;
  income: number;
  expenses: number;
  savings: number;
}

export interface UnusualSpendItem {
  category: string;
  currentSpent: number;
  previousSpent: number;
  changePercent: number;
  deltaAmount: number;
}

export interface FinancialSummary {
  month: string;
  monthlyIncome: number;
  totalExpenses: number;
  remainingBalance: number;
  totalSavings: number;
  savingsPercentage: number;
  totalBudgetAllocated: number;
  budgetUtilisationPercentage: number;
  averageDailyExpense: number;
  daysElapsedInMonth: number;
  highestSpendingCategory: CategoryBreakdownItem | null;
  categoryBreakdown: CategoryBreakdownItem[];
  budgetUsages: BudgetUsage[];
  previousMonthExpenses: number;
  monthOverMonthChangePercent: number | null;
  unusualIncreases: UnusualSpendItem[];
  transactionCount: number;
}

export type UpdateCategory =
  | 'Banking'
  | 'Inflation'
  | 'Fixed Deposits'
  | 'Mutual Funds'
  | 'Financial Education'
  | 'Savings Tips';

export interface MoneyUpdateArticle {
  id: string;
  title: string;
  category: UpdateCategory;
  contentType: 'Educational Guide' | 'Sample Update' | 'Concept Explainer';
  summary: string;
  body: string[];
  keyTakeaway: string;
  readTime: string;
  labelDate: string;
}

export interface AffordableItem {
  id: string;
  title: string;
  category: 'Electronics' | 'Travel' | 'Education' | 'Personal purchases';
  estimatedPrice: number;
  note: string;
}
