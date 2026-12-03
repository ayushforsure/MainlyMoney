import React, { useState } from 'react';
import {
  Bot,
  Check,
  Mic,
  MicOff,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ChatMessage,
  EXPENSE_CATEGORIES,
  ExtractedTransactionDraft,
  FinancialSummary,
  INCOME_CATEGORIES,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  formatINR,
  formatMonthLabel,
  getTodayIso,
} from '../utils/finance';
import { askAssistantWithAI, categorizeWithAI } from '../services/aiClient';
import { browserVoiceAdapter, createBolnaVoiceAdapter } from '../utils/voiceAdapter';

interface AIAssistantViewProps {
  summary: FinancialSummary;
  messages: ChatMessage[];
  transactions?: Transaction[];
  onUpdateMessages: (next: ChatMessage[]) => void;
  onAddTransaction: (tx: Omit<Transaction, 'id'>) => void;
  voiceAutoSpeak: boolean;
  onToggleVoiceAutoSpeak: () => void;
}

const SUGGESTED_QUESTIONS = [
  'How much have I spent this month?',
  'Where does most of my money go?',
  'How much can I spend for the rest of the month?',
  'Am I overspending?',
  'How much should I save?',
  'How can I reduce my expenses?',
  'What is my highest spending category?',
];

export function AIAssistantView({
  summary,
  messages,
  transactions = [],
  onUpdateMessages,
  onAddTransaction,
  voiceAutoSpeak,
  onToggleVoiceAutoSpeak,
}: AIAssistantViewProps) {
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [voiceDraft, setVoiceDraft] = useState<ExtractedTransactionDraft | null>(null);

  const bolnaStub = createBolnaVoiceAdapter();
  const monthLabel = formatMonthLabel(summary.month);

  const looksLikeTransactionCommand = (text: string): boolean => {
    const lower = text.toLowerCase();
    const hasAmount = /(?:₹|rs\.?|inr)?\s*\d+/i.test(lower);
    const hasSpendVerb = /\b(spent|paid|bought|received|earned|credited|lunch|dinner|coffee|cab|bill)\b/i.test(lower);
    const isQuestion = lower.includes('?') || /^(how|where|what|am i|can i|should i|why)/i.test(lower);
    return hasAmount && hasSpendVerb && !isQuestion;
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || isSending) return;
    setVoiceStatus(null);
    setInput('');

    // If user entered or spoke a transaction phrase like "I spent ₹250 on dinner", extract and ask confirmation
    if (looksLikeTransactionCommand(text)) {
      setIsSending(true);
      const extracted = await categorizeWithAI(text, getTodayIso());
      setIsSending(false);
      if (extracted) {
        setVoiceDraft(extracted);
        return;
      }
    }

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-u`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    onUpdateMessages(nextHistory);
    setIsSending(true);

    const { answer, source, error } = await askAssistantWithAI(
      text,
      summary,
      nextHistory.map((m) => ({ role: m.role, content: m.content })),
      transactions
    );

    const assistantMsg: ChatMessage = {
      id: `msg-${Date.now()}-a`,
      role: 'assistant',
      content: answer,
      timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      source,
      error,
    };

    onUpdateMessages([...nextHistory, assistantMsg]);
    setIsSending(false);

    if (voiceAutoSpeak && browserVoiceAdapter.speak) {
      browserVoiceAdapter.speak(answer);
    }
  };

  const handleStartVoice = () => {
    if (isListening) return;
    setVoiceStatus('Listening... Try saying "I spent ₹250 on dinner" or "Where does most of my money go?"');
    setIsListening(true);
    browserVoiceAdapter.startListening({
      onTranscript: (text, isFinal) => {
        setInput(text);
        if (isFinal) {
          setVoiceStatus(`Heard: "${text}"`);
          void handleSend(text);
        }
      },
      onError: (msg) => {
        setVoiceStatus(msg);
      },
      onEnd: () => {
        setIsListening(false);
      },
    });
  };

  const handleConfirmVoiceDraft = () => {
    if (!voiceDraft || voiceDraft.amount <= 0) return;
    onAddTransaction({
      type: voiceDraft.type,
      amount: Number(voiceDraft.amount),
      category: voiceDraft.category,
      description: voiceDraft.description.trim() || voiceDraft.category,
      date: voiceDraft.date,
    });
    const confirmMsg: ChatMessage = {
      id: `msg-${Date.now()}-sys`,
      role: 'assistant',
      content: `Logged ${voiceDraft.type}: ${voiceDraft.description} for ${formatINR(voiceDraft.amount)} under ${voiceDraft.category}. Your dashboard totals have been updated.`,
      timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      source: voiceDraft.source,
    };
    onUpdateMessages([...messages, confirmMsg]);
    setVoiceDraft(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Main Conversational Panel */}
      <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[580px] max-h-[760px]">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900">
                MainlyMoney AI
              </h2>
              <p className="text-xs text-slate-500">
                Grounded in your live {monthLabel} figures · Educational guidance only
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleVoiceAutoSpeak}
              aria-pressed={voiceAutoSpeak}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 rounded-lg inline-flex items-center gap-1.5"
            >
              {voiceAutoSpeak ? (
                <Volume2 className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>{voiceAutoSpeak ? 'Voice Reply On' : 'Voice Reply Off'}</span>
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => onUpdateMessages([])}
                aria-label="Clear chat history"
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-rose-600 bg-slate-100 rounded-lg inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 && (
            <div className="py-6 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <p className="text-sm font-medium text-slate-900">
                  Ask MainlyMoney AI about your finances, or speak an expense directly.
                </p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  All numbers are calculated locally from your ledger ({formatINR(summary.monthlyIncome)} income, {formatINR(summary.totalExpenses)} expenses in {monthLabel}) before being interpreted by Gemini.
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-2">
                  Suggested Questions
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void handleSend(q)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors text-left"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-900 border border-slate-200'
                }`}
              >
                <p className="whitespace-pre-wrap">{msg.content}</p>
                {msg.error && (
                  <div className="mt-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                    <span className="font-semibold shrink-0">Note:</span>
                    <span>{msg.error}</span>
                  </div>
                )}
                <div
                  className={`mt-2 text-[11px] flex items-center gap-1.5 ${
                    msg.role === 'user' ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  <span>{msg.timestamp}</span>
                  {msg.source && (
                    <>
                      <span>·</span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          msg.source === 'gemini'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {msg.source === 'gemini' ? 'Gemini AI' : 'Calculated Local Fallback'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}

          {isSending && (
            <div className="flex justify-start">
              <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600">
                Analysing your {monthLabel} numbers...
              </div>
            </div>
          )}
        </div>

        {/* Voice / Natural Language Transaction Confirmation */}
        {voiceDraft && (
          <div className="mx-5 mb-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-emerald-900">
                  Confirm Spoken / Typed Transaction
                </span>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                    voiceDraft.source === 'gemini'
                      ? 'bg-emerald-200 text-emerald-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {voiceDraft.source === 'gemini' ? 'Extracted by Gemini AI' : 'Extracted by Local Parser'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setVoiceDraft(null)}
                aria-label="Discard voice transaction"
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {voiceDraft.error && (
              <div className="text-[11px] text-amber-800 bg-amber-100/70 border border-amber-200 rounded-md px-2.5 py-1">
                ⚠️ {voiceDraft.error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              <select
                aria-label="Transaction type"
                value={voiceDraft.type}
                onChange={(e) => {
                  const t = e.target.value as TransactionType;
                  setVoiceDraft({
                    ...voiceDraft,
                    type: t,
                    category: t === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0],
                  });
                }}
                className="h-9 px-2 rounded-md border border-slate-300 bg-white text-xs"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
              <input
                aria-label="Amount in rupees"
                type="number"
                value={voiceDraft.amount}
                onChange={(e) => setVoiceDraft({ ...voiceDraft, amount: Number(e.target.value) })}
                className="h-9 px-2 rounded-md border border-slate-300 bg-white text-xs font-mono tabular-nums"
              />
              <select
                aria-label="Category"
                value={voiceDraft.category}
                onChange={(e) => setVoiceDraft({ ...voiceDraft, category: e.target.value })}
                className="h-9 px-2 rounded-md border border-slate-300 bg-white text-xs"
              >
                {(voiceDraft.type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                aria-label="Description"
                type="text"
                value={voiceDraft.description}
                onChange={(e) => setVoiceDraft({ ...voiceDraft, description: e.target.value })}
                className="h-9 px-2 rounded-md border border-slate-300 bg-white text-xs"
              />
              <input
                aria-label="Transaction date"
                type="date"
                value={voiceDraft.date}
                onChange={(e) => setVoiceDraft({ ...voiceDraft, date: e.target.value })}
                className="h-9 px-2 rounded-md border border-slate-300 bg-white text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoiceDraft(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleConfirmVoiceDraft}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirm & Log</span>
              </button>
            </div>
          </div>
        )}

        {/* Composer */}
        <div className="p-4 border-t border-slate-200 space-y-2">
          {voiceStatus && (
            <p className="text-xs text-slate-600">{voiceStatus}</p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={handleStartVoice}
              aria-label={isListening ? 'Voice recognition active' : 'Start voice command'}
              className={`h-11 w-11 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                isListening
                  ? 'bg-rose-50 border-rose-300 text-rose-700'
                  : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <label htmlFor="ai-chat-input" className="sr-only">
              Ask MainlyMoney AI or speak an expense
            </label>
            <input
              id="ai-chat-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Ask a question or say "I spent ₹250 on dinner"'
              className="flex-1 h-11 px-4 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message"
              className="h-11 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-1.5 shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>
          </form>
        </div>
      </section>

      {/* Right Sidebar: Grounded Context & Voice Architecture */}
      <aside className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-900">
            Live Data Shared With AI ({monthLabel})
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Calculations happen deterministically in JavaScript. Gemini interprets these exact figures without inventing transactions.
          </p>
          <dl className="space-y-2 text-xs pt-2 border-t border-slate-100">
            <div className="flex justify-between">
              <dt className="text-slate-500">Monthly Income</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatINR(summary.monthlyIncome)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Total Expenses</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatINR(summary.totalExpenses)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Remaining Balance</dt>
              <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                {formatINR(summary.remainingBalance)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Top Category</dt>
              <dd className="font-semibold text-slate-900">
                {summary.highestSpendingCategory?.category ?? 'None'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Budget Utilisation</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {summary.budgetUtilisationPercentage}%
              </dd>
            </div>
          </dl>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <h3 className="font-display font-semibold text-sm text-slate-900">
            Voice Assistant Module
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Try voice commands like <span className="font-medium text-slate-900">“I spent ₹250 on dinner”</span> to trigger transaction confirmation, or ask conversational budget questions.
          </p>
          <div className="pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-500">
            <p>
              Active Engine:{' '}
              <span className="font-medium text-slate-800">
                {browserVoiceAdapter.isAvailable()
                  ? 'Browser Web Speech API'
                  : 'Text Fallback (Speech API not exposed in this browser)'}
              </span>
            </p>
            <p>
              Future Adapter:{' '}
              <span className="font-medium text-slate-700">
                {bolnaStub.displayName} (optional, decoupled)
              </span>
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display font-semibold text-sm text-slate-900 mb-2">
            Quick Prompts
          </h3>
          <div className="space-y-1.5">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void handleSend(q)}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
