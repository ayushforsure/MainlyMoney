import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  initializeBackendSupabase,
  loadIsolatedServerEnv,
} from './serverEnv';

loadIsolatedServerEnv();

const backend = initializeBackendSupabase();
assert.equal(backend.mode, 'development', 'Integration tests must run only in development mode');
assert.equal(
  backend.supabaseUrl,
  'http://127.0.0.1:54321',
  'Integration tests must target only local Supabase (http://127.0.0.1:54321)'
);
assert.ok(backend.supabaseAdmin, 'Local supabaseAdmin client must be initialized');

const admin = backend.supabaseAdmin!;
const SUPABASE_URL = backend.supabaseUrl;
const ANON_KEY = backend.supabasePublishableKey;

function createUserClient(): SupabaseClient {
  return createClient(SUPABASE_URL, ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function createTempUser(params: {
  email: string;
  password: string;
  fullName: string;
  approve: boolean;
}): Promise<{ userId: string; client: SupabaseClient }> {
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: params.email,
    password: params.password,
    email_confirm: true,
    user_metadata: { full_name: params.fullName },
  });
  assert.ifError(createErr);
  assert.ok(created.user);

  const userId = created.user.id;
  if (params.approve) {
    const { error: approveErr } = await admin
      .from('profiles')
      .update({
        status: 'approved',
        approved_at: new Date().toISOString(),
      })
      .eq('id', userId);
    assert.ifError(approveErr);
  }

  const client = createUserClient();
  const { error: signInErr } = await client.auth.signInWithPassword({
    email: params.email,
    password: params.password,
  });
  assert.ifError(signInErr);

  return { userId, client };
}

test('Sprint 1 DB migration & atomic RPCs: accounts, transfers, credit repayments, concurrency, rollback, and RLS isolation', async () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = 'TestPassword123!';
  const createdUserIds: string[] = [];

  try {
    const userA = await createTempUser({
      email: `user-a-${suffix}@mainlymoney.local`,
      password,
      fullName: 'Test User A',
      approve: true,
    });
    createdUserIds.push(userA.userId);

    const userB = await createTempUser({
      email: `user-b-${suffix}@mainlymoney.local`,
      password,
      fullName: 'Test User B',
      approve: true,
    });
    createdUserIds.push(userB.userId);

    const userPending = await createTempUser({
      email: `user-pending-${suffix}@mainlymoney.local`,
      password,
      fullName: 'Pending User',
      approve: false,
    });
    createdUserIds.push(userPending.userId);

    // 1. Auth & approval gates
    const anonClient = createUserClient();
    const anonRes = await anonClient.rpc('create_money_account', {
      p_name: 'Unauth Bank',
      p_type: 'bank',
      p_opening_balance: 1000,
    });
    assert.ok(anonRes.error, 'Unauthenticated RPC call must fail');

    const pendingRes = await userPending.client.rpc('create_money_account', {
      p_name: 'Pending Bank',
      p_type: 'bank',
      p_opening_balance: 1000,
    });
    assert.ok(pendingRes.error, 'Unapproved user RPC call must fail');
    assert.match(pendingRes.error.message, /approval required/i);

    // Direct call to internal helper must be blocked
    const directHelperRes = await userA.client.rpc('_mm_record_transfer_internal', {
      p_source_account_id: userA.userId,
      p_destination_account_id: userB.userId,
      p_amount: 100,
      p_date: '2026-12-04',
      p_description: 'Bypass attempt',
      p_sub_type: 'transfer',
      p_category: 'Transfer',
      p_is_demo: false,
      p_idempotency_key: null,
    });
    assert.ok(directHelperRes.error, 'Direct internal helper call must be rejected');

    // 2. Create all 5 account types + verify opening_balance, institution, and atomic default swap
    const bankRes = await userA.client.rpc('create_money_account', {
      p_name: 'Primary Checking',
      p_type: 'bank',
      p_opening_balance: 25000,
      p_institution: 'HDFC Bank',
      p_is_default: true,
    });
    assert.ifError(bankRes.error);
    const bank = bankRes.data;
    assert.equal(bank.type, 'bank');
    assert.equal(bank.institution, 'HDFC Bank');
    assert.equal(Number(bank.opening_balance), 25000);
    assert.equal(Number(bank.current_balance), 25000);
    assert.equal(bank.is_default, true);

    const savingsRes = await userA.client.rpc('create_money_account', {
      p_name: 'High Yield Savings',
      p_type: 'savings',
      p_opening_balance: 50000,
      p_institution: 'SBI',
      p_is_default: false,
    });
    assert.ifError(savingsRes.error);
    const savings = savingsRes.data;
    assert.equal(savings.type, 'savings');
    assert.equal(Number(savings.opening_balance), 50000);

    const cashRes = await userA.client.rpc('create_money_account', {
      p_name: 'Cash Wallet',
      p_type: 'cash',
      p_opening_balance: 3000,
      p_is_default: true, // should atomically swap default away from bank
    });
    assert.ifError(cashRes.error);
    const cash = cashRes.data;
    assert.equal(cash.is_default, true);

    const { data: bankAfterDefaultSwap } = await userA.client
      .from('money_accounts')
      .select('is_default')
      .eq('id', bank.id)
      .single();
    assert.equal(bankAfterDefaultSwap?.is_default, false);

    const cardRes = await userA.client.rpc('create_money_account', {
      p_name: 'Coral Credit Card',
      p_type: 'credit_card',
      p_opening_balance: 2000,
      p_institution: 'ICICI Bank',
      p_credit_limit: 50000,
      p_billing_cycle_day: 15,
    });
    assert.ifError(cardRes.error);
    const card = cardRes.data;
    assert.equal(Number(card.current_balance), 2000);
    assert.equal(Number(card.credit_limit), 50000);

    const otherRes = await userA.client.rpc('create_money_account', {
      p_name: 'UPI Wallet',
      p_type: 'other',
      p_opening_balance: 1500,
      p_institution: 'Paytm',
    });
    assert.ifError(otherRes.error);
    const otherAcct = otherRes.data;
    assert.equal(otherAcct.type, 'other');

    // Invalid account creation checks
    const negAccount = await userA.client.rpc('create_money_account', {
      p_name: 'Invalid Negative',
      p_type: 'bank',
      p_opening_balance: -100,
    });
    assert.ok(negAccount.error);

    const cardNoLimit = await userA.client.rpc('create_money_account', {
      p_name: 'Invalid Card',
      p_type: 'credit_card',
      p_opening_balance: 0,
      p_credit_limit: 0,
    });
    assert.ok(cardNoLimit.error);

    // 3. Standard transactions: expense, income, credit card purchase, rollback on failure
    const exp1 = await userA.client.rpc('record_standard_transaction', {
      p_account_id: bank.id,
      p_type: 'expense',
      p_amount: 1200,
      p_category: 'Food & Dining',
      p_description: 'Team lunch',
      p_date: '2026-12-04',
    });
    assert.ifError(exp1.error);

    const inc1 = await userA.client.rpc('record_standard_transaction', {
      p_account_id: bank.id,
      p_type: 'income',
      p_amount: 5000,
      p_category: 'Freelance',
      p_description: 'Client milestone',
      p_date: '2026-12-04',
    });
    assert.ifError(inc1.error);

    const cardExp = await userA.client.rpc('record_standard_transaction', {
      p_account_id: card.id,
      p_type: 'expense',
      p_amount: 4500,
      p_category: 'Shopping',
      p_description: 'Keyboard',
      p_date: '2026-12-04',
    });
    assert.ifError(cardExp.error);

    // Verify balances: bank = 25000 - 1200 + 5000 = 28800, card debt = 2000 + 4500 = 6500
    const checkBalances = async () => {
      const { data, error } = await userA.client
        .from('money_accounts')
        .select('id, current_balance, opening_balance, is_archived, is_default')
        .in('id', [bank.id, savings.id, cash.id, card.id, otherAcct.id]);
      assert.ifError(error);
      return new Map((data || []).map((r) => [r.id, r]));
    };

    let map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 28800);
    assert.equal(Number(map.get(bank.id)?.opening_balance), 25000); // opening_balance preserved
    assert.equal(Number(map.get(card.id)?.current_balance), 6500);

    // Reject & rollback on insufficient funds and credit limit breach
    const overdraft = await userA.client.rpc('record_standard_transaction', {
      p_account_id: bank.id,
      p_type: 'expense',
      p_amount: 999999,
      p_category: 'Shopping',
      p_description: 'Should fail',
      p_date: '2026-12-04',
    });
    assert.ok(overdraft.error);
    assert.match(overdraft.error.message, /Insufficient balance/i);

    const overlimit = await userA.client.rpc('record_standard_transaction', {
      p_account_id: card.id,
      p_type: 'expense',
      p_amount: 45000,
      p_category: 'Shopping',
      p_description: 'Exceeds 50000 limit',
      p_date: '2026-12-04',
    });
    assert.ok(overlimit.error);
    assert.match(overlimit.error.message, /exceeds credit limit/i);

    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 28800);
    assert.equal(Number(map.get(card.id)?.current_balance), 6500);

    // 4. Edit standard transaction (amount change + account move) & delete reversal
    const editTxRes = await userA.client.rpc('edit_standard_transaction', {
      p_transaction_id: exp1.data.id,
      p_account_id: cash.id, // move from bank to cash, change 1200 -> 2000
      p_type: 'expense',
      p_amount: 2000,
      p_category: 'Food & Dining',
      p_description: 'Team dinner',
      p_date: '2026-12-04',
    });
    assert.ifError(editTxRes.error);
    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 30000); // +1200 restored
    assert.equal(Number(map.get(cash.id)?.current_balance), 1000); // 3000 - 2000

    const delTxRes = await userA.client.rpc('delete_transaction_atomic', {
      p_transaction_id: exp1.data.id,
    });
    assert.ifError(delTxRes.error);
    assert.equal(delTxRes.data, true);
    map = await checkBalances();
    assert.equal(Number(map.get(cash.id)?.current_balance), 3000); // restored

    // 5. Transfers & credit card repayments + rollback + edit + delete
    const trRes = await userA.client.rpc('record_transfer', {
      p_source_account_id: bank.id,
      p_destination_account_id: savings.id,
      p_amount: 4000,
      p_date: '2026-12-04',
      p_description: 'Monthly savings sweep',
    });
    assert.ifError(trRes.error);
    assert.equal(trRes.data.transaction_sub_type, 'transfer');
    assert.equal(trRes.data.account_id, bank.id);
    assert.equal(trRes.data.destination_account_id, savings.id);

    const repayRes = await userA.client.rpc('record_credit_card_repayment', {
      p_source_account_id: bank.id,
      p_credit_card_account_id: card.id,
      p_amount: 3500,
      p_date: '2026-12-04',
      p_description: 'ICICI bill payment',
    });
    assert.ifError(repayRes.error);
    assert.equal(repayRes.data.transaction_sub_type, 'credit_repayment');

    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 22500); // 30000 - 4000 - 3500
    assert.equal(Number(map.get(savings.id)?.current_balance), 54000); // 50000 + 4000
    assert.equal(Number(map.get(card.id)?.current_balance), 3000); // 6500 - 3500

    // Reject same-account transfer, insufficient transfer, and card over-repayment (rollback both sides!)
    const selfTransfer = await userA.client.rpc('record_transfer', {
      p_source_account_id: bank.id,
      p_destination_account_id: bank.id,
      p_amount: 500,
      p_date: '2026-12-04',
    });
    assert.ok(selfTransfer.error);

    const overTransfer = await userA.client.rpc('record_transfer', {
      p_source_account_id: bank.id,
      p_destination_account_id: savings.id,
      p_amount: 999999,
      p_date: '2026-12-04',
    });
    assert.ok(overTransfer.error);

    const overRepay = await userA.client.rpc('record_credit_card_repayment', {
      p_source_account_id: bank.id,
      p_credit_card_account_id: card.id,
      p_amount: 4000, // card debt is only 3000
      p_date: '2026-12-04',
    });
    assert.ok(overRepay.error);

    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 22500);
    assert.equal(Number(map.get(savings.id)?.current_balance), 54000);
    assert.equal(Number(map.get(card.id)?.current_balance), 3000);

    // Edit transfer: move 4000 bank->savings to 2500 bank->cash
    const editTrRes = await userA.client.rpc('edit_transfer', {
      p_transaction_id: trRes.data.id,
      p_source_account_id: bank.id,
      p_destination_account_id: cash.id,
      p_amount: 2500,
      p_date: '2026-12-04',
      p_description: 'Moved to cash instead',
    });
    assert.ifError(editTrRes.error);
    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 24000); // 22500 + 4000 - 2500
    assert.equal(Number(map.get(savings.id)?.current_balance), 50000); // 54000 - 4000
    assert.equal(Number(map.get(cash.id)?.current_balance), 5500); // 3000 + 2500

    // Delete edited transfer -> restores bank=26500, cash=3000
    const delTrRes = await userA.client.rpc('delete_transaction_atomic', {
      p_transaction_id: trRes.data.id,
    });
    assert.ifError(delTrRes.error);
    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 26500);
    assert.equal(Number(map.get(cash.id)?.current_balance), 3000);

    // 6. Idempotency & concurrent execution safety
    const idemKey = `idem-${suffix}`;
    const [idem1, idem2] = await Promise.all([
      userA.client.rpc('record_standard_transaction', {
        p_account_id: otherAcct.id,
        p_type: 'expense',
        p_amount: 250,
        p_category: 'Transportation',
        p_description: 'Metro top-up',
        p_date: '2026-12-04',
        p_idempotency_key: idemKey,
      }),
      userA.client.rpc('record_standard_transaction', {
        p_account_id: otherAcct.id,
        p_type: 'expense',
        p_amount: 250,
        p_category: 'Transportation',
        p_description: 'Metro top-up',
        p_date: '2026-12-04',
        p_idempotency_key: idemKey,
      }),
    ]);
    assert.ifError(idem1.error);
    assert.ifError(idem2.error);
    assert.equal(idem1.data.id, idem2.data.id);

    map = await checkBalances();
    assert.equal(Number(map.get(otherAcct.id)?.current_balance), 1250); // deducted ONCE, not twice

    // Concurrent transfers (5 x 500 from bank to cash)
    const concurrentTransfers = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        userA.client.rpc('record_transfer', {
          p_source_account_id: bank.id,
          p_destination_account_id: cash.id,
          p_amount: 500,
          p_date: '2026-12-04',
          p_description: `Concurrent transfer ${i + 1}`,
        })
      )
    );
    for (const r of concurrentTransfers) {
      assert.ifError(r.error);
    }
    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 24000); // 26500 - 2500
    assert.equal(Number(map.get(cash.id)?.current_balance), 5500); // 3000 + 2500

    // Concurrent delete of same transaction -> only one succeeds, balance reversed once
    const targetTxId = concurrentTransfers[0].data.id;
    const [del1, del2] = await Promise.all([
      userA.client.rpc('delete_transaction_atomic', { p_transaction_id: targetTxId }),
      userA.client.rpc('delete_transaction_atomic', { p_transaction_id: targetTxId }),
    ]);
    const successes = [del1, del2].filter((r) => !r.error && r.data === true);
    const failures = [del1, del2].filter((r) => Boolean(r.error));
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);

    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 24500);
    assert.equal(Number(map.get(cash.id)?.current_balance), 5000);

    // 7. Archive & metadata update check (current_balance must stay untouched)
    const updAcct = await userA.client.rpc('update_money_account', {
      p_account_id: bank.id,
      p_name: 'HDFC Salary',
      p_type: 'bank',
      p_institution: 'HDFC Bank Ltd',
      p_is_default: false,
    });
    assert.ifError(updAcct.error);
    assert.equal(updAcct.data.name, 'HDFC Salary');
    assert.equal(Number(updAcct.data.current_balance), 24500);

    const archCash = await userA.client.rpc('archive_money_account', {
      p_account_id: cash.id,
      p_is_archived: true,
    });
    assert.ifError(archCash.error);
    assert.equal(archCash.data.is_archived, true);
    assert.equal(archCash.data.is_default, false);

    // Transactions into archived account must fail
    const archivedSpend = await userA.client.rpc('record_standard_transaction', {
      p_account_id: cash.id,
      p_type: 'expense',
      p_amount: 100,
      p_category: 'Other',
      p_description: 'Archived test',
      p_date: '2026-12-04',
    });
    assert.ok(archivedSpend.error);

    // 8. Cross-user isolation & RLS
    const bAccounts = await userB.client.from('money_accounts').select('id');
    assert.ifError(bAccounts.error);
    assert.equal(bAccounts.data?.length, 0);

    const bTx = await userB.client.from('transactions').select('id');
    assert.ifError(bTx.error);
    assert.equal(bTx.data?.length, 0);

    const bAcctCreate = await userB.client.rpc('create_money_account', {
      p_name: 'User B Bank',
      p_type: 'bank',
      p_opening_balance: 10000,
    });
    assert.ifError(bAcctCreate.error);

    const crossSpend = await userB.client.rpc('record_standard_transaction', {
      p_account_id: bank.id, // User A's account
      p_type: 'expense',
      p_amount: 500,
      p_category: 'Other',
      p_description: 'Cross-tenant attack',
      p_date: '2026-12-04',
    });
    assert.ok(crossSpend.error);

    const crossTransfer = await userB.client.rpc('record_transfer', {
      p_source_account_id: bAcctCreate.data.id,
      p_destination_account_id: bank.id, // User A's account
      p_amount: 500,
      p_date: '2026-12-04',
    });
    assert.ok(crossTransfer.error);

    const crossDelete = await userB.client.rpc('delete_transaction_atomic', {
      p_transaction_id: inc1.data.id, // User A's transaction
    });
    assert.ok(crossDelete.error);

    // Confirm User A & User B balances untouched after rejected cross-user attempts
    map = await checkBalances();
    assert.equal(Number(map.get(bank.id)?.current_balance), 24500);
    const { data: bCheck } = await userB.client
      .from('money_accounts')
      .select('current_balance')
      .eq('id', bAcctCreate.data.id)
      .single();
    assert.equal(Number(bCheck?.current_balance), 10000);
  } finally {
    for (const uid of createdUserIds) {
      await admin.auth.admin.deleteUser(uid);
    }
  }
});
