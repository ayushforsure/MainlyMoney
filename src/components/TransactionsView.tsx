import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Edit3,
  Mic,
  MicOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  ExtractedTransactionDraft,
  INCOME_CATEGORIES,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  downloadTransactionsCSV,
  formatINR,
  formatMonthLabel,
  getTodayIso,
  isDuplicateTransaction,
} from '../utils/finance';
import { categorizeWithAI } from '../services/aiClient';
import { browserVoiceAdapter } from '../utils/voiceAdapter';

interface TransactionsViewProps {
  transactions: Transaction[];
  selectedMonth: string;
  onAddTransaction: (tx: Omit<Transaction, 'id'>) => void;
  onUpdateTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
}

export function TransactionsView({
  transactions,
  selectedMonth,
  onAddTransaction,
  onUpdateTransaction,
  onDeleteTransaction,
}: TransactionsViewProps) {
  const todayIso = getTodayIso();
  const defaultDate =
    selectedMonth === todayIso.slice(0, 7) ? todayIso : `${selectedMonth}-01`;

  // Smart Natural Language + Voice Input state
  const [smartText, setSmartText] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ExtractedTransactionDraft | null>(null);
  const [isListening, setIsListening] = useState(false);

  // Manual Entry / Edit form state
  const [showManualForm, setShowManualForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formType, setFormType] = useState<TransactionType>('expense');
  const [formAmount, setFormAmount] = useState('');
  const [formCategory, setFormCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [formDescription, setFormDescription] = useState('');
  const [formDate, setFormDate] = useState(defaultDate);
  const [formError, setFormError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [monthScope, setMonthScope] = useState<'selected' | 'all'>('selected');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Duplicate transaction confirmation
  const [duplicateCandidate, setDuplicateCandidate] = useState<Omit<Transaction, 'id'> | null>(null);
  const [duplicateAction, setDuplicateAction] = useState<(() => void) | null>(null);

  const handleExtract = async (inputOverride?: string) => {
    const text = (inputOverride ?? smartText).trim();
    if (!text) {
      setExtractError('Enter or speak a sentence like "I spent ₹350 on lunch."');
      return;
    }
    setExtractError(null);
    setIsExtracting(true);
    const result = await categorizeWithAI(text, todayIso);
    setIsExtracting(false);
    if (!result) {
      setExtractError('Could not detect an amount. Try e.g. "I spent ₹350 on lunch" or use Manual Entry.');
      return;
    }
    setDraft(result);
  };

  const handleConfirmDraft = () => {
    if (!draft || draft.amount <= 0) return;
    const cand: Omit<Transaction, 'id'> = {
      type: draft.type,
      amount: Number(draft.amount),
      category: draft.category,
      description: draft.description.trim() || draft.category,
      date: draft.date,
    };
    if (isDuplicateTransaction(transactions, cand)) {
      setDuplicateCandidate(cand);
      setDuplicateAction(() => () => {
        onAddTransaction(cand);
        setDraft(null);
        setSmartText('');
        setDuplicateCandidate(null);
      });
      return;
    }
    onAddTransaction(cand);
    setDraft(null);
    setSmartText('');
  };

  const handleStartVoice = () => {
    if (isListening) return;
    setExtractError(null);
    setIsListening(true);
    browserVoiceAdapter.startListening({
      onTranscript: (text, isFinal) => {
        setSmartText(text);
        if (isFinal) {
          void handleExtract(text);
        }
      },
      onError: (msg) => {
        setExtractError(msg);
      },
      onEnd: () => {
        setIsListening(false);
      },
    });
  };

  const openAddManual = () => {
    setEditingId(null);
    setFormType('expense');
    setFormAmount('');
    setFormCategory(EXPENSE_CATEGORIES[0]);
    setFormDescription('');
    setFormDate(defaultDate);
    setFormError(null);
    setShowManualForm(true);
  };

  const openEdit = (tx: Transaction) => {
    setEditingId(tx.id);
    setFormType(tx.type);
    setFormAmount(String(tx.amount));
    setFormCategory(tx.category);
    setFormDescription(tx.description);
    setFormDate(tx.date);
    setFormError(null);
    setShowManualForm(true);
  };

  const handleTypeSwitch = (nextType: TransactionType) => {
    setFormType(nextType);
    if (nextType === 'expense') {
      setFormCategory(EXPENSE_CATEGORIES[0]);
    } else {
      setFormCategory(INCOME_CATEGORIES[0]);
    }
  };

  const handleSubmitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(formAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Please enter a valid amount greater than ₹0.');
      return;
    }
    if (!formDescription.trim()) {
      setFormError('Please enter a short description.');
      return;
    }
    if (!formDate) {
      setFormError('Please select a transaction date.');
      return;
    }

    const cand: Omit<Transaction, 'id'> = {
      type: formType,
      amount: Math.round(numericAmount),
      category: formCategory,
      description: formDescription.trim(),
      date: formDate,
    };

    if (!editingId && isDuplicateTransaction(transactions, cand)) {
      setDuplicateCandidate(cand);
      setDuplicateAction(() => () => {
        onAddTransaction(cand);
        setShowManualForm(false);
        setEditingId(null);
        setDuplicateCandidate(null);
      });
      return;
    }

    if (editingId) {
      onUpdateTransaction({
        id: editingId,
        ...cand,
      });
    } else {
      onAddTransaction(cand);
    }
    setShowManualForm(false);
    setEditingId(null);
  };

  const filteredTransactions = useMemo(() => {
    return transactions
      .filter((tx) => {
        if (monthScope === 'selected' && !tx.date.startsWith(selectedMonth)) {
          return false;
        }
        if (startDate && tx.date < startDate) {
          return false;
        }
        if (endDate && tx.date > endDate) {
          return false;
        }
        if (typeFilter !== 'all' && tx.type !== typeFilter) {
          return false;
        }
        if (categoryFilter !== 'all' && tx.category !== categoryFilter) {
          return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          return (
            tx.description.toLowerCase().includes(q) ||
            tx.category.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    transactions,
    monthScope,
    selectedMonth,
    startDate,
    endDate,
    typeFilter,
    categoryFilter,
    searchQuery,
  ]);

  const allCategoryOptions = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

  return (
    <div className="space-y-6">
      {/* AI Quick Expense & Voice Extractor */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              Smart AI Expense Categorisation
            </h2>
            <p className="text-xs text-slate-500">
              Type or speak naturally (e.g., “I spent ₹350 on lunch.”) and confirm before saving.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddManual}
            className="px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Manual Entry</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleExtract();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <label htmlFor="smart-tx-input" className="sr-only">
              Describe an expense or income
            </label>
            <input
              id="smart-tx-input"
              type="text"
              value={smartText}
              onChange={(e) => setSmartText(e.target.value)}
              placeholder='Try: "I spent ₹350 on lunch." or "Paid 1200 for electricity bill"'
              className="w-full h-11 pl-4 pr-12 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="button"
              onClick={handleStartVoice}
              aria-label={isListening ? 'Listening for transaction' : 'Speak transaction'}
              title={
                browserVoiceAdapter.isAvailable()
                  ? 'Speak transaction'
                  : 'Voice recognition unavailable in this browser'
              }
              className={`absolute right-2 top-1.5 w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                isListening
                  ? 'bg-rose-100 text-rose-700'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={isExtracting}
            className="h-11 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            <span>{isExtracting ? 'Extracting...' : 'Extract Details'}</span>
          </button>
        </form>

        {extractError && (
          <p className="mt-2.5 text-xs text-rose-600 font-medium">{extractError}</p>
        )}

        {/* Extracted Transaction Confirmation Card */}
        {draft && (
          <div className="mt-4 p-4 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-emerald-900">
                Confirm Extracted Transaction{' '}
                <span className="font-normal text-emerald-700">
                  · Extracted via {draft.source === 'gemini' ? 'Gemini AI' : 'Smart Local Parser'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDraft(null)}
                aria-label="Discard extracted transaction"
                className="text-slate-500 hover:text-slate-900 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label htmlFor="draft-type" className="block text-xs font-medium text-slate-700 mb-1">
                  Type
                </label>
                <select
                  id="draft-type"
                  value={draft.type}
                  onChange={(e) => {
                    const nextType = e.target.value as TransactionType;
                    setDraft({
                      ...draft,
                      type: nextType,
                      category: nextType === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0],
                    });
                  }}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 bg-white text-sm"
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </div>
              <div>
                <label htmlFor="draft-amount" className="block text-xs font-medium text-slate-700 mb-1">
                  Amount (₹)
                </label>
                <input
                  id="draft-amount"
                  type="number"
                  min={1}
                  value={draft.amount}
                  onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 bg-white text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="draft-category" className="block text-xs font-medium text-slate-700 mb-1">
                  Category
                </label>
                <select
                  id="draft-category"
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 bg-white text-sm"
                >
                  {(draft.type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="draft-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  Description
                </label>
                <input
                  id="draft-desc"
                  type="text"
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 bg-white text-sm"
                />
              </div>
              <div>
                <label htmlFor="draft-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Date
                </label>
                <input
                  id="draft-date"
                  type="date"
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 bg-white text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDraft}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirm & Save</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Manual Entry / Edit Panel */}
      {showManualForm && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-semibold text-base text-slate-900">
              {editingId ? 'Edit Transaction' : 'Add Transaction Manually'}
            </h2>
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              aria-label="Close transaction form"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleSubmitManual} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label htmlFor="manual-type" className="block text-xs font-medium text-slate-700 mb-1">
                  Transaction Type
                </label>
                <select
                  id="manual-type"
                  value={formType}
                  onChange={(e) => handleTypeSwitch(e.target.value as TransactionType)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </div>
              <div>
                <label htmlFor="manual-amount" className="block text-xs font-medium text-slate-700 mb-1">
                  Amount (₹)
                </label>
                <input
                  id="manual-amount"
                  type="number"
                  min={1}
                  step="1"
                  required
                  value={formAmount}
                  onChange={(e) => setFormAmount(e.target.value)}
                  placeholder="e.g. 500"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="manual-category" className="block text-xs font-medium text-slate-700 mb-1">
                  Category
                </label>
                <select
                  id="manual-category"
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {(formType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="manual-description" className="block text-xs font-medium text-slate-700 mb-1">
                  Description
                </label>
                <input
                  id="manual-description"
                  type="text"
                  required
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="e.g. Grocery run"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label htmlFor="manual-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Date
                </label>
                <input
                  id="manual-date"
                  type="date"
                  required
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            {formError && <p className="text-xs text-rose-600 font-medium">{formError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualForm(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
              >
                {editingId ? 'Save Changes' : 'Save Transaction'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Search & Filter Ledger */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <label htmlFor="tx-search" className="sr-only">
              Search transactions
            </label>
            <input
              id="tx-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search description or category..."
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMonthScope('selected')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  monthScope === 'selected'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {formatMonthLabel(selectedMonth)}
              </button>
              <button
                type="button"
                onClick={() => setMonthScope('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  monthScope === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Months
              </button>
            </div>

            <select
              aria-label="Filter by type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | TransactionType)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">All Types</option>
              <option value="expense">Expenses Only</option>
              <option value="income">Income Only</option>
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">All Categories</option>
              {Array.from(new Set(allCategoryOptions)).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Date Range Filtering & CSV Export Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 mb-4 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-500">Date Range:</span>
            <div className="flex items-center gap-1.5">
              <label htmlFor="tx-start-date" className="sr-only">From date</label>
              <input
                id="tx-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-700"
                placeholder="From"
              />
              <span className="text-slate-400">to</span>
              <label htmlFor="tx-end-date" className="sr-only">To date</label>
              <input
                id="tx-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-700"
                placeholder="To"
              />
            </div>
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="px-2 py-1 text-[11px] font-medium text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded"
              >
                Clear Range
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              downloadTransactionsCSV(
                filteredTransactions,
                `MainlyMoney_Transactions_${monthScope === 'selected' ? selectedMonth : 'export'}_${getTodayIso()}.csv`
              )
            }
            disabled={filteredTransactions.length === 0}
            className="h-8 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors shrink-0 shadow-2xs"
            title="Export currently filtered transactions as CSV (formula injection protected)"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>Export CSV ({filteredTransactions.length})</span>
          </button>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm text-slate-600">
              No transactions match your current filters.
            </p>
            <button
              type="button"
              onClick={openAddManual}
              className="mt-3 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg"
            >
              Add Transaction
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Description</th>
                  <th className="py-2.5 pr-4">Category</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4 text-right">Amount</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {tx.date}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">
                      {tx.description}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 text-xs whitespace-nowrap">
                      {tx.category}
                    </td>
                    <td className="py-2.5 pr-4 text-xs whitespace-nowrap">
                      <span
                        className={
                          tx.type === 'income'
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-600'
                        }
                      >
                        {tx.type === 'income' ? 'Income' : 'Expense'}
                      </span>
                    </td>
                    <td
                      className={`py-2.5 pr-4 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                        tx.type === 'income' ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatINR(tx.amount)}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(tx)}
                          aria-label={`Edit '${tx.description}'`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          aria-label={`Delete '${tx.description}'`}
                          className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Duplicate Transaction Confirmation Modal */}
      {duplicateCandidate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dup-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-amber-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 id="dup-modal-title" className="font-display font-bold text-base text-slate-900">
                  Potential Duplicate Transaction
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  A <strong>{duplicateCandidate.type}</strong> of{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {formatINR(duplicateCandidate.amount)}
                  </span>{' '}
                  on <strong>{duplicateCandidate.date}</strong> for{' '}
                  <em>"{duplicateCandidate.description}"</em> ({duplicateCandidate.category}) already exists in your records.
                </p>
                <p className="text-xs text-amber-800 font-medium pt-1">
                  Are you sure you want to save this transaction anyway?
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setDuplicateCandidate(null);
                  setDuplicateAction(null);
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (duplicateAction) duplicateAction();
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-xs transition-colors"
              >
                Save Duplicate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
