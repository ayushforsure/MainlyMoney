import React, { useState } from 'react';
import { CloudUpload, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { getSupabaseClient } from '../services/supabase';
import { migrateLocalLedgerToCloud } from '../services/cloudStorage';
import { CategoryBudget, SavingsGoal, Transaction } from '../types/finance';

interface LocalStorageMigrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  localTransactions: Transaction[];
  localBudgets: CategoryBudget[];
  localGoals: SavingsGoal[];
  onMigrationComplete: () => void;
}

export function LocalStorageMigrationModal({
  isOpen,
  onClose,
  userId,
  localTransactions,
  localBudgets,
  localGoals,
  onMigrationComplete,
}: LocalStorageMigrationModalProps) {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleMigrate = async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = await getSupabaseClient();
      if (!supabase) {
        throw new Error('Supabase client not connected.');
      }

      await migrateLocalLedgerToCloud(
        supabase,
        userId,
        localTransactions,
        localBudgets,
        localGoals
      );

      // Record migration flag in localStorage for this user
      localStorage.setItem(`mainlymoney_migrated_${userId}`, 'true');
      setSuccess(true);
      setTimeout(() => {
        onMigrationComplete();
        onClose();
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Migration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSkip = () => {
    localStorage.setItem(`mainlymoney_migrated_${userId}`, 'true');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="migration-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl relative">
        <button
          type="button"
          onClick={handleSkip}
          aria-label="Close dialog"
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            {success ? <CheckCircle2 className="w-5 h-5" /> : <CloudUpload className="w-5 h-5" />}
          </div>
          <div>
            <h3 id="migration-dialog-title" className="font-display font-bold text-lg text-slate-900">
              {success ? 'Migration Complete!' : 'Migrate Local Data to Cloud'}
            </h3>
            <p className="text-xs text-slate-500">Securely sync your existing financial records</p>
          </div>
        </div>

        {success ? (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center space-y-1">
            <p className="text-sm font-semibold text-emerald-800">Your data is now saved in the cloud!</p>
            <p className="text-xs text-emerald-600">Your dashboard is refreshing with your synced ledger...</p>
          </div>
        ) : (
          <>
            <p className="text-xs text-slate-600 leading-relaxed">
              We detected existing local financial records on your device. Would you like to copy them into your private Supabase cloud account?
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between items-center text-slate-700">
                <span>Transactions found:</span>
                <span className="font-semibold font-mono text-slate-900">{localTransactions.length}</span>
              </div>
              <div className="flex justify-between items-center text-slate-700">
                <span>Category budgets:</span>
                <span className="font-semibold font-mono text-slate-900">{localBudgets.length}</span>
              </div>
              <div className="flex justify-between items-center text-slate-700">
                <span>Savings goals:</span>
                <span className="font-semibold font-mono text-slate-900">{localGoals.length}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Protected by Row Level Security (RLS) — accessible only to your account.</span>
            </div>

            {error && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 rounded-lg">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleSkip}
                disabled={loading}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Start Fresh (Skip)
              </button>
              <button
                type="button"
                onClick={() => void handleMigrate()}
                disabled={loading}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {loading ? 'Migrating...' : 'Sync to Cloud Account'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

