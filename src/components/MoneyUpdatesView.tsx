import React, { useMemo, useState } from 'react';
import { BookOpen, Info } from 'lucide-react';
import { MONEY_UPDATES } from '../data/demoData';
import { MoneyUpdateArticle, UpdateCategory } from '../types/finance';

const UPDATE_CATEGORIES: Array<'All' | UpdateCategory> = [
  'All',
  'Banking',
  'Inflation',
  'Fixed Deposits',
  'Mutual Funds',
  'Financial Education',
  'Savings Tips',
];

export function MoneyUpdatesView() {
  const [selectedCategory, setSelectedCategory] = useState<'All' | UpdateCategory>('All');
  const [activeArticle, setActiveArticle] = useState<MoneyUpdateArticle>(MONEY_UPDATES[0]);

  const filteredArticles = useMemo(() => {
    if (selectedCategory === 'All') return MONEY_UPDATES;
    return MONEY_UPDATES.filter((a) => a.category === selectedCategory);
  }, [selectedCategory]);

  return (
    <div className="space-y-6">
      {/* Educational Scope Notice */}
      <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" />
        <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
          <strong>Educational Library & Sample Updates:</strong> Articles below explain personal finance fundamentals and include clearly labelled sample updates for this prototype. No live breaking market feeds are simulated here; the content structure is ready for future verified financial information APIs.
        </p>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-fit">
        {UPDATE_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => {
              setSelectedCategory(cat);
              const first =
                cat === 'All'
                  ? MONEY_UPDATES[0]
                  : MONEY_UPDATES.find((a) => a.category === cat);
              if (first) setActiveArticle(first);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              selectedCategory === cat
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Article Grid + Reader Split */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 space-y-3">
          {filteredArticles.map((article) => {
            const isSelected = activeArticle.id === article.id;
            return (
              <button
                key={article.id}
                type="button"
                onClick={() => setActiveArticle(article)}
                className={`w-full text-left p-4 rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div
                  className={`text-xs ${
                    isSelected ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {article.category} <span aria-hidden="true">·</span> {article.contentType}{' '}
                  <span aria-hidden="true">·</span> {article.readTime}
                </div>
                <h3 className="mt-1 font-display font-semibold text-sm leading-snug">
                  {article.title}
                </h3>
                <p
                  className={`mt-1.5 text-xs line-clamp-2 ${
                    isSelected ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  {article.summary}
                </p>
              </button>
            );
          })}
        </div>

        <article className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <BookOpen className="w-4 h-4 text-emerald-700" />
            <span>{activeArticle.labelDate}</span>
            <span aria-hidden="true">·</span>
            <span>{activeArticle.readTime}</span>
          </div>

          <h2 className="font-display font-bold text-xl text-slate-900 leading-snug">
            {activeArticle.title}
          </h2>

          <p className="text-sm font-medium text-slate-700 leading-relaxed">
            {activeArticle.summary}
          </p>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            {activeArticle.body.map((para, idx) => (
              <p key={idx} className="text-sm text-slate-700 leading-relaxed">
                {para}
              </p>
            ))}
          </div>

          <div className="mt-4 p-4 rounded-lg bg-emerald-50 border border-emerald-200">
            <p className="text-xs font-semibold text-emerald-900">Key Practical Takeaway</p>
            <p className="mt-1 text-xs text-emerald-800 leading-relaxed">
              {activeArticle.keyTakeaway}
            </p>
          </div>
        </article>
      </div>
    </div>
  );
}
