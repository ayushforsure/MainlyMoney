import { FinancialSummary } from '../types/finance';
import { formatINR, formatMonthLabel } from './finance';

export function buildLocalAssistantAnswer(
  question: string,
  summary: FinancialSummary
): string {
  const q = question.toLowerCase();
  const monthLabel = formatMonthLabel(summary.month);
  const topCat = summary.highestSpendingCategory;
  const alerts = summary.budgetUsages.filter((b) => b.level !== 'normal');

  if (q.includes('most') || q.includes('highest') || q.includes('where')) {
    if (!topCat) {
      return `No expenses have been recorded for ${monthLabel} yet. Add transactions to see where your money goes.`;
    }
    const second = summary.categoryBreakdown[1];
    return `In ${monthLabel}, your highest spending category is ${topCat.category} at ${formatINR(topCat.amount)} (${topCat.percentage}% of total expenses).${
      second
        ? ` The second largest is ${second.category} at ${formatINR(second.amount)} (${second.percentage}%).`
        : ''
    }`;
  }

  if (q.includes('overspend') || q.includes('budget')) {
    if (alerts.length === 0) {
      return `You are within all category budgets for ${monthLabel} (${summary.budgetUtilisationPercentage}% of total budget used).`;
    }
    const list = alerts
      .map((a) => `${a.category} (${a.percentage}% used — ${formatINR(a.spent)} of ${formatINR(a.allocated)})`)
      .join('; ');
    return `Here are your budget alerts for ${monthLabel}: ${list}. Consider pausing non-essential purchases in those categories for the rest of the month.`;
  }

  if (q.includes('rest of the month') || q.includes('can i spend') || q.includes('left')) {
    const budgetRemaining = summary.totalBudgetAllocated - summary.totalExpenses;
    return `For ${monthLabel}, you have ${formatINR(summary.remainingBalance)} remaining from your ${formatINR(summary.monthlyIncome)} income. Against your total category budgets (${formatINR(summary.totalBudgetAllocated)}), you have ${formatINR(Math.max(0, budgetRemaining))} left before reaching 100% utilisation.`;
  }

  if (q.includes('save') || q.includes('saving')) {
    const target20 = Math.round(summary.monthlyIncome * 0.2);
    return `In ${monthLabel}, your current net savings stand at ${formatINR(summary.totalSavings)} (${summary.savingsPercentage}% of income). As a general budgeting benchmark, aiming for at least 20% (${formatINR(target20)} on your current income) helps build resilience faster.`;
  }

  if (q.includes('reduce') || q.includes('cut')) {
    const discretionary = summary.categoryBreakdown.filter(
      (c) => !['Housing', 'Bills & Utilities', 'Healthcare'].includes(c.category)
    );
    const topDisc = discretionary[0];
    if (!topDisc) {
      return `Your ${monthLabel} spending is concentrated in essential categories. Review your recurring bills and small daily purchases for gradual savings.`;
    }
    const cut15 = Math.round(topDisc.amount * 0.15);
    return `Your largest flexible expense in ${monthLabel} is ${topDisc.category} at ${formatINR(topDisc.amount)}. Reducing it by 15% would save roughly ${formatINR(cut15)} this month (${formatINR(cut15 * 12)} over a year).`;
  }

  return `For ${monthLabel}, you recorded ${formatINR(summary.monthlyIncome)} in income and ${formatINR(summary.totalExpenses)} in expenses across ${summary.transactionCount} transactions, leaving a balance of ${formatINR(summary.remainingBalance)} (${summary.savingsPercentage}% savings rate).${
    topCat ? ` Top expense: ${topCat.category} (${formatINR(topCat.amount)}).` : ''
  }`;
}

export function buildLocalInsightsSummary(summary: FinancialSummary): string {
  const monthLabel = formatMonthLabel(summary.month);
  const topCat = summary.highestSpendingCategory;
  const warnings = summary.budgetUsages.filter((b) => b.level !== 'normal');

  const lines: string[] = [];
  if (topCat) {
    lines.push(
      `Your largest expenditure in ${monthLabel} is ${topCat.category} at ${formatINR(topCat.amount)} (${topCat.percentage}% of total spending), with an average daily spend of ${formatINR(summary.averageDailyExpense)}.`
    );
  } else {
    lines.push(`No expenses are logged for ${monthLabel} yet.`);
  }

  if (summary.monthOverMonthChangePercent !== null) {
    const dir = summary.monthOverMonthChangePercent >= 0 ? 'up' : 'down';
    lines.push(
      `Monthly spending is ${dir} ${Math.abs(summary.monthOverMonthChangePercent)}% compared to the prior month (${formatINR(summary.previousMonthExpenses)}).`
    );
  }

  if (warnings.length > 0) {
    lines.push(
      `${warnings.length} budget ${warnings.length === 1 ? 'category requires' : 'categories require'} attention: ${warnings
        .map((w) => `${w.category} at ${w.percentage}%`)
        .join(', ')}.`
    );
  } else if (summary.totalExpenses > 0) {
    lines.push(`All category budgets remain below the 70% warning threshold.`);
  }

  return lines.join(' ');
}
