-- ==============================================================================
-- MainlyMoney Sprint 1: Financial Accounts Extensions & Atomic Transaction/Transfer RPCs
-- Target Database: Local/Target Supabase PostgreSQL (PG 15+)
-- Features:
--   1. Add `institution` and `opening_balance` to `public.money_accounts`
--      (backfilling `opening_balance = current_balance` for pre-existing rows)
--   2. Extend `money_accounts.type` to ('bank', 'cash', 'credit_card', 'savings', 'other')
--   3. Add optional `idempotency_key` on `public.transactions` to prevent duplicate
--      balance application on client retries
--   4. Atomic, deadlock-safe PostgreSQL RPCs (SECURITY INVOKER + explicit auth/approval
--      checks + row-level FOR UPDATE locking) for:
--        - create_money_account / update_money_account / archive_money_account
--        - record_standard_transaction / edit_standard_transaction
--        - record_transfer / edit_transfer
--        - record_credit_card_repayment
--        - delete_transaction_atomic
-- Characteristics: Additive, idempotent, non-destructive, preserves existing balances.
-- Migration Version: 20261204000000
-- ==============================================================================

-- ==============================================================================
-- 1. EXTEND MONEY_ACCOUNTS COLUMNS & CONSTRAINTS
-- ==============================================================================
alter table public.money_accounts
  add column if not exists institution text;

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'money_accounts'
      and column_name = 'opening_balance'
  ) then
    alter table public.money_accounts
      add column opening_balance numeric(12, 2);

    -- Preserve pre-existing account balances as their initial opening baseline
    update public.money_accounts
      set opening_balance = current_balance
      where opening_balance is null;

    alter table public.money_accounts
      alter column opening_balance set default 0.00,
      alter column opening_balance set not null;
  end if;
end;
$$;

-- Replace inline type check constraint with extended set ('bank', 'cash', 'credit_card', 'savings', 'other')
do $$
declare
  v_conname text;
begin
  alter table public.money_accounts drop constraint if exists money_accounts_type_check;
  alter table public.money_accounts drop constraint if exists chk_money_accounts_valid_type;

  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_attribute a on a.attrelid = t.oid and a.attnum = any(c.conkey)
    where n.nspname = 'public'
      and t.relname = 'money_accounts'
      and c.contype = 'c'
      and array_length(c.conkey, 1) = 1
      and a.attname = 'type'
  loop
    execute format('alter table public.money_accounts drop constraint %I', v_conname);
  end loop;

  alter table public.money_accounts
    add constraint chk_money_accounts_valid_type
    check (type in ('bank', 'cash', 'credit_card', 'savings', 'other'));
end;
$$;

-- Update bank/cash/savings/other and credit_card balance + opening_balance rules
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'chk_money_accounts_bank_cash_rules') then
    alter table public.money_accounts drop constraint chk_money_accounts_bank_cash_rules;
  end if;

  if exists (select 1 from pg_constraint where conname = 'chk_money_accounts_non_credit_rules') then
    alter table public.money_accounts drop constraint chk_money_accounts_non_credit_rules;
  end if;

  alter table public.money_accounts
    add constraint chk_money_accounts_non_credit_rules
    check (
      type = 'credit_card' or (
        current_balance >= 0 and
        opening_balance >= 0 and
        credit_limit is null and
        billing_cycle_day is null
      )
    );

  if exists (select 1 from pg_constraint where conname = 'chk_money_accounts_credit_card_rules') then
    alter table public.money_accounts drop constraint chk_money_accounts_credit_card_rules;
  end if;

  alter table public.money_accounts
    add constraint chk_money_accounts_credit_card_rules
    check (
      type != 'credit_card' or (
        credit_limit is not null and
        credit_limit > 0 and
        current_balance >= 0 and
        current_balance <= credit_limit and
        opening_balance >= 0 and
        opening_balance <= credit_limit
      )
    );
end;
$$;

create index if not exists idx_money_accounts_user_institution
  on public.money_accounts(user_id, institution)
  where institution is not null;

-- ==============================================================================
-- 2. TRANSACTION IDEMPOTENCY EXTENSION
-- Prevents duplicate balance application if a client retries a timed-out RPC.
-- ==============================================================================
alter table public.transactions
  add column if not exists idempotency_key text;

create unique index if not exists idx_transactions_user_idempotency
  on public.transactions(user_id, idempotency_key)
  where idempotency_key is not null;

-- Ensure authenticated role has explicit table privileges alongside RLS
grant select, insert, update, delete on public.transactions to authenticated;
grant select, insert, update, delete on public.money_accounts to authenticated;

-- ==============================================================================
-- 3. INTERNAL ATOMIC BALANCE HELPER
-- Cash-flow sign convention:
--   - For bank/cash/savings/other: balance = current_balance + cash_flow_delta
--   - For credit_card (debt owed): balance = current_balance - cash_flow_delta
--     (expense = -amount -> debt increases; repayment/income = +amount -> debt decreases)
-- ==============================================================================
create or replace function public._mm_apply_account_cash_flow(
  p_account public.money_accounts,
  p_cash_flow_delta numeric
)
returns numeric
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_next_balance numeric(12, 2);
begin
  if current_setting('mainlymoney.rpc_active', true) is distinct from '1' then
    raise exception 'Direct invocation of internal balance helper is not permitted.';
  end if;

  if p_account.type = 'credit_card' then
    v_next_balance := round(p_account.current_balance - p_cash_flow_delta, 2);
    if v_next_balance < 0 then
      raise exception 'Credit card balance cannot become negative (repayment or refund exceeds outstanding debt on "%").', p_account.name;
    end if;
    if p_account.credit_limit is not null and v_next_balance > p_account.credit_limit then
      raise exception 'Operation exceeds credit limit of % on "%".', p_account.credit_limit, p_account.name;
    end if;
  else
    v_next_balance := round(p_account.current_balance + p_cash_flow_delta, 2);
    if v_next_balance < 0 then
      raise exception 'Insufficient balance in account "%".', p_account.name;
    end if;
  end if;

  update public.money_accounts
    set current_balance = v_next_balance
    where id = p_account.id
      and user_id = p_account.user_id;

  return v_next_balance;
end;
$$;

-- ==============================================================================
-- 4. ACCOUNT MANAGEMENT RPCs
-- ==============================================================================
create or replace function public.create_money_account(
  p_name text,
  p_type text,
  p_opening_balance numeric default 0.00,
  p_institution text default null,
  p_credit_limit numeric default null,
  p_billing_cycle_day integer default null,
  p_is_default boolean default false
)
returns public.money_accounts
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_clean_inst text := nullif(btrim(coalesce(p_institution, '')), '');
  v_opening numeric(12, 2) := round(coalesce(p_opening_balance, 0.00), 2);
  v_limit numeric(12, 2);
  v_cycle integer;
  v_created public.money_accounts;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to create financial accounts.';
  end if;
  if v_clean_name = '' then
    raise exception 'Account name is required.';
  end if;
  if p_type not in ('bank', 'cash', 'credit_card', 'savings', 'other') then
    raise exception 'Invalid account type: %', p_type;
  end if;
  if v_opening < 0 then
    raise exception 'Opening balance cannot be negative.';
  end if;

  if p_type = 'credit_card' then
    if p_credit_limit is null or p_credit_limit <= 0 then
      raise exception 'Credit cards require a positive credit limit.';
    end if;
    v_limit := round(p_credit_limit, 2);
    if v_opening > v_limit then
      raise exception 'Opening credit card balance cannot exceed credit limit.';
    end if;
    if p_billing_cycle_day is not null and (p_billing_cycle_day < 1 or p_billing_cycle_day > 31) then
      raise exception 'Billing cycle day must be between 1 and 31.';
    end if;
    v_cycle := p_billing_cycle_day;
  else
    v_limit := null;
    v_cycle := null;
  end if;

  if coalesce(p_is_default, false) then
    update public.money_accounts
      set is_default = false
      where user_id = v_user_id
        and is_default = true
        and is_archived = false;
  end if;

  insert into public.money_accounts (
    user_id,
    name,
    type,
    institution,
    opening_balance,
    current_balance,
    credit_limit,
    billing_cycle_day,
    is_default,
    is_archived
  )
  values (
    v_user_id,
    v_clean_name,
    p_type,
    v_clean_inst,
    v_opening,
    v_opening,
    v_limit,
    v_cycle,
    coalesce(p_is_default, false),
    false
  )
  returning * into v_created;

  return v_created;
end;
$$;

create or replace function public.update_money_account(
  p_account_id uuid,
  p_name text,
  p_type text,
  p_institution text default null,
  p_credit_limit numeric default null,
  p_billing_cycle_day integer default null,
  p_is_default boolean default false
)
returns public.money_accounts
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing public.money_accounts;
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_clean_inst text := nullif(btrim(coalesce(p_institution, '')), '');
  v_limit numeric(12, 2);
  v_cycle integer;
  v_updated public.money_accounts;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to update financial accounts.';
  end if;
  if v_clean_name = '' then
    raise exception 'Account name is required.';
  end if;
  if p_type not in ('bank', 'cash', 'credit_card', 'savings', 'other') then
    raise exception 'Invalid account type: %', p_type;
  end if;

  select * into v_existing
  from public.money_accounts
  where id = p_account_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Account not found or access denied.';
  end if;

  if v_existing.is_archived and coalesce(p_is_default, false) then
    raise exception 'Archived accounts cannot be set as default.';
  end if;

  if p_type = 'credit_card' then
    if p_credit_limit is null or p_credit_limit <= 0 then
      raise exception 'Credit cards require a positive credit limit.';
    end if;
    v_limit := round(p_credit_limit, 2);
    if v_existing.current_balance > v_limit then
      raise exception 'Credit limit cannot be lower than current outstanding balance (%).', v_existing.current_balance;
    end if;
    if v_existing.opening_balance > v_limit then
      raise exception 'Credit limit cannot be lower than account opening balance (%).', v_existing.opening_balance;
    end if;
    if p_billing_cycle_day is not null and (p_billing_cycle_day < 1 or p_billing_cycle_day > 31) then
      raise exception 'Billing cycle day must be between 1 and 31.';
    end if;
    v_cycle := p_billing_cycle_day;
  else
    v_limit := null;
    v_cycle := null;
  end if;

  if coalesce(p_is_default, false) then
    update public.money_accounts
      set is_default = false
      where user_id = v_user_id
        and id <> p_account_id
        and is_default = true
        and is_archived = false;
  end if;

  update public.money_accounts
    set
      name = v_clean_name,
      type = p_type,
      institution = v_clean_inst,
      credit_limit = v_limit,
      billing_cycle_day = v_cycle,
      is_default = coalesce(p_is_default, false)
    where id = p_account_id
      and user_id = v_user_id
  returning * into v_updated;

  return v_updated;
end;
$$;

create or replace function public.archive_money_account(
  p_account_id uuid,
  p_is_archived boolean default true
)
returns public.money_accounts
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing public.money_accounts;
  v_updated public.money_accounts;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to archive financial accounts.';
  end if;

  select * into v_existing
  from public.money_accounts
  where id = p_account_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Account not found or access denied.';
  end if;

  update public.money_accounts
    set
      is_archived = coalesce(p_is_archived, true),
      is_default = case when coalesce(p_is_archived, true) then false else is_default end
    where id = p_account_id
      and user_id = v_user_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- ==============================================================================
-- 5. ATOMIC STANDARD TRANSACTION RPCs
-- ==============================================================================
create or replace function public.record_standard_transaction(
  p_account_id uuid,
  p_type text,
  p_amount numeric,
  p_category text,
  p_description text,
  p_date date,
  p_is_demo boolean default false,
  p_idempotency_key text default null
)
returns public.transactions
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_existing_tx public.transactions;
  v_account public.money_accounts;
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0), 2);
  v_delta numeric(12, 2);
  v_created public.transactions;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to record transactions.';
  end if;
  if p_account_id is null then
    raise exception 'A valid account is required.';
  end if;
  if p_type not in ('expense', 'income') then
    raise exception 'Transaction type must be expense or income.';
  end if;
  if v_amount <= 0 then
    raise exception 'Transaction amount must be greater than zero.';
  end if;
  if btrim(coalesce(p_category, '')) = '' then
    raise exception 'Category is required.';
  end if;
  if btrim(coalesce(p_description, '')) = '' then
    raise exception 'Description is required.';
  end if;
  if p_date is null then
    raise exception 'Transaction date is required.';
  end if;

  if v_clean_key is not null then
    perform pg_advisory_xact_lock(hashtext(v_user_id::text || ':' || v_clean_key));
    select * into v_existing_tx
    from public.transactions
    where user_id = v_user_id
      and idempotency_key = v_clean_key;
    if found then
      return v_existing_tx;
    end if;
  end if;

  select * into v_account
  from public.money_accounts
  where id = p_account_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Account not found or access denied.';
  end if;
  if v_account.is_archived then
    raise exception 'Cannot record new transactions on archived account "%".', v_account.name;
  end if;

  perform set_config('mainlymoney.rpc_active', '1', true);
  v_delta := case when p_type = 'income' then v_amount else -v_amount end;
  perform public._mm_apply_account_cash_flow(v_account, v_delta);

  insert into public.transactions (
    user_id,
    account_id,
    destination_account_id,
    transaction_sub_type,
    type,
    amount,
    category,
    description,
    date,
    is_demo,
    idempotency_key
  )
  values (
    v_user_id,
    p_account_id,
    null,
    'standard',
    p_type,
    v_amount,
    btrim(p_category),
    btrim(p_description),
    p_date,
    coalesce(p_is_demo, false),
    v_clean_key
  )
  returning * into v_created;

  return v_created;
end;
$$;

create or replace function public.edit_standard_transaction(
  p_transaction_id uuid,
  p_account_id uuid,
  p_type text,
  p_amount numeric,
  p_category text,
  p_description text,
  p_date date
)
returns public.transactions
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_old_tx public.transactions;
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0), 2);
  v_acct_row public.money_accounts;
  v_old_acct public.money_accounts;
  v_new_acct public.money_accounts;
  v_old_reverse_delta numeric(12, 2);
  v_new_delta numeric(12, 2);
  v_updated public.transactions;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to edit transactions.';
  end if;
  if p_type not in ('expense', 'income') then
    raise exception 'Transaction type must be expense or income.';
  end if;
  if v_amount <= 0 then
    raise exception 'Transaction amount must be greater than zero.';
  end if;
  if btrim(coalesce(p_category, '')) = '' or btrim(coalesce(p_description, '')) = '' or p_date is null then
    raise exception 'Category, description, and date are required.';
  end if;

  -- Lock transaction row first to prevent concurrent double-reversal
  select * into v_old_tx
  from public.transactions
  where id = p_transaction_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Transaction not found or access denied.';
  end if;
  if v_old_tx.transaction_sub_type <> 'standard' then
    raise exception 'Transfer and repayment entries must be edited with edit_transfer.';
  end if;
  if v_old_tx.account_id is not null and p_account_id is null then
    raise exception 'Account cannot be removed from an account-linked transaction.';
  end if;

  -- Lock all involved accounts in deterministic UUID order to prevent deadlocks
  for v_acct_row in
    select *
    from public.money_accounts
    where user_id = v_user_id
      and id in (v_old_tx.account_id, p_account_id)
    order by id asc
    for update
  loop
    if v_acct_row.id = v_old_tx.account_id then
      v_old_acct := v_acct_row;
    end if;
    if v_acct_row.id = p_account_id then
      v_new_acct := v_acct_row;
    end if;
  end loop;

  if v_old_tx.account_id is not null and v_old_acct.id is null then
    raise exception 'Original account not found or access denied.';
  end if;
  if p_account_id is not null and v_new_acct.id is null then
    raise exception 'Target account not found or access denied.';
  end if;
  if p_account_id is not null and v_new_acct.is_archived and p_account_id is distinct from v_old_tx.account_id then
    raise exception 'Cannot move transaction to archived account "%".', v_new_acct.name;
  end if;

  v_old_reverse_delta := case when v_old_tx.type = 'income' then -v_old_tx.amount else v_old_tx.amount end;
  v_new_delta := case when p_type = 'income' then v_amount else -v_amount end;

  perform set_config('mainlymoney.rpc_active', '1', true);

  if v_old_tx.account_id is not null and p_account_id = v_old_tx.account_id then
    -- Net single update on the same account avoids false intermediate negative failure
    perform public._mm_apply_account_cash_flow(v_old_acct, v_old_reverse_delta + v_new_delta);
  else
    if v_old_tx.account_id is not null then
      perform public._mm_apply_account_cash_flow(v_old_acct, v_old_reverse_delta);
    end if;
    if p_account_id is not null then
      perform public._mm_apply_account_cash_flow(v_new_acct, v_new_delta);
    end if;
  end if;

  update public.transactions
    set
      account_id = p_account_id,
      type = p_type,
      amount = v_amount,
      category = btrim(p_category),
      description = btrim(p_description),
      date = p_date,
      is_demo = false
    where id = p_transaction_id
      and user_id = v_user_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- ==============================================================================
-- 6. ATOMIC TRANSFER & CREDIT REPAYMENT RPCs
-- ==============================================================================
create or replace function public._mm_record_transfer_internal(
  p_source_account_id uuid,
  p_destination_account_id uuid,
  p_amount numeric,
  p_date date,
  p_description text,
  p_sub_type text,
  p_category text,
  p_is_demo boolean,
  p_idempotency_key text
)
returns public.transactions
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_existing_tx public.transactions;
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0), 2);
  v_acct_row public.money_accounts;
  v_source public.money_accounts;
  v_dest public.money_accounts;
  v_created public.transactions;
begin
  if current_setting('mainlymoney.rpc_active', true) is distinct from '1' then
    raise exception 'Direct invocation of internal transfer helper is not permitted.';
  end if;
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to record transfers.';
  end if;
  if p_source_account_id is null or p_destination_account_id is null then
    raise exception 'Source and destination accounts are required.';
  end if;
  if p_source_account_id = p_destination_account_id then
    raise exception 'Source and destination accounts must be distinct.';
  end if;
  if v_amount <= 0 then
    raise exception 'Transfer amount must be greater than zero.';
  end if;
  if p_date is null then
    raise exception 'Transfer date is required.';
  end if;

  if v_clean_key is not null then
    perform pg_advisory_xact_lock(hashtext(v_user_id::text || ':' || v_clean_key));
    select * into v_existing_tx
    from public.transactions
    where user_id = v_user_id
      and idempotency_key = v_clean_key;
    if found then
      return v_existing_tx;
    end if;
  end if;

  -- Lock both accounts in deterministic UUID order to prevent deadlocks
  for v_acct_row in
    select *
    from public.money_accounts
    where user_id = v_user_id
      and id in (p_source_account_id, p_destination_account_id)
    order by id asc
    for update
  loop
    if v_acct_row.id = p_source_account_id then
      v_source := v_acct_row;
    elsif v_acct_row.id = p_destination_account_id then
      v_dest := v_acct_row;
    end if;
  end loop;

  if v_source.id is null or v_dest.id is null then
    raise exception 'One or both accounts were not found or belong to another user.';
  end if;
  if v_source.is_archived then
    raise exception 'Cannot transfer from archived account "%".', v_source.name;
  end if;
  if v_dest.is_archived then
    raise exception 'Cannot transfer to archived account "%".', v_dest.name;
  end if;

  if p_sub_type = 'credit_repayment' then
    if v_source.type = 'credit_card' then
      raise exception 'Credit card repayment source must be a bank, savings, cash, or other funded account.';
    end if;
    if v_dest.type <> 'credit_card' then
      raise exception 'Credit card repayment destination must be a credit card account.';
    end if;
  end if;

  -- Source loses cash flow (-v_amount); destination gains cash flow (+v_amount)
  perform public._mm_apply_account_cash_flow(v_source, -v_amount);
  perform public._mm_apply_account_cash_flow(v_dest, v_amount);

  insert into public.transactions (
    user_id,
    account_id,
    destination_account_id,
    transaction_sub_type,
    type,
    amount,
    category,
    description,
    date,
    is_demo,
    idempotency_key
  )
  values (
    v_user_id,
    p_source_account_id,
    p_destination_account_id,
    p_sub_type,
    'expense',
    v_amount,
    p_category,
    coalesce(nullif(btrim(coalesce(p_description, '')), ''), p_category),
    p_date,
    coalesce(p_is_demo, false),
    v_clean_key
  )
  returning * into v_created;

  return v_created;
end;
$$;

create or replace function public.record_transfer(
  p_source_account_id uuid,
  p_destination_account_id uuid,
  p_amount numeric,
  p_date date,
  p_description text default 'Account Transfer',
  p_is_demo boolean default false,
  p_idempotency_key text default null
)
returns public.transactions
language plpgsql
security invoker
set search_path = public, auth
as $$
begin
  perform set_config('mainlymoney.rpc_active', '1', true);
  return public._mm_record_transfer_internal(
    p_source_account_id,
    p_destination_account_id,
    p_amount,
    p_date,
    p_description,
    'transfer',
    'Transfer',
    p_is_demo,
    p_idempotency_key
  );
end;
$$;

create or replace function public.record_credit_card_repayment(
  p_source_account_id uuid,
  p_credit_card_account_id uuid,
  p_amount numeric,
  p_date date,
  p_description text default 'Credit Card Repayment',
  p_is_demo boolean default false,
  p_idempotency_key text default null
)
returns public.transactions
language plpgsql
security invoker
set search_path = public, auth
as $$
begin
  perform set_config('mainlymoney.rpc_active', '1', true);
  return public._mm_record_transfer_internal(
    p_source_account_id,
    p_credit_card_account_id,
    p_amount,
    p_date,
    p_description,
    'credit_repayment',
    'Credit Card Repayment',
    p_is_demo,
    p_idempotency_key
  );
end;
$$;

create or replace function public.edit_transfer(
  p_transaction_id uuid,
  p_source_account_id uuid,
  p_destination_account_id uuid,
  p_amount numeric,
  p_date date,
  p_description text default 'Account Transfer'
)
returns public.transactions
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_old_tx public.transactions;
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0), 2);
  v_acct_row public.money_accounts;
  v_src public.money_accounts;
  v_dst public.money_accounts;
  v_old_src public.money_accounts;
  v_old_dst public.money_accounts;
  v_net_delta numeric(12, 2);
  v_sub_type text;
  v_category text;
  v_updated public.transactions;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to edit transfers.';
  end if;
  if p_source_account_id is null or p_destination_account_id is null then
    raise exception 'Source and destination accounts are required.';
  end if;
  if p_source_account_id = p_destination_account_id then
    raise exception 'Source and destination accounts must be distinct.';
  end if;
  if v_amount <= 0 then
    raise exception 'Transfer amount must be greater than zero.';
  end if;
  if p_date is null then
    raise exception 'Transfer date is required.';
  end if;

  select * into v_old_tx
  from public.transactions
  where id = p_transaction_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Transfer not found or access denied.';
  end if;
  if v_old_tx.transaction_sub_type not in ('transfer', 'credit_repayment') then
    raise exception 'Standard transactions must be edited with edit_standard_transaction.';
  end if;

  -- Lock every involved account (old + new) in deterministic UUID order,
  -- verify ownership/archive status, and apply net cash-flow delta per account.
  for v_acct_row in
    select *
    from public.money_accounts
    where user_id = v_user_id
      and id in (
        v_old_tx.account_id,
        v_old_tx.destination_account_id,
        p_source_account_id,
        p_destination_account_id
      )
    order by id asc
    for update
  loop
    if v_acct_row.id = v_old_tx.account_id then v_old_src := v_acct_row; end if;
    if v_acct_row.id = v_old_tx.destination_account_id then v_old_dst := v_acct_row; end if;
    if v_acct_row.id = p_source_account_id then v_src := v_acct_row; end if;
    if v_acct_row.id = p_destination_account_id then v_dst := v_acct_row; end if;
  end loop;

  if v_old_src.id is null or v_old_dst.id is null or v_src.id is null or v_dst.id is null then
    raise exception 'One or more transfer accounts were not found or access denied.';
  end if;
  if v_src.is_archived and v_src.id <> v_old_tx.account_id then
    raise exception 'Cannot transfer from archived account "%".', v_src.name;
  end if;
  if v_dst.is_archived and v_dst.id <> v_old_tx.destination_account_id then
    raise exception 'Cannot transfer to archived account "%".', v_dst.name;
  end if;

  v_sub_type := v_old_tx.transaction_sub_type;
  if v_sub_type = 'credit_repayment' and (v_src.type = 'credit_card' or v_dst.type <> 'credit_card') then
    v_sub_type := 'transfer';
  end if;
  v_category := case when v_sub_type = 'credit_repayment' then 'Credit Card Repayment' else 'Transfer' end;

  perform set_config('mainlymoney.rpc_active', '1', true);

  -- Apply net cash flow per locked account row in deterministic order
  for v_acct_row in
    select *
    from public.money_accounts
    where user_id = v_user_id
      and id in (
        v_old_tx.account_id,
        v_old_tx.destination_account_id,
        p_source_account_id,
        p_destination_account_id
      )
    order by id asc
  loop
    v_net_delta := 0;
    if v_acct_row.id = v_old_tx.account_id then
      v_net_delta := v_net_delta + v_old_tx.amount; -- reverse old outflow
    end if;
    if v_acct_row.id = v_old_tx.destination_account_id then
      v_net_delta := v_net_delta - v_old_tx.amount; -- reverse old inflow
    end if;
    if v_acct_row.id = p_source_account_id then
      v_net_delta := v_net_delta - v_amount; -- apply new outflow
    end if;
    if v_acct_row.id = p_destination_account_id then
      v_net_delta := v_net_delta + v_amount; -- apply new inflow
    end if;

    if v_net_delta <> 0 then
      perform public._mm_apply_account_cash_flow(v_acct_row, v_net_delta);
    end if;
  end loop;

  update public.transactions
    set
      account_id = p_source_account_id,
      destination_account_id = p_destination_account_id,
      transaction_sub_type = v_sub_type,
      category = v_category,
      amount = v_amount,
      description = coalesce(nullif(btrim(coalesce(p_description, '')), ''), v_category),
      date = p_date,
      is_demo = false
    where id = p_transaction_id
      and user_id = v_user_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- ==============================================================================
-- 7. ATOMIC TRANSACTION / TRANSFER DELETION RPC
-- ==============================================================================
create or replace function public.delete_transaction_atomic(
  p_transaction_id uuid
)
returns boolean
language plpgsql
security invoker
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_tx public.transactions;
  v_acct_row public.money_accounts;
  v_reverse_delta numeric(12, 2);
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_approved() then
    raise exception 'Account approval required to delete transactions.';
  end if;

  select * into v_tx
  from public.transactions
  where id = p_transaction_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Transaction not found or access denied.';
  end if;

  perform set_config('mainlymoney.rpc_active', '1', true);

  if v_tx.transaction_sub_type in ('transfer', 'credit_repayment') then
    for v_acct_row in
      select *
      from public.money_accounts
      where user_id = v_user_id
        and id in (v_tx.account_id, v_tx.destination_account_id)
      order by id asc
      for update
    loop
      if v_acct_row.id = v_tx.account_id then
        perform public._mm_apply_account_cash_flow(v_acct_row, v_tx.amount);
      elsif v_acct_row.id = v_tx.destination_account_id then
        perform public._mm_apply_account_cash_flow(v_acct_row, -v_tx.amount);
      end if;
    end loop;
  elsif v_tx.account_id is not null then
    select * into v_acct_row
    from public.money_accounts
    where id = v_tx.account_id
      and user_id = v_user_id
    for update;

    if not found then
      raise exception 'Linked account not found or access denied.';
    end if;

    v_reverse_delta := case when v_tx.type = 'income' then -v_tx.amount else v_tx.amount end;
    perform public._mm_apply_account_cash_flow(v_acct_row, v_reverse_delta);
  end if;

  delete from public.transactions
    where id = p_transaction_id
      and user_id = v_user_id;

  return true;
end;
$$;

-- ==============================================================================
-- 8. FUNCTION EXECUTE PERMISSIONS & POSTGREST SCHEMA RELOAD
-- ==============================================================================
revoke all on function public._mm_apply_account_cash_flow(public.money_accounts, numeric) from public;
revoke all on function public._mm_record_transfer_internal(uuid, uuid, numeric, date, text, text, text, boolean, text) from public;
grant execute on function public._mm_apply_account_cash_flow(public.money_accounts, numeric) to authenticated;
grant execute on function public._mm_record_transfer_internal(uuid, uuid, numeric, date, text, text, text, boolean, text) to authenticated;

revoke all on function public.create_money_account(text, text, numeric, text, numeric, integer, boolean) from public;
revoke all on function public.update_money_account(uuid, text, text, text, numeric, integer, boolean) from public;
revoke all on function public.archive_money_account(uuid, boolean) from public;
revoke all on function public.record_standard_transaction(uuid, text, numeric, text, text, date, boolean, text) from public;
revoke all on function public.edit_standard_transaction(uuid, uuid, text, numeric, text, text, date) from public;
revoke all on function public.record_transfer(uuid, uuid, numeric, date, text, boolean, text) from public;
revoke all on function public.record_credit_card_repayment(uuid, uuid, numeric, date, text, boolean, text) from public;
revoke all on function public.edit_transfer(uuid, uuid, uuid, numeric, date, text) from public;
revoke all on function public.delete_transaction_atomic(uuid) from public;

grant execute on function public.create_money_account(text, text, numeric, text, numeric, integer, boolean) to authenticated;
grant execute on function public.update_money_account(uuid, text, text, text, numeric, integer, boolean) to authenticated;
grant execute on function public.archive_money_account(uuid, boolean) to authenticated;
grant execute on function public.record_standard_transaction(uuid, text, numeric, text, text, date, boolean, text) to authenticated;
grant execute on function public.edit_standard_transaction(uuid, uuid, text, numeric, text, text, date) to authenticated;
grant execute on function public.record_transfer(uuid, uuid, numeric, date, text, boolean, text) to authenticated;
grant execute on function public.record_credit_card_repayment(uuid, uuid, numeric, date, text, boolean, text) to authenticated;
grant execute on function public.edit_transfer(uuid, uuid, uuid, numeric, date, text) to authenticated;
grant execute on function public.delete_transaction_atomic(uuid) to authenticated;

notify pgrst, 'reload schema';
