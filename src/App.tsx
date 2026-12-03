/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { LayoutShell } from './components/LayoutShell';
import { DashboardView } from './components/DashboardView';
import { TransactionsView } from './components/TransactionsView';
import { BudgetsView } from './components/BudgetsView';
import { SmartInsightsView } from './components/SmartInsightsView';
import { AIAssistantView } from './components/AIAssistantView';
import { GrowYourMoneyView } from './components/GrowYourMoneyView';
import { SavingsGoalsView } from './components/SavingsGoalsView';
import { InflationTrackerView } from './components/InflationTrackerView';
import { MoneyUpdatesView } from './components/MoneyUpdatesView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AuthModal } from './components/AuthModal';
import { LocalStorageMigrationModal } from './components/LocalStorageMigrationModal';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { getSupabaseClient } from './services/supabase';
import {
  deleteUserGoalFromCloud,
  deleteUserTransactionFromCloud,
  fetchUserBudgets,
  fetchUserGoals,
  fetchUserPreferences,
  fetchUserTransactions,
  saveUserBudgetToCloud,
  saveUserGoalToCloud,
  saveUserPreferencesToCloud,
  saveUserTransactionToCloud,
} from './services/cloudStorage';
import {
  CategoryBudget,
  ChatMessage,
  ExpenseCategory,
  NavSection,
  SavingsGoal,
  Transaction,
  UserPreferences,
} from './types/finance';
import {
  loadBudgets,
  loadChatHistory,
  loadGoals,
  loadPreferences,
  loadTransactions,
  resetAllDemoData,
  saveBudgets,
  saveChatHistory,
  saveGoals,
  savePreferences,
  saveTransactions,
} from './services/storage';
import {
  computeMonthlySummary,
  computeMonthlyTrends,
  getAvailableMonths,
  getTodayIso,
} from './utils/finance';

function MainlyMoneyApp() {
  const { user, profile, isApproved, isAdmin } = useAuth();

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [transactions, setTransactions] = useState<Transaction[]>(() => loadTransactions());
  const [budgets, setBudgets] = useState<CategoryBudget[]>(() => loadBudgets());
  const [goals, setGoals] = useState<SavingsGoal[]>(() => loadGoals());
  const [preferences, setPreferences] = useState<UserPreferences>(() => loadPreferences());
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => loadChatHistory());

  const [showResetModal, setShowResetModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showMigrationModal, setShowMigrationModal] = useState(false);

  // Sync to localStorage as client-side backup
  useEffect(() => {
    saveTransactions(transactions);
  }, [transactions]);

  useEffect(() => {
    saveBudgets(budgets);
  }, [budgets]);

  useEffect(() => {
    saveGoals(goals);
  }, [goals]);

  useEffect(() => {
    savePreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    saveChatHistory(chatMessages);
  }, [chatMessages]);

  // Synchronize with Supabase Cloud when user is authenticated & approved
  useEffect(() => {
    const userId = user?.id;
    if (!userId || !isApproved) return;
    let isCurrent = true;

    async function syncCloudData(uid: string) {
      const supabase = await getSupabaseClient();
      if (!supabase || !isCurrent) return;

      try {
        const [cloudTxs, cloudBudgets, cloudGoals, cloudPrefs] = await Promise.all([
          fetchUserTransactions(supabase, uid),
          fetchUserBudgets(supabase, uid),
          fetchUserGoals(supabase, uid),
          fetchUserPreferences(supabase, uid),
        ]);

        if (!isCurrent) return;

        if (cloudTxs.length > 0 || cloudBudgets.length > 0 || cloudGoals.length > 0) {
          setTransactions(cloudTxs);
          if (cloudBudgets.length > 0) setBudgets(cloudBudgets);
          if (cloudGoals.length > 0) setGoals(cloudGoals);
          if (cloudPrefs?.selectedMonth) {
            setPreferences((prev) => ({
              ...prev,
              selectedMonth: cloudPrefs.selectedMonth || prev.selectedMonth,
              defaultInflationRate: cloudPrefs.defaultInflationRate ?? prev.defaultInflationRate,
              voiceAutoSpeak: cloudPrefs.voiceAutoSpeak ?? prev.voiceAutoSpeak,
            }));
          }
        } else {
          // Cloud is empty. Check if user has local records to migrate
          const isMigrated = localStorage.getItem(`mainlymoney_migrated_${uid}`);
          if (!isMigrated && transactions.length > 0) {
            setShowMigrationModal(true);
          }
        }
      } catch {
        // Continue with local storage on error
      }
    }

    void syncCloudData(userId);
    return () => {
      isCurrent = false;
    };
  }, [user?.id, isApproved]);

  // Restrict admin section if non-admin
  useEffect(() => {
    if (activeSection === 'admin' && !isAdmin) {
      setActiveSection('dashboard');
    }
  }, [activeSection, isAdmin]);

  const availableMonths = useMemo(
    () => getAvailableMonths(transactions, preferences.selectedMonth),
    [transactions, preferences.selectedMonth]
  );

  const summary = useMemo(
    () =>
      computeMonthlySummary(
        transactions,
        budgets,
        preferences.selectedMonth,
        getTodayIso()
      ),
    [transactions, budgets, preferences.selectedMonth]
  );

  const trends = useMemo(() => computeMonthlyTrends(transactions, 6), [transactions]);

  const recentMonthTransactions = useMemo(
    () =>
      transactions
        .filter((t) => t.date.startsWith(preferences.selectedMonth))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [transactions, preferences.selectedMonth]
  );

  const handleAddTransaction = (tx: Omit<Transaction, 'id'>) => {
    const newTx: Transaction = {
      ...tx,
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      isDemo: false,
    };
    setTransactions((prev) => [newTx, ...prev]);

    const txMonth = newTx.date.slice(0, 7);
    if (txMonth && txMonth !== preferences.selectedMonth) {
      setPreferences((prev) => ({ ...prev, selectedMonth: txMonth }));
    }

    if (user && isApproved) {
      void (async () => {
        const supabase = await getSupabaseClient();
        if (supabase) {
          await saveUserTransactionToCloud(supabase, user.id, newTx);
        }
      })();
    }
  };

  const handleUpdateTransaction = (updated: Transaction) => {
    setTransactions((prev) =>
      prev.map((tx) => (tx.id === updated.id ? { ...updated, isDemo: false } : tx))
    );

    if (user && isApproved) {
      void (async () => {
        const supabase = await getSupabaseClient();
        if (supabase) {
          await saveUserTransactionToCloud(supabase, user.id, { ...updated, isDemo: false });
        }
      })();
    }
  };

  const handleDeleteTransaction = (id: string) => {
    setTransactions((prev) => prev.filter((tx) => tx.id !== id));

    if (user && isApproved) {
      void (async () => {
        const supabase = await getSupabaseClient();
        if (supabase) {
          await deleteUserTransactionFromCloud(supabase, user.id, id);
        }
      })();
    }
  };

  const handleUpdateBudget = (category: ExpenseCategory, limit: number) => {
    setBudgets((prev) =>
      prev.map((b) => (b.category === category ? { ...b, limit } : b))
    );

    if (user && isApproved) {
      void (async () => {
        const supabase = await getSupabaseClient();
        if (supabase) {
          await saveUserBudgetToCloud(supabase, user.id, category, limit);
        }
      })();
    }
  };

  const handleAddGoal = (goal: Omit<SavingsGoal, 'id' | 'createdAt'>) => {
    const newGoal: SavingsGoal = {
      ...goal,
      id: `goal-${Date.now()}`,
      createdAt: getTodayIso(),
      isDemo: false,
    };
    setGoals((prev) => [newGoal, ...prev]);

    if (user && isApproved) {
      void (async () => {
        const supabase = await getSupabaseClient();
        if (supabase) {
          await saveUserGoalToCloud(supabase, user.id, newGoal);
        }
      })();
    }
  };

  const handleUpdateGoalSavings = (id: string, nextSavings: number) => {
    let updatedGoal: SavingsGoal | undefined;
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id === id) {
          updatedGoal = { ...g, currentSavings: nextSavings, isDemo: false };
          return updatedGoal;
        }
        return g;
      })
    );

    if (user && isApproved && updatedGoal) {
      void (async () => {
        const supabase = await getSupabaseClient();
        if (supabase && updatedGoal) {
          await saveUserGoalToCloud(supabase, user.id, updatedGoal);
        }
      })();
    }
  };

  const handleDeleteGoal = (id: string) => {
    setGoals((prev) => prev.filter((g) => g.id !== id));

    if (user && isApproved) {
      void (async () => {
        const supabase = await getSupabaseClient();
        if (supabase) {
          await deleteUserGoalFromCloud(supabase, user.id, id);
        }
      })();
    }
  };

  const handleConfirmResetDemo = () => {
    const reset = resetAllDemoData();
    setTransactions(reset.transactions);
    setBudgets(reset.budgets);
    setGoals(reset.goals);
    setPreferences(reset.preferences);
    setChatMessages(reset.chat);
    setShowResetModal(false);
  };

  const hasDemoItems =
    transactions.some((t) => t.isDemo) || goals.some((g) => g.isDemo);

  return (
    <>
      <LayoutShell
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        selectedMonth={preferences.selectedMonth}
        availableMonths={availableMonths}
        onChangeMonth={(month) => {
          setPreferences((prev) => {
            const next = { ...prev, selectedMonth: month };
            if (user && isApproved) {
              void (async () => {
                const supabase = await getSupabaseClient();
                if (supabase) await saveUserPreferencesToCloud(supabase, user.id, next);
              })();
            }
            return next;
          });
        }}
        isDemoDataActive={hasDemoItems}
        onQuickAddTransaction={() => setActiveSection('transactions')}
        onRequestResetDemo={() => setShowResetModal(true)}
        onOpenAuthModal={() => setShowAuthModal(true)}
      >
        {activeSection === 'dashboard' && (
          <DashboardView
            summary={summary}
            trends={trends}
            recentTransactions={recentMonthTransactions}
            onNavigate={setActiveSection}
          />
        )}

        {activeSection === 'transactions' && (
          <TransactionsView
            transactions={transactions}
            selectedMonth={preferences.selectedMonth}
            onAddTransaction={handleAddTransaction}
            onUpdateTransaction={handleUpdateTransaction}
            onDeleteTransaction={handleDeleteTransaction}
          />
        )}

        {activeSection === 'budgets' && (
          <BudgetsView
            summary={summary}
            budgets={budgets}
            onUpdateBudget={handleUpdateBudget}
          />
        )}

        {activeSection === 'insights' && (
          <SmartInsightsView
            summary={summary}
            goals={goals}
            transactions={recentMonthTransactions}
          />
        )}

        {activeSection === 'assistant' && (
          <AIAssistantView
            summary={summary}
            messages={chatMessages}
            transactions={recentMonthTransactions}
            onUpdateMessages={setChatMessages}
            onAddTransaction={handleAddTransaction}
            voiceAutoSpeak={preferences.voiceAutoSpeak}
            onToggleVoiceAutoSpeak={() =>
              setPreferences((prev) => {
                const next = { ...prev, voiceAutoSpeak: !prev.voiceAutoSpeak };
                if (user && isApproved) {
                  void (async () => {
                    const supabase = await getSupabaseClient();
                    if (supabase) await saveUserPreferencesToCloud(supabase, user.id, next);
                  })();
                }
                return next;
              })
            }
          />
        )}

        {activeSection === 'grow' && <GrowYourMoneyView />}

        {activeSection === 'goals' && (
          <SavingsGoalsView
            goals={goals}
            monthlySavingsSurplus={summary.totalSavings}
            onAddGoal={handleAddGoal}
            onUpdateGoalSavings={handleUpdateGoalSavings}
            onDeleteGoal={handleDeleteGoal}
          />
        )}

        {activeSection === 'inflation' && (
          <InflationTrackerView
            defaultInflationRate={preferences.defaultInflationRate}
          />
        )}

        {activeSection === 'updates' && <MoneyUpdatesView />}

        {activeSection === 'admin' && isAdmin && <AdminDashboardView />}
      </LayoutShell>

      {/* Accessible Reset Confirmation Modal */}
      {showResetModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h2
              id="reset-dialog-title"
              className="font-display font-bold text-lg text-slate-900"
            >
              Reset Demo Data?
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              This will restore the original sample transactions, category budgets, and savings goals in localStorage, replacing any edits you made.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResetDemo}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Reset to Demo Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Authentication & User Approval Modal */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
      />

      {/* LocalStorage to Supabase Migration Prompt */}
      {user && isApproved && (
        <LocalStorageMigrationModal
          isOpen={showMigrationModal}
          onClose={() => setShowMigrationModal(false)}
          userId={user.id}
          localTransactions={transactions}
          localBudgets={budgets}
          localGoals={goals}
          onMigrationComplete={() => {
            // Re-fetch cloud data
            void (async () => {
              const supabase = await getSupabaseClient();
              if (supabase) {
                const cloudTxs = await fetchUserTransactions(supabase, user.id);
                setTransactions(cloudTxs);
              }
            })();
          }}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainlyMoneyApp />
    </AuthProvider>
  );
}
