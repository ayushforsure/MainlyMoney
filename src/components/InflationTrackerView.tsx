import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Info } from 'lucide-react';
import { calculateInflationProjection, formatINR } from '../utils/finance';

interface InflationTrackerViewProps {
  defaultInflationRate: number;
}

export function InflationTrackerView({
  defaultInflationRate,
}: InflationTrackerViewProps) {
  const [currentPrice, setCurrentPrice] = useState(10000);
  const [inflationRate, setInflationRate] = useState(defaultInflationRate || 6);
  const [years, setYears] = useState(5);

  const result = useMemo(
    () => calculateInflationProjection(currentPrice, inflationRate, years),
    [currentPrice, inflationRate, years]
  );

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 text-white rounded-xl p-6">
        <h2 className="font-display font-bold text-xl">
          Inflation & Purchasing Power Estimator
        </h2>
        <p className="mt-1 text-sm text-slate-300 max-w-2xl">
          See how assumed annual inflation affects the future cost of purchases, education, or travel goals. All projections are mathematical estimates based on your chosen rate.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Controls */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="font-display font-semibold text-base text-slate-900">
            Inflation Parameters
          </h3>

          <div>
            <label htmlFor="inf-price" className="block text-xs font-medium text-slate-700 mb-1">
              Current Product / Goal Price (₹)
            </label>
            <input
              id="inf-price"
              type="number"
              min={100}
              step={500}
              value={currentPrice}
              onChange={(e) => setCurrentPrice(Math.max(0, Number(e.target.value)))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-medium text-slate-700 mb-1">
              <label htmlFor="inf-rate">Assumed Annual Inflation Rate (%)</label>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {inflationRate}%
              </span>
            </div>
            <input
              id="inf-rate"
              type="range"
              min={1}
              max={15}
              step={0.5}
              value={inflationRate}
              onChange={(e) => setInflationRate(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>1%</span>
              <span>6% typical</span>
              <span>15%</span>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs font-medium text-slate-700 mb-1">
              <label htmlFor="inf-years">Future Horizon (Years)</label>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {years} {years === 1 ? 'year' : 'years'}
              </span>
            </div>
            <input
              id="inf-years"
              type="range"
              min={1}
              max={25}
              step={1}
              value={years}
              onChange={(e) => setYears(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>1 yr</span>
              <span>10 yrs</span>
              <span>25 yrs</span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
            Formula: Future Price = Current Price × (1 + r)<sup>n</sup>
          </div>
        </section>

        {/* Results & Chart */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="border border-slate-200 rounded-lg p-4">
              <span className="text-xs text-slate-500 block">Current Price</span>
              <span className="mt-1 font-mono font-bold text-xl text-slate-900 tabular-nums block">
                {formatINR(result.currentPrice)}
              </span>
            </div>
            <div className="border border-slate-200 rounded-lg p-4">
              <span className="text-xs text-slate-500 block">
                Estimated Future Price ({years} yrs)
              </span>
              <span className="mt-1 font-mono font-bold text-xl text-rose-600 tabular-nums block">
                {formatINR(result.futurePrice)}
              </span>
            </div>
            <div className="border border-slate-200 rounded-lg p-4">
              <span className="text-xs text-slate-500 block">Additional Amount Required</span>
              <span className="mt-1 font-mono font-bold text-xl text-amber-700 tabular-nums block">
                +{formatINR(result.additionalRequired)}
              </span>
            </div>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={result.yearlySchedule}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  tick={{ fontSize: 11, fill: '#475569' }}
                />
                <Tooltip formatter={(v) => formatINR(Number(v))} />
                <Area
                  type="monotone"
                  dataKey="projectedPrice"
                  name="Estimated Future Price"
                  stroke="#e11d48"
                  fill="#e11d48"
                  fillOpacity={0.12}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="currentBaseline"
                  name="Today's Price"
                  stroke="#0f172a"
                  fill="#0f172a"
                  fillOpacity={0.05}
                  strokeDasharray="4 4"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex items-start gap-3">
            <Info className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-700 leading-relaxed space-y-1">
              <p>
                <strong>Purchasing Power Impact (Estimate):</strong> An item costing{' '}
                <span className="font-mono font-semibold">{formatINR(result.currentPrice)}</span> today is estimated to cost roughly{' '}
                <span className="font-mono font-semibold">{formatINR(result.futurePrice)}</span> after {years} {years === 1 ? 'year' : 'years'} at an assumed {inflationRate}% annual inflation rate—requiring{' '}
                <span className="font-mono font-semibold">{formatINR(result.additionalRequired)}</span> extra.
              </p>
              <p>
                In other words, idle cash kept uninvested loses roughly{' '}
                <span className="font-semibold">{result.purchasingPowerLossPercent}%</span> of its buying power over that horizon.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
