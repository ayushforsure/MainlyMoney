import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIsoDate,
  calculateFinancialHealthScore,
  calculateFixedDeposit,
  calculateInflationProjection,
  calculateSIP,
  compareMonthlyInvestmentScenarios,
  computeGoalProgress,
  computeMonthlySummary,
  extractDateFromText,
  formatINR,
  generateTransactionsCSV,
  getBudgetAlertLevel,
  isDuplicateTransaction,
  parseTransactionLocally,
  sanitizeCSVField,
} from './finance';
import { DEMO_BUDGETS, DEMO_GOALS, DEMO_TRANSACTIONS } from '../data/demoData';

test('formatINR formats Indian rupee numbers with Indian numbering commas', () => {
  assert.equal(formatINR(124500), '₹1,24,500');
  assert.equal(formatINR(-350), '-₹350');
  assert.equal(formatINR(0), '₹0');
});

test('computeMonthlySummary aggregates income, expenses, balance, and categories accurately', () => {
  const summary = computeMonthlySummary(DEMO_TRANSACTIONS, DEMO_BUDGETS, '2026-11', '2026-11-14');
  assert.equal(summary.monthlyIncome, 70500);
  // Sum of demo Nov 2026 expenses:
  // 15000+2450+1450+1850+4200+2800+2400+1950+1200+1680+950+3200 = 39130
  assert.equal(summary.totalExpenses, 39130);
  assert.equal(summary.remainingBalance, 31370);
  assert.equal(summary.highestSpendingCategory?.category, 'Housing');
  assert.equal(summary.highestSpendingCategory?.amount, 15000);
  assert.ok(summary.savingsPercentage > 44 && summary.savingsPercentage < 45);
});

test('getBudgetAlertLevel flags 70%, 90%, and 100%+ thresholds accurately', () => {
  assert.equal(getBudgetAlertLevel(69.9), 'normal');
  assert.equal(getBudgetAlertLevel(70), 'warning');
  assert.equal(getBudgetAlertLevel(89.9), 'warning');
  assert.equal(getBudgetAlertLevel(90), 'critical');
  assert.equal(getBudgetAlertLevel(99.9), 'critical');
  assert.equal(getBudgetAlertLevel(100), 'exceeded');
  assert.equal(getBudgetAlertLevel(125), 'exceeded');
});

test('calculateInflationProjection matches prompt ₹10,000 at 6% over 5 years = ₹13,382', () => {
  const res = calculateInflationProjection(10000, 6, 5);
  assert.equal(res.futurePrice, 13382);
  assert.equal(res.additionalRequired, 3382);
  assert.equal(res.yearlySchedule.length, 6);
});

test('calculateFixedDeposit computes quarterly compound interest correctly', () => {
  const res = calculateFixedDeposit(100000, 7, 5, 4);
  // 100000 * (1 + 0.07/4)^20 = 141477.82 -> 141478
  assert.equal(res.principal, 100000);
  assert.equal(res.maturityValue, 141478);
  assert.equal(res.estimatedInterest, 41478);
});

test('calculateSIP and scenario comparison produce strictly ordered growth across 7%, 10%, 12%, 15%', () => {
  const sip = calculateSIP(5000, 12, 10);
  assert.equal(sip.totalInvested, 600000);
  assert.ok(sip.estimatedFinalValue > 1100000);
  assert.equal(sip.estimatedReturns, sip.estimatedFinalValue - sip.totalInvested);

  const scenarios = compareMonthlyInvestmentScenarios(500, 5);
  assert.equal(scenarios.length, 4);
  assert.ok(scenarios[0].finalValue < scenarios[1].finalValue);
  assert.ok(scenarios[1].finalValue < scenarios[2].finalValue);
  assert.ok(scenarios[2].finalValue < scenarios[3].finalValue);
});

test('computeGoalProgress computes percentage, remaining amount, and completion date', () => {
  const progress = computeGoalProgress(
    {
      id: 'g1',
      name: 'Laptop',
      presetType: 'Laptop',
      targetAmount: 60000,
      currentSavings: 20000,
      monthlyContribution: 5000,
      createdAt: '2026-11-01',
    },
    new Date('2026-11-14T00:00:00')
  );
  assert.equal(progress.remainingAmount, 40000);
  assert.equal(progress.monthsToComplete, 8);
  assert.equal(progress.progressPercent, 33.3);
});

test('parseTransactionLocally extracts amount, category, and description from natural language', () => {
  const tx1 = parseTransactionLocally('I spent ₹350 on lunch.', '2026-11-14');
  assert.ok(tx1);
  assert.equal(tx1.type, 'expense');
  assert.equal(tx1.amount, 350);
  assert.equal(tx1.category, 'Food & Dining');
  assert.equal(tx1.description, 'Lunch.');

  const tx2 = parseTransactionLocally('I spent ₹250 on dinner', '2026-11-14');
  assert.ok(tx2);
  assert.equal(tx2.amount, 250);
  assert.equal(tx2.category, 'Food & Dining');

  const tx3 = parseTransactionLocally('Received 45000 salary', '2026-11-14');
  assert.ok(tx3);
  assert.equal(tx3.type, 'income');
  assert.equal(tx3.amount, 45000);
  assert.equal(tx3.category, 'Salary');
});

test('isDuplicateTransaction identifies identical date, amount, type, and category/description', () => {
  const existing = [
    {
      id: 'tx-1',
      date: '2026-11-14',
      type: 'expense' as const,
      amount: 350,
      category: 'Food & Dining',
      description: 'Lunch with team',
    },
  ];

  // Exact match
  assert.ok(
    isDuplicateTransaction(existing, {
      date: '2026-11-14',
      type: 'expense',
      amount: 350,
      category: 'Food & Dining',
      description: 'Lunch with team',
    })
  );

  // Different date
  assert.equal(
    isDuplicateTransaction(existing, {
      date: '2026-11-15',
      type: 'expense',
      amount: 350,
      category: 'Food & Dining',
      description: 'Lunch with team',
    }),
    false
  );

  // Different amount
  assert.equal(
    isDuplicateTransaction(existing, {
      date: '2026-11-14',
      type: 'expense',
      amount: 450,
      category: 'Food & Dining',
      description: 'Lunch with team',
    }),
    false
  );
});

test('sanitizeCSVField protects against spreadsheet formula injection (=, +, -, @)', () => {
  assert.equal(sanitizeCSVField('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(sanitizeCSVField('+12345'), "'+12345");
  assert.equal(sanitizeCSVField('-cmd|...'), "'-cmd|...");
  assert.equal(sanitizeCSVField('@SUM'), "'@SUM");
  assert.equal(sanitizeCSVField('Normal Description'), 'Normal Description');
  assert.equal(sanitizeCSVField('Text with "quotes" and, commas'), `"Text with ""quotes"" and, commas"`);

  const csv = generateTransactionsCSV([
    {
      id: 'tx-1',
      date: '2026-11-01',
      type: 'expense',
      amount: 500,
      category: 'Food & Dining',
      description: 'Dinner, pizza & drinks',
    },
  ]);
  assert.ok(csv.includes('Date,Type,Category,Description,Amount (INR)'));
  assert.ok(csv.includes('"Dinner, pizza & drinks"'));
});

test('calculateFinancialHealthScore generates score 0-100 across 5 components with educational disclaimer', () => {
  const summary = computeMonthlySummary(DEMO_TRANSACTIONS, DEMO_BUDGETS, '2026-11', '2026-11-14');
  const health = calculateFinancialHealthScore(summary, DEMO_GOALS);
  assert.ok(health.overallScore >= 0 && health.overallScore <= 100);
  assert.equal(health.components.length, 5);
  assert.ok(health.disclaimer.includes('Educational indicator only'));
  assert.ok(['Excellent', 'Good', 'Fair', 'Needs Attention'].includes(health.grade));
});

test('computeGoalProgress calculates required monthly contribution when targetDate is provided', () => {
  const ref = new Date('2026-01-01T00:00:00');
  const progress = computeGoalProgress(
    {
      id: 'g-target',
      name: 'Europe Trip',
      presetType: 'Vacation',
      targetAmount: 120000,
      currentSavings: 20000,
      monthlyContribution: 0,
      targetDate: '2026-11-01',
      createdAt: '2026-01-01',
    },
    ref
  );
  assert.equal(progress.remainingAmount, 100000);
  // From Jan 2026 to Nov 2026 = 10 months diff -> required = 100000 / 10 = 10000/mo
  assert.equal(progress.requiredMonthlyContribution, 10000);
  assert.ok(progress.estimatedCompletionDate.includes('Nov 2026'));
});

test('extractDateFromText and parseTransactionLocally correctly parse user prompt: "I spent ₹850 on dinner with friends yesterday."', () => {
  const ref = '2026-11-17';
  const tx = parseTransactionLocally('I spent ₹850 on dinner with friends yesterday.', ref);
  assert.ok(tx);
  assert.equal(tx.amount, 850);
  assert.equal(tx.type, 'expense');
  assert.equal(tx.category, 'Food & Dining');
  assert.equal(tx.date, '2026-11-16');
  assert.equal(tx.description, 'Dinner with friends.');

  const txWithoutPeriod = parseTransactionLocally('I spent ₹850 on dinner with friends yesterday', ref);
  assert.ok(txWithoutPeriod);
  assert.equal(txWithoutPeriod.description, 'Dinner with friends');
  assert.equal(txWithoutPeriod.date, '2026-11-16');

  const res = extractDateFromText('I spent ₹850 on dinner with friends yesterday.', ref);
  assert.equal(res.date, '2026-11-16');
  assert.equal(res.hasExplicitDate, true);
  assert.equal(res.matchedPhrase?.toLowerCase(), 'yesterday');
});

test('extractDateFromText handles relative date expressions accurately', () => {
  const ref = '2026-11-17'; // Tuesday
  assert.deepEqual(extractDateFromText('Paid bill today', ref), {
    date: '2026-11-17',
    hasExplicitDate: true,
    matchedPhrase: 'today',
  });
  assert.deepEqual(extractDateFromText('Dinner yesterday', ref), {
    date: '2026-11-16',
    hasExplicitDate: true,
    matchedPhrase: 'yesterday',
  });
  assert.deepEqual(extractDateFromText('Grocery day before yesterday', ref), {
    date: '2026-11-15',
    hasExplicitDate: true,
    matchedPhrase: 'day before yesterday',
  });
  assert.deepEqual(extractDateFromText('Due tomorrow', ref), {
    date: '2026-11-18',
    hasExplicitDate: true,
    matchedPhrase: 'tomorrow',
  });
  assert.deepEqual(extractDateFromText('Bought shirt 2 days ago', ref), {
    date: '2026-11-15',
    hasExplicitDate: true,
    matchedPhrase: '2 days ago',
  });
  assert.deepEqual(extractDateFromText('Bus pass 5 days ago', ref), {
    date: '2026-11-12',
    hasExplicitDate: true,
    matchedPhrase: '5 days ago',
  });
  assert.deepEqual(extractDateFromText('Uber ride last week', ref), {
    date: '2026-11-10',
    hasExplicitDate: true,
    matchedPhrase: 'last week',
  });
  // 2026-11-17 is Tuesday. Last Monday is 2026-11-16. Last Friday is 2026-11-13.
  assert.deepEqual(extractDateFromText('Fuel last Monday', ref), {
    date: '2026-11-16',
    hasExplicitDate: true,
    matchedPhrase: 'last Monday',
  });
  assert.deepEqual(extractDateFromText('Club outing last Friday', ref), {
    date: '2026-11-13',
    hasExplicitDate: true,
    matchedPhrase: 'last Friday',
  });
  // Last Tuesday relative to Tuesday 17th is 7 days ago -> 2026-11-10
  assert.deepEqual(extractDateFromText('Lunch last Tuesday', ref), {
    date: '2026-11-10',
    hasExplicitDate: true,
    matchedPhrase: 'last Tuesday',
  });
});

test('extractDateFromText correctly handles month and year boundaries and leap years', () => {
  // Month boundary: Nov 1st -> yesterday is Oct 31st
  const nov1 = '2026-11-01';
  assert.equal(extractDateFromText('Coffee yesterday', nov1).date, '2026-10-31');
  assert.equal(extractDateFromText('Lunch 3 days ago', nov1).date, '2026-10-29');

  // Year boundary: Jan 1st 2026 -> yesterday is Dec 31st 2025
  const jan1 = '2026-01-01';
  assert.equal(extractDateFromText('Party yesterday', jan1).date, '2025-12-31');
  assert.equal(extractDateFromText('Dinner last week', jan1).date, '2025-12-25');
  assert.equal(extractDateFromText('Clothes 5 days ago', jan1).date, '2025-12-27');

  // Leap year boundary: March 1st 2024 (2024 is leap year) -> Feb 29 2024
  const leapMar1 = '2024-03-01';
  assert.equal(extractDateFromText('Medicine yesterday', leapMar1).date, '2024-02-29');

  // Non-leap year boundary: March 1st 2025 -> Feb 28 2025
  const nonLeapMar1 = '2025-03-01';
  assert.equal(extractDateFromText('Medicine yesterday', nonLeapMar1).date, '2025-02-28');
});

test('extractDateFromText handles explicit date formats correctly', () => {
  const ref = '2026-11-17';
  assert.equal(extractDateFromText('Dinner on 15 November 2026', ref).date, '2026-11-15');
  assert.equal(extractDateFromText('Flight booked 15th Nov 2026', ref).date, '2026-11-15');
  assert.equal(extractDateFromText('Hotel on November 15, 2026', ref).date, '2026-11-15');
  assert.equal(extractDateFromText('Doctor fee on 15/11/2026', ref).date, '2026-11-15');
  assert.equal(extractDateFromText('Toll tax on 2026-11-15', ref).date, '2026-11-15');
  // Explicit day and month without year assumes reference year
  assert.equal(extractDateFromText('Birthday gift on 15 November', ref).date, '2026-11-15');
});

test('extractDateFromText and parseTransactionLocally default to reference date when no date is mentioned', () => {
  const ref = '2026-11-17';
  const res = extractDateFromText('Spent 450 on snacks', ref);
  assert.equal(res.date, ref);
  assert.equal(res.hasExplicitDate, false);

  const tx = parseTransactionLocally('Spent 450 on snacks', ref);
  assert.ok(tx);
  assert.equal(tx.amount, 450);
  assert.equal(tx.date, ref);
});

test('addDaysToIsoDate correctly adds and subtracts days across months, leap years and years', () => {
  assert.equal(addDaysToIsoDate('2026-11-17', -1), '2026-11-16');
  assert.equal(addDaysToIsoDate('2026-11-17', 5), '2026-11-22');
  assert.equal(addDaysToIsoDate('2026-11-01', -1), '2026-10-31');
  assert.equal(addDaysToIsoDate('2026-01-01', -1), '2025-12-31');
  assert.equal(addDaysToIsoDate('2024-03-01', -1), '2024-02-29'); // Leap year
  assert.equal(addDaysToIsoDate('2025-03-01', -1), '2025-02-28'); // Non-leap year
});

