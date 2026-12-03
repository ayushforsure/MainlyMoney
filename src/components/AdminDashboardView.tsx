import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle,
  Clock,
  DollarSign,
  Mic,
  Power,
  RefreshCw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SystemSettings, UserRole, UserStatus } from '../types/finance';

interface AdminUserRow {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  approvedAt?: string | null;
  transactionCount: number;
  aiRequestCount: number;
}

interface AdminMetrics {
  users: {
    total: number;
    pending: number;
    approved: number;
    suspended: number;
  };
  gemini: {
    todayCalls: number;
    monthCalls: number;
    totalMonthlyTokens: number;
    todayCostUsd: number;
    monthCostUsd: number;
    dailyBudgetCapUsd: number;
    monthlyBudgetCapUsd: number;
  };
  voice: {
    totalSessions: number;
    totalMinutes: number;
    dailyLimitMinutes: number;
  };
  settings: {
    gemini_kill_switch: boolean;
    bolna_kill_switch: boolean;
    global_ai_kill_switch: boolean;
    daily_user_gemini_limit: number;
    monthly_user_gemini_limit: number;
    daily_global_spend_cap_usd: number;
    monthly_global_spend_cap_usd: number;
    daily_user_voice_minutes: number;
  };
}

export function AdminDashboardView() {
  const { session } = useAuth();
  const [activeTab, setActiveTab] = useState<'users' | 'usage' | 'voice' | 'settings'>('users');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userFilter, setUserFilter] = useState<'all' | 'pending' | 'approved' | 'suspended'>('all');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState({
    global_ai_kill_switch: false,
    gemini_kill_switch: false,
    bolna_kill_switch: false,
    daily_user_gemini_limit: 10,
    monthly_user_gemini_limit: 150,
    daily_global_spend_cap_usd: 0.50,
    monthly_global_spend_cap_usd: 10.00,
    daily_user_voice_minutes: 5,
  });
  const [settingsSaveSuccess, setSettingsSaveSuccess] = useState(false);

  const fetchAdminData = async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);

    const headers = {
      Authorization: `Bearer ${session.access_token}`,
    };

    try {
      const [usersRes, metricsRes] = await Promise.all([
        fetch('/api/admin/users', { headers }),
        fetch('/api/admin/metrics', { headers }),
      ]);

      if (usersRes.ok) {
        const uData = await usersRes.json();
        setUsers(uData.users || []);
      } else {
        const uErr = await usersRes.json();
        throw new Error(uErr.error || 'Failed to fetch users');
      }

      if (metricsRes.ok) {
        const mData = await metricsRes.json();
        setMetrics(mData);
        if (mData.settings) {
          setSettingsForm({
            global_ai_kill_switch: Boolean(mData.settings.global_ai_kill_switch),
            gemini_kill_switch: Boolean(mData.settings.gemini_kill_switch),
            bolna_kill_switch: Boolean(mData.settings.bolna_kill_switch),
            daily_user_gemini_limit: Number(mData.settings.daily_user_gemini_limit || 10),
            monthly_user_gemini_limit: Number(mData.settings.monthly_user_gemini_limit || 150),
            daily_global_spend_cap_usd: Number(mData.settings.daily_global_spend_cap_usd || 0.50),
            monthly_global_spend_cap_usd: Number(mData.settings.monthly_global_spend_cap_usd || 10.00),
            daily_user_voice_minutes: Number(mData.settings.daily_user_voice_minutes || 5),
          });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load administrator data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAdminData();
  }, [session?.access_token]);

  const handleUpdateUserStatus = async (
    userId: string,
    newStatus: UserStatus,
    newRole?: UserRole
  ) => {
    if (!session?.access_token) return;
    setActionLoading(userId);
    try {
      const res = await fetch(`/api/admin/users/${userId}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ status: newStatus, role: newRole }),
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Status update failed');
      }

      // Refresh list
      await fetchAdminData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setActionLoading(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) return;
    setActionLoading('settings');
    setSettingsSaveSuccess(false);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ settings: settingsForm }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to save settings');
      }

      setSettingsSaveSuccess(true);
      await fetchAdminData();
      setTimeout(() => setSettingsSaveSuccess(false), 3000);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setActionLoading(null);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (userFilter === 'all') return true;
    return u.status === userFilter;
  });

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Administrator Control Center</span>
          </div>
          <h2 className="font-display font-bold text-2xl text-white">System Governance & User Approvals</h2>
          <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
            Authorize new user registrations, enforce Gemini budget safeguards, monitor voice tokens, and manage global kill switches for <span className="text-emerald-400 font-mono">app.orvane.in</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchAdminData()}
          disabled={loading}
          className="self-start md:self-center inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl text-sm flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Metric Cards Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Total Users</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-display text-slate-900">
            {metrics?.users.total ?? users.length}
          </div>
          <div className="text-xs text-amber-600 font-medium">
            {metrics?.users.pending ?? users.filter((u) => u.status === 'pending').length} pending approval
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Gemini Calls Today</span>
            <Sparkles className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-2xl font-bold font-display text-slate-900">
            {metrics?.gemini.todayCalls ?? 0}
          </div>
          <div className="text-xs text-slate-500 font-mono">
            ${metrics?.gemini.todayCostUsd.toFixed(4) ?? '0.0000'} spent today
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Monthly Spend</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold font-display text-slate-900">
            ${metrics?.gemini.monthCostUsd.toFixed(3) ?? '0.000'}
          </div>
          <div className="text-xs text-slate-500">
            Cap: ${metrics?.gemini.monthlyBudgetCapUsd.toFixed(2) ?? '10.00'} / mo
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase tracking-wider">Kill Switches</span>
            <Power className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-lg font-bold font-display">
            {settingsForm.global_ai_kill_switch || settingsForm.gemini_kill_switch ? (
              <span className="text-rose-600">AI PAUSED</span>
            ) : (
              <span className="text-emerald-600">ACTIVE & NORMAL</span>
            )}
          </div>
          <div className="text-xs text-slate-500">
            {settingsForm.global_ai_kill_switch
              ? 'Global AI disabled'
              : settingsForm.gemini_kill_switch
              ? 'Gemini paused'
              : 'All systems live'}
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center gap-2 ${
            activeTab === 'users'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>User Approvals ({users.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('usage')}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center gap-2 ${
            activeTab === 'usage'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>Gemini Usage & Budget</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('voice')}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center gap-2 ${
            activeTab === 'voice'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Mic className="w-4 h-4" />
          <span>Voice & Bolna</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center gap-2 ${
            activeTab === 'settings'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>Global Controls & Quotas</span>
        </button>
      </div>

      {/* TAB 1: User Approvals & Management */}
      {activeTab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900">User Management</h3>
              <p className="text-xs text-slate-500">
                Review and approve new registrations before they can access financial storage or Gemini AI features.
              </p>
            </div>

            {/* Filter buttons */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg self-start">
              {(['all', 'pending', 'approved', 'suspended'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setUserFilter(status)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md capitalize transition-colors ${
                    userFilter === status
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Transactions</th>
                  <th className="py-3 px-4">AI Calls</th>
                  <th className="py-3 px-4">Registered</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-slate-400">
                      No users match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isBusy = actionLoading === u.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/50">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{u.fullName}</div>
                          <div className="font-mono text-slate-400 text-2xs">{u.email}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-2xs font-semibold capitalize ${
                              u.role === 'admin'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-2xs font-semibold capitalize ${
                              u.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : u.status === 'pending'
                                ? 'bg-amber-100 text-amber-800 animate-pulse'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono">{u.transactionCount}</td>
                        <td className="py-3 px-4 font-mono">{u.aiRequestCount}</td>
                        <td className="py-3 px-4 text-slate-500">
                          {new Date(u.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          {u.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateUserStatus(u.id, 'approved')}
                                className="px-2.5 py-1 text-2xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateUserStatus(u.id, 'rejected')}
                                className="px-2.5 py-1 text-2xs font-medium text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-md transition-colors"
                              >
                                Reject
                              </button>
                            </>
                          )}

                          {u.status === 'approved' && u.role !== 'admin' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateUserStatus(u.id, 'suspended')}
                                className="px-2.5 py-1 text-2xs font-medium text-amber-700 hover:bg-amber-50 border border-amber-200 rounded-md transition-colors"
                              >
                                Suspend
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateUserStatus(u.id, 'approved', 'admin')}
                                className="px-2.5 py-1 text-2xs font-medium text-purple-700 hover:bg-purple-50 border border-purple-200 rounded-md transition-colors"
                              >
                                Make Admin
                              </button>
                            </>
                          )}

                          {u.status === 'suspended' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpdateUserStatus(u.id, 'approved')}
                              className="px-2.5 py-1 text-2xs font-semibold text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-md transition-colors"
                            >
                              Reactivate
                            </button>
                          )}

                          {u.role === 'admin' && (
                            <span className="text-2xs text-slate-400 italic">Protected</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Gemini Usage & Budget Monitoring */}
      {activeTab === 'usage' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Daily Cap Progress */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-semibold text-slate-900 text-sm">Daily AI Spend Safeguard</h4>
                  <p className="text-2xs text-slate-500">Auto-stops live AI if daily limit is reached</p>
                </div>
                <div className="font-mono text-sm font-bold text-slate-800">
                  ${metrics?.gemini.todayCostUsd.toFixed(4) ?? '0.0000'} / ${metrics?.gemini.dailyBudgetCapUsd.toFixed(2) ?? '0.50'}
                </div>
              </div>

              {(() => {
                const spent = metrics?.gemini.todayCostUsd ?? 0;
                const cap = metrics?.gemini.dailyBudgetCapUsd || 0.50;
                const pct = Math.min(100, (spent / cap) * 100);
                return (
                  <div className="space-y-1">
                    <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          pct > 90 ? 'bg-rose-500' : pct > 70 ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-2xs text-slate-400">
                      <span>{pct.toFixed(1)}% utilized</span>
                      <span>Resets 00:00 UTC</span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Monthly Cap Progress */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-semibold text-slate-900 text-sm">Monthly Spend Budget</h4>
                  <p className="text-2xs text-slate-500">Strict protection for existing Gemini credit</p>
                </div>
                <div className="font-mono text-sm font-bold text-slate-800">
                  ${metrics?.gemini.monthCostUsd.toFixed(3) ?? '0.000'} / ${metrics?.gemini.monthlyBudgetCapUsd.toFixed(2) ?? '10.00'}
                </div>
              </div>

              {(() => {
                const spent = metrics?.gemini.monthCostUsd ?? 0;
                const cap = metrics?.gemini.monthlyBudgetCapUsd || 10.00;
                const pct = Math.min(100, (spent / cap) * 100);
                return (
                  <div className="space-y-1">
                    <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          pct > 90 ? 'bg-rose-500' : pct > 70 ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-2xs text-slate-400">
                      <span>{pct.toFixed(1)}% utilized</span>
                      <span>Resets 1st of month</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Pricing & Token Specifications */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-xs text-slate-600 space-y-3">
            <div className="font-semibold text-slate-800 text-sm">Gemini Token & Rate Policy</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white p-3.5 rounded-lg border border-slate-200">
                <span className="text-slate-400 block text-2xs">Active Model</span>
                <span className="font-mono font-semibold text-slate-800">gemini-3.8-flash</span>
              </div>
              <div className="bg-white p-3.5 rounded-lg border border-slate-200">
                <span className="text-slate-400 block text-2xs">Rate Limiting</span>
                <span className="font-mono font-semibold text-slate-800">Max 5 calls/min/user</span>
              </div>
              <div className="bg-white p-3.5 rounded-lg border border-slate-200">
                <span className="text-slate-400 block text-2xs">Concurrency</span>
                <span className="font-mono font-semibold text-slate-800">1 simultaneous/user</span>
              </div>
            </div>
            <p className="text-2xs text-slate-500">
              Deterministic fallback is always primed. If spend caps or rate limits trigger, users automatically receive instant deterministic calculations in INR ₹ without UI downtime or application errors.
            </p>
          </div>
        </div>
      )}

      {/* TAB 3: Voice & Bolna Analytics */}
      {activeTab === 'voice' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">Voice Assistant Telemetry</h3>
            <p className="text-xs text-slate-500">
              Real-time usage metrics for the Web Call voice architecture.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Completed Sessions</div>
              <div className="text-2xl font-bold font-display text-slate-900 mt-1">
                {metrics?.voice.totalSessions ?? 0}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Voice Minutes Spoken</div>
              <div className="text-2xl font-bold font-display text-slate-900 mt-1">
                {metrics?.voice.totalMinutes ?? 0} min
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Daily Per-User Quota</div>
              <div className="text-2xl font-bold font-display text-slate-900 mt-1">
                {settingsForm.daily_user_voice_minutes} min/day
              </div>
            </div>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-xs text-emerald-800 space-y-1">
            <div className="font-semibold">Web Speech API Fallback Active</div>
            <p className="leading-relaxed">
              MainlyMoney defaults to client-side browser speech recognition and synthesis. No external telephony or SIP costs are incurred. Bolna integration endpoint is primed for future remote Web Call SDK sessions.
            </p>
          </div>
        </div>
      )}

      {/* TAB 4: Global Controls & Kill Switches */}
      {activeTab === 'settings' && (
        <form onSubmit={(e) => void handleSaveSettings(e)} className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-6">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">System Kill Switches & Quota Governance</h3>
            <p className="text-xs text-slate-500">
              Immediately cut off AI calls or adjust daily/monthly allowances across all users.
            </p>
          </div>

          {/* Kill Switch Toggles */}
          <div className="space-y-3">
            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div>
                <div className="font-semibold text-xs sm:text-sm text-slate-900 flex items-center gap-2">
                  <Power className="w-4 h-4 text-rose-600" />
                  <span>Global AI Kill Switch</span>
                </div>
                <p className="text-2xs sm:text-xs text-slate-500 mt-0.5">
                  Instantly pauses all AI features (categorization, conversational assistant, smart insights, and voice)
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.global_ai_kill_switch}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, global_ai_kill_switch: e.target.checked }))
                  }
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-600"></div>
              </label>
            </div>

            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div>
                <div className="font-semibold text-xs sm:text-sm text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-600" />
                  <span>Gemini AI Kill Switch</span>
                </div>
                <p className="text-2xs sm:text-xs text-slate-500 mt-0.5">
                  Temporarily halts Gemini API calls, reverting all clients to local mathematical calculations
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.gemini_kill_switch}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, gemini_kill_switch: e.target.checked }))
                  }
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-600"></div>
              </label>
            </div>

            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div>
                <div className="font-semibold text-xs sm:text-sm text-slate-900 flex items-center gap-2">
                  <Mic className="w-4 h-4 text-sky-600" />
                  <span>Bolna Voice Kill Switch</span>
                </div>
                <p className="text-2xs sm:text-xs text-slate-500 mt-0.5">
                  Disables remote voice agent sessions without affecting browser speech synthesis
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.bolna_kill_switch}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, bolna_kill_switch: e.target.checked }))
                  }
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-rose-600"></div>
              </label>
            </div>
          </div>

          {/* Numeric Quotas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Daily Per-User Gemini Queries
              </label>
              <input
                type="number"
                min="1"
                max="100"
                value={settingsForm.daily_user_gemini_limit}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    daily_user_gemini_limit: parseInt(e.target.value, 10) || 1,
                  }))
                }
                className="w-full h-10 px-3 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Monthly Per-User Gemini Queries
              </label>
              <input
                type="number"
                min="10"
                max="1000"
                value={settingsForm.monthly_user_gemini_limit}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    monthly_user_gemini_limit: parseInt(e.target.value, 10) || 10,
                  }))
                }
                className="w-full h-10 px-3 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Daily Global Spend Cap ($ USD)
              </label>
              <input
                type="number"
                step="0.05"
                min="0.10"
                max="5.00"
                value={settingsForm.daily_global_spend_cap_usd}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    daily_global_spend_cap_usd: parseFloat(e.target.value) || 0.1,
                  }))
                }
                className="w-full h-10 px-3 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Monthly Global Spend Cap ($ USD)
              </label>
              <input
                type="number"
                step="0.50"
                min="1.00"
                max="25.00"
                value={settingsForm.monthly_global_spend_cap_usd}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    monthly_global_spend_cap_usd: parseFloat(e.target.value) || 1.0,
                  }))
                }
                className="w-full h-10 px-3 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {settingsSaveSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3 rounded-lg flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-600" />
              <span>System controls updated and persisted successfully.</span>
            </div>
          )}

          <div className="flex justify-end pt-3">
            <button
              type="submit"
              disabled={actionLoading === 'settings'}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{actionLoading === 'settings' ? 'Saving...' : 'Save System Controls'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

