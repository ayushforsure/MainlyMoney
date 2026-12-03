import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Info } from 'lucide-react';
import {
  calculateFixedDeposit,
  calculateSIP,
  compareMonthlyInvestmentScenarios,
  formatINR,
} from '../utils/finance';

export function GrowYourMoneyView() {
  // Fixed Deposit state
  const [fdPrincipal, setFdPrincipal] = useState(100000);
  const [fdRate, setFdRate] = useState(7);
  const [fdYears, setFdYears] = useState(5);

  // Mutual Fund SIP state
  const [sipMonthly, setSipMonthly] = useState(5000);
  const [sipRate, setSipRate] = useState(12);
  const [sipYears, setSipYears] = useState(10);

  const fdResult = useMemo(
    () => calculateFixedDeposit(fdPrincipal, fdRate, fdYears, 4),
    [fdPrincipal, fdRate, fdYears]
  );

  const sipResult = useMemo(
    () => calculateSIP(sipMonthly, sipRate, sipYears),
    [sipMonthly, sipRate, sipYears]
  );

  const scenarios = useMemo(
    () => compareMonthlyInvestmentScenarios(sipMonthly, sipYears),
    [sipMonthly, sipYears]
  );

  return (
    <div className="space-y-6">
      {/* Mandatory Safety Disclaimer */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <p className="text-xs sm:text-sm text-amber-950 leading-relaxed">
          <strong>Educational Illustration Disclaimer:</strong> Mutual fund returns are market-linked and not guaranteed. Fixed deposit rates vary by institution and tenure. These calculations are educational illustrations, not investment advice.
        </p>
      </div>

      {/* Calculator 1 & 2 Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* A. Fixed Deposit Calculator */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              A. Fixed Deposit Calculator
            </h2>
            <p className="text-xs text-slate-500">
              Uses compound interest compounded quarterly (4 times/year), standard across most Indian banks. Illustrative estimate only.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="fd-amount" className="block text-xs font-medium text-slate-700 mb-1">
                Investment (₹)
              </label>
              <input
                id="fd-amount"
                type="number"
                min={1000}
                step={1000}
                value={fdPrincipal}
                onChange={(e) => setFdPrincipal(Math.max(0, Number(e.target.value)))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="fd-rate" className="block text-xs font-medium text-slate-700 mb-1">
                Assumed Rate (% p.a.)
              </label>
              <input
                id="fd-rate"
                type="number"
                min={1}
                max={20}
                step={0.1}
                value={fdRate}
                onChange={(e) => setFdRate(Math.max(0, Number(e.target.value)))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="fd-years" className="block text-xs font-medium text-slate-700 mb-1">
                Duration (Years)
              </label>
              <input
                id="fd-years"
                type="number"
                min={1}
                max={30}
                step={1}
                value={fdYears}
                onChange={(e) => setFdYears(Math.max(1, Number(e.target.value)))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100">
            <div>
              <span className="text-xs text-slate-500 block">Principal</span>
              <span className="mt-1 font-mono font-bold text-base text-slate-900 tabular-nums block">
                {formatINR(fdResult.principal)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Estimated Interest</span>
              <span className="mt-1 font-mono font-bold text-base text-emerald-700 tabular-nums block">
                +{formatINR(fdResult.estimatedInterest)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Est. Maturity Value</span>
              <span className="mt-1 font-mono font-bold text-base text-slate-900 tabular-nums block">
                {formatINR(fdResult.maturityValue)}
              </span>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fdResult.yearlySchedule}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  tick={{ fontSize: 11, fill: '#475569' }}
                />
                <Tooltip formatter={(v) => formatINR(Number(v))} />
                <Bar dataKey="principal" name="Principal" stackId="fd" fill="#0f172a" isAnimationActive={false} />
                <Bar
                  dataKey="interest"
                  name="Est. Interest"
                  stackId="fd"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* B. Mutual Fund SIP Calculator */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              B. Mutual Fund SIP Calculator
            </h2>
            <p className="text-xs text-slate-500">
              Monthly compounding illustration at an assumed annual return. Market returns fluctuate and are not guaranteed.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="sip-monthly" className="block text-xs font-medium text-slate-700 mb-1">
                Monthly SIP (₹)
              </label>
              <input
                id="sip-monthly"
                type="number"
                min={500}
                step={500}
                value={sipMonthly}
                onChange={(e) => setSipMonthly(Math.max(0, Number(e.target.value)))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="sip-rate" className="block text-xs font-medium text-slate-700 mb-1">
                Assumed Return (% p.a.)
              </label>
              <input
                id="sip-rate"
                type="number"
                min={1}
                max={25}
                step={0.5}
                value={sipRate}
                onChange={(e) => setSipRate(Math.max(0, Number(e.target.value)))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="sip-years" className="block text-xs font-medium text-slate-700 mb-1">
                Duration (Years)
              </label>
              <input
                id="sip-years"
                type="number"
                min={1}
                max={35}
                step={1}
                value={sipYears}
                onChange={(e) => setSipYears(Math.max(1, Number(e.target.value)))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100">
            <div>
              <span className="text-xs text-slate-500 block">Total Invested</span>
              <span className="mt-1 font-mono font-bold text-base text-slate-900 tabular-nums block">
                {formatINR(sipResult.totalInvested)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Est. Returns</span>
              <span className="mt-1 font-mono font-bold text-base text-emerald-700 tabular-nums block">
                +{formatINR(sipResult.estimatedReturns)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Est. Final Value</span>
              <span className="mt-1 font-mono font-bold text-base text-slate-900 tabular-nums block">
                {formatINR(sipResult.estimatedFinalValue)}
              </span>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sipResult.yearlySchedule}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 100000)}L`}
                  tick={{ fontSize: 11, fill: '#475569' }}
                />
                <Tooltip formatter={(v) => formatINR(Number(v))} />
                <Area
                  type="monotone"
                  dataKey="totalValue"
                  name="Est. Total Value"
                  stroke="#059669"
                  fill="#059669"
                  fillOpacity={0.18}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="invested"
                  name="Total Contribution"
                  stroke="#0f172a"
                  fill="#0f172a"
                  fillOpacity={0.08}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Comparison Scenarios: FD 7% vs MF 10% / 12% / 15% */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              Illustrative Comparison Scenarios ({formatINR(sipMonthly)}/month for {sipYears} years)
            </h2>
            <p className="text-xs text-slate-500">
              Total contribution vs estimated returns across illustrative return assumptions (not guaranteed or verified rates).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-center">
          <div className="lg:col-span-3 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={scenarios}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 100000)}L`}
                  tick={{ fontSize: 11, fill: '#475569' }}
                />
                <Tooltip formatter={(v) => formatINR(Number(v))} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="totalInvested" name="Total Contribution" stackId="s" fill="#0f172a" isAnimationActive={false} />
                <Bar
                  dataKey="estimatedReturns"
                  name="Illustrative Returns"
                  stackId="s"
                  fill="#059669"
                  radius={[6, 6, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="lg:col-span-2 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-2">Scenario</th>
                  <th className="py-2 pr-2 text-right">Invested</th>
                  <th className="py-2 text-right">Est. Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scenarios.map((s) => (
                  <tr key={s.name}>
                    <td className="py-2.5 pr-2 font-medium text-slate-800">{s.name}</td>
                    <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-slate-600">
                      {formatINR(s.totalInvested)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {formatINR(s.finalValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
