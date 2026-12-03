import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bot,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  Newspaper,
  PieChart,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Target,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { NavSection } from '../types/finance';
import { formatMonthLabel } from '../utils/finance';
import { useAuth } from '../contexts/AuthContext';

interface LayoutShellProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  selectedMonth: string;
  availableMonths: string[];
  onChangeMonth: (month: string) => void;
  isDemoDataActive: boolean;
  onQuickAddTransaction: () => void;
  onRequestResetDemo: () => void;
  onOpenAuthModal: () => void;
  children: React.ReactNode;
}

const BASE_NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  { id: 'budgets', label: 'Budgets', icon: PieChart },
  { id: 'insights', label: 'Smart Insights', icon: BarChart3 },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'grow', label: 'Grow Your Money', icon: TrendingUp },
  { id: 'goals', label: 'Savings Goals', icon: Target },
  { id: 'inflation', label: 'Inflation Tracker', icon: Wallet },
  { id: 'updates', label: 'Money Updates', icon: Newspaper },
];

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Financial Dashboard',
  transactions: 'Smart Expense Tracker',
  budgets: 'Monthly Budget Management',
  insights: 'Smart Spending Insights',
  assistant: 'MainlyMoney AI & Voice',
  grow: 'Grow Your Money',
  goals: 'Your Savings, Your Dreams',
  inflation: 'Inflation & Purchasing Power',
  updates: 'Money Updates & Education',
  admin: 'Administrator Control Center',
};

export function LayoutShell({
  activeSection,
  onSelectSection,
  selectedMonth,
  availableMonths,
  onChangeMonth,
  isDemoDataActive,
  onQuickAddTransaction,
  onRequestResetDemo,
  onOpenAuthModal,
  children,
}: LayoutShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, profile, isApproved, isAdmin, signOut, isConfigured } = useAuth();

  const handleNavClick = (section: NavSection) => {
    onSelectSection(section);
    setMobileMenuOpen(false);
  };

  const navItems = isAdmin
    ? [...BASE_NAV_ITEMS, { id: 'admin' as NavSection, label: 'Admin Dashboard', icon: ShieldCheck }]
    : BASE_NAV_ITEMS;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center font-display font-bold text-lg shrink-0">
              ₹
            </div>
            <div>
              <span className="font-display font-bold text-lg tracking-tight text-slate-900 block leading-tight">
                MainlyMoney
              </span>
              <span className="text-xs text-slate-500 block">
                Personal AI Companion
              </span>
            </div>
          </div>
        </div>

        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors duration-100 whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
                {item.id === 'admin' && (
                  <span className="ml-auto text-3xs uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-700">
                    Admin
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer Account Status */}
        <div className="p-4 border-t border-slate-200 space-y-3">
          {user ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-800 truncate max-w-[130px]">
                  {profile?.fullName || user.email?.split('@')[0]}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-3xs font-semibold uppercase ${
                    isApproved
                      ? 'bg-emerald-100 text-emerald-800'
                      : profile?.status === 'pending'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {profile?.status || 'Active'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="w-full flex items-center justify-center gap-1.5 py-1 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded text-2xs transition-colors"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <User className="w-3.5 h-3.5" />
              <span>Sign In / Register</span>
            </button>
          )}

          <p className="text-xs text-slate-500 leading-relaxed">
            Understand your money. Control your spending. Grow your savings.
          </p>
          <button
            type="button"
            onClick={onRequestResetDemo}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Demo Data</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center font-display font-bold text-base">
                  ₹
                </div>
                <span className="font-display font-bold text-base text-slate-900">
                  MainlyMoney
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors duration-100 whitespace-nowrap ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void signOut();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuthModal();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onRequestResetDemo();
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demo Data</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display font-semibold text-base sm:text-lg text-slate-900 truncate">
              {SECTION_TITLES[activeSection]}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <label htmlFor="global-month-selector" className="sr-only">
                Select Month
              </label>
              <select
                id="global-month-selector"
                value={selectedMonth}
                onChange={(e) => onChangeMonth(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={onQuickAddTransaction}
              className="h-9 px-3.5 sm:px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Add Transaction</span>
              <span className="sm:hidden">Add</span>
            </button>

            {/* Authentication Status Button */}
            {user ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    isApproved
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : profile?.status === 'pending'
                      ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 animate-pulse'
                      : 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  {isApproved ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  ) : profile?.status === 'pending' ? (
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                  )}
                  <span className="hidden md:inline">
                    {profile?.status === 'approved'
                      ? profile.role === 'admin'
                        ? 'Admin Account'
                        : 'Approved'
                      : profile?.status === 'pending'
                      ? 'Pending Approval'
                      : 'Restricted'}
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="h-9 px-3 sm:px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )}
          </div>
        </header>

        {/* Demo Data Transparency Notice */}
        {isDemoDataActive && !user && (
          <div className="bg-slate-900 text-slate-200 px-4 sm:px-6 lg:px-8 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold text-emerald-400 whitespace-nowrap shrink-0">
                Demo Data Mode
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>
                Showing sample ₹ transactions, budgets, and goals. Sign in or register for private multi-user cloud storage.
              </span>
            </div>
            <button
              type="button"
              onClick={onRequestResetDemo}
              className="text-emerald-400 hover:text-emerald-300 font-medium underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              Reset sample data
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
