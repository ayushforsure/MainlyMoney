import {
  DEMO_BUDGETS,
  DEMO_GOALS,
  DEMO_PREFERENCES,
  DEMO_TRANSACTIONS,
} from '../data/demoData';
import {
  CategoryBudget,
  ChatMessage,
  ImportedAIRecommendation,
  SavingsGoal,
  Transaction,
  UserPreferences,
} from '../types/finance';

const KEYS = {
  transactions: 'mainlymoney_transactions_v1',
  budgets: 'mainlymoney_budgets_v1',
  goals: 'mainlymoney_goals_v1',
  preferences: 'mainlymoney_preferences_v1',
  chat: 'mainlymoney_chat_v1',
  importedRecommendations: 'mainlymoney_imported_recommendations_v1',
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function loadTransactions(): Transaction[] {
  return safeRead<Transaction[]>(KEYS.transactions, DEMO_TRANSACTIONS);
}

export function saveTransactions(txs: Transaction[]): void {
  safeWrite(KEYS.transactions, txs);
}

export function loadBudgets(): CategoryBudget[] {
  return safeRead<CategoryBudget[]>(KEYS.budgets, DEMO_BUDGETS);
}

export function saveBudgets(budgets: CategoryBudget[]): void {
  safeWrite(KEYS.budgets, budgets);
}

export function loadGoals(): SavingsGoal[] {
  return safeRead<SavingsGoal[]>(KEYS.goals, DEMO_GOALS);
}

export function saveGoals(goals: SavingsGoal[]): void {
  safeWrite(KEYS.goals, goals);
}

export function loadPreferences(): UserPreferences {
  return safeRead<UserPreferences>(KEYS.preferences, DEMO_PREFERENCES);
}

export function savePreferences(prefs: UserPreferences): void {
  safeWrite(KEYS.preferences, prefs);
}

export function loadChatHistory(): ChatMessage[] {
  return safeRead<ChatMessage[]>(KEYS.chat, []);
}

export function saveChatHistory(messages: ChatMessage[]): void {
  safeWrite(KEYS.chat, messages.slice(-30));
}

export function loadImportedRecommendations(): ImportedAIRecommendation[] {
  return safeRead<ImportedAIRecommendation[]>(KEYS.importedRecommendations, []);
}

export function saveImportedRecommendations(recs: ImportedAIRecommendation[]): void {
  safeWrite(KEYS.importedRecommendations, recs);
}

export function resetAllDemoData(): {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  goals: SavingsGoal[];
  preferences: UserPreferences;
  chat: ChatMessage[];
} {
  saveTransactions(DEMO_TRANSACTIONS);
  saveBudgets(DEMO_BUDGETS);
  saveGoals(DEMO_GOALS);
  savePreferences(DEMO_PREFERENCES);
  saveChatHistory([]);
  return {
    transactions: DEMO_TRANSACTIONS,
    budgets: DEMO_BUDGETS,
    goals: DEMO_GOALS,
    preferences: DEMO_PREFERENCES,
    chat: [],
  };
}
