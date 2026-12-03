import { SupabaseClient } from '@supabase/supabase-js';
import {
  CategoryBudget,
  ExpenseCategory,
  SavingsGoal,
  Transaction,
  UserPreferences,
} from '../types/finance';

export async function fetchUserTransactions(
  supabase: SupabaseClient,
  userId: string
): Promise<Transaction[]> {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('user_id', userId)
    .order('date', { ascending: false });

  if (error || !data) return [];

  return data.map((t) => ({
    id: t.id,
    type: t.type,
    amount: Number(t.amount),
    category: t.category,
    description: t.description,
    date: t.date,
    isDemo: t.is_demo,
  }));
}

export async function saveUserTransactionToCloud(
  supabase: SupabaseClient,
  userId: string,
  tx: Transaction
): Promise<boolean> {
  const { error } = await supabase.from('transactions').upsert({
    id: tx.id.startsWith('tx-') ? undefined : tx.id,
    user_id: userId,
    type: tx.type,
    amount: tx.amount,
    category: tx.category,
    description: tx.description,
    date: tx.date,
    is_demo: Boolean(tx.isDemo),
    updated_at: new Date().toISOString(),
  });
  return !error;
}

export async function deleteUserTransactionFromCloud(
  supabase: SupabaseClient,
  userId: string,
  transactionId: string
): Promise<boolean> {
  const { error } = await supabase
    .from('transactions')
    .delete()
    .eq('user_id', userId)
    .eq('id', transactionId);
  return !error;
}

export async function fetchUserBudgets(
  supabase: SupabaseClient,
  userId: string
): Promise<CategoryBudget[]> {
  const { data, error } = await supabase
    .from('budgets')
    .select('*')
    .eq('user_id', userId);

  if (error || !data) return [];

  return data.map((b) => ({
    category: b.category as ExpenseCategory,
    limit: Number(b.limit_amount),
  }));
}

export async function saveUserBudgetToCloud(
  supabase: SupabaseClient,
  userId: string,
  category: ExpenseCategory,
  limit: number
): Promise<boolean> {
  const { error } = await supabase.from('budgets').upsert(
    {
      user_id: userId,
      category,
      limit_amount: limit,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id, category' }
  );
  return !error;
}

export async function fetchUserGoals(
  supabase: SupabaseClient,
  userId: string
): Promise<SavingsGoal[]> {
  const { data, error } = await supabase
    .from('savings_goals')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  return data.map((g) => ({
    id: g.id,
    name: g.name,
    presetType: g.preset_type,
    targetAmount: Number(g.target_amount),
    currentSavings: Number(g.current_savings),
    monthlyContribution: Number(g.monthly_contribution),
    targetDate: g.target_date || undefined,
    createdAt: g.created_at,
    isDemo: g.is_demo,
  }));
}

export async function saveUserGoalToCloud(
  supabase: SupabaseClient,
  userId: string,
  goal: SavingsGoal
): Promise<boolean> {
  const { error } = await supabase.from('savings_goals').upsert({
    id: goal.id.startsWith('goal-') ? undefined : goal.id,
    user_id: userId,
    name: goal.name,
    preset_type: goal.presetType,
    target_amount: goal.targetAmount,
    current_savings: goal.currentSavings,
    monthly_contribution: goal.monthlyContribution,
    target_date: goal.targetDate || null,
    is_demo: Boolean(goal.isDemo),
    updated_at: new Date().toISOString(),
  });
  return !error;
}

export async function deleteUserGoalFromCloud(
  supabase: SupabaseClient,
  userId: string,
  goalId: string
): Promise<boolean> {
  const { error } = await supabase
    .from('savings_goals')
    .delete()
    .eq('user_id', userId)
    .eq('id', goalId);
  return !error;
}

export async function fetchUserPreferences(
  supabase: SupabaseClient,
  userId: string
): Promise<Partial<UserPreferences> | null> {
  const { data, error } = await supabase
    .from('user_preferences')
    .select('*')
    .eq('user_id', userId)
    .single();

  if (error || !data) return null;

  return {
    selectedMonth: data.selected_month,
    defaultInflationRate: Number(data.default_inflation_rate),
    voiceAutoSpeak: Boolean(data.voice_auto_speak),
  };
}

export async function saveUserPreferencesToCloud(
  supabase: SupabaseClient,
  userId: string,
  prefs: UserPreferences
): Promise<boolean> {
  const { error } = await supabase.from('user_preferences').upsert(
    {
      user_id: userId,
      selected_month: prefs.selectedMonth,
      default_inflation_rate: prefs.defaultInflationRate,
      voice_auto_speak: prefs.voiceAutoSpeak,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  return !error;
}

export async function migrateLocalLedgerToCloud(
  supabase: SupabaseClient,
  userId: string,
  localTransactions: Transaction[],
  localBudgets: CategoryBudget[],
  localGoals: SavingsGoal[]
): Promise<{ success: boolean; migratedTx: number; migratedGoals: number; migratedBudgets: number }> {
  let migratedTx = 0;
  let migratedGoals = 0;
  let migratedBudgets = 0;

  // 1. Migrate transactions (excluding pure demo entries if user wants clean import)
  if (localTransactions.length > 0) {
    const rows = localTransactions.map((t) => ({
      user_id: userId,
      type: t.type,
      amount: t.amount,
      category: t.category,
      description: t.description,
      date: t.date,
      is_demo: Boolean(t.isDemo),
    }));

    const { data } = await supabase.from('transactions').insert(rows).select('id');
    if (data) migratedTx = data.length;
  }

  // 2. Migrate budgets
  if (localBudgets.length > 0) {
    const bRows = localBudgets.map((b) => ({
      user_id: userId,
      category: b.category,
      limit_amount: b.limit,
    }));
    const { data } = await supabase
      .from('budgets')
      .upsert(bRows, { onConflict: 'user_id, category' })
      .select('id');
    if (data) migratedBudgets = data.length;
  }

  // 3. Migrate goals
  if (localGoals.length > 0) {
    const gRows = localGoals.map((g) => ({
      user_id: userId,
      name: g.name,
      preset_type: g.presetType,
      target_amount: g.targetAmount,
      current_savings: g.currentSavings,
      monthly_contribution: g.monthlyContribution,
      target_date: g.targetDate || null,
      is_demo: Boolean(g.isDemo),
    }));
    const { data } = await supabase.from('savings_goals').insert(gRows).select('id');
    if (data) migratedGoals = data.length;
  }

  return {
    success: true,
    migratedTx,
    migratedBudgets,
    migratedGoals,
  };
}

