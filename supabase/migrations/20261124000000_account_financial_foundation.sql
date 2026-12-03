-- ==============================================================================
-- MainlyMoney Phase 1B: Account Financial Foundation Migration
-- Target Database: Supabase PostgreSQL
-- Features: 
--   1. Money Accounts (Bank, Cash, Credit Card) with strict balance and limit constraints
--   2. Enforce at most one active default account per user via partial unique index
--   3. Cross-User Account Ownership Protection via composite foreign keys (user_id, account_id)
--   4. Safe Deletion Semantics (ON DELETE SET NULL targets ONLY the account reference, preserving user_id)
--   5. Transfer Self-Loop Prevention (source account != destination account)
--   6. Recurring Commitments (Fixed obligations, bills, EMIs, subscriptions)
--   7. Transaction Extensions (account_id, destination_account_id, transaction_sub_type)
--   8. Savings Goals Extensions (linked_account_id, is_virtual_earmark)
--   9. Row Level Security (RLS) & Performance Indexes
-- Characteristics: Purely additive, idempotent, non-destructive, zero downtime
-- Migration Version: 20261124000000
-- ==============================================================================

-- ==============================================================================
-- 1. MONEY ACCOUNTS TABLE
-- Tracks actual accounts (bank accounts, cash in hand, and credit cards).
-- Bank and cash accounts must maintain non-negative balances with no credit metadata.
-- Credit cards track outstanding balances (debt owed >= 0) up to an authorized credit limit.
-- A composite unique constraint on (user_id, id) enables child tables to enforce
-- cross-user ownership isolation via composite foreign keys.
-- ==============================================================================
create table if not exists public.money_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  type text not null check (type in ('bank', 'cash', 'credit_card')),
  current_balance numeric(12, 2) not null default 0.00,
  credit_limit numeric(12, 2),
  billing_cycle_day integer check (billing_cycle_day is null or (billing_cycle_day between 1 and 31)),
  is_default boolean not null default false,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Composite unique key to support composite tenant foreign keys from child tables
  constraint uq_money_accounts_user_id unique (user_id, id),

  -- Constraint: Bank and cash accounts must have current_balance >= 0, credit_limit = NULL, billing_cycle_day = NULL
  constraint chk_money_accounts_bank_cash_rules 
    check (
      type = 'credit_card' or (
        current_balance >= 0 and 
        credit_limit is null and 
        billing_cycle_day is null
      )
    ),

  -- Constraint: Credit cards require non-null positive credit_limit, non-negative current_balance (debt owed),
  -- and strictly current_balance <= credit_limit (zero tolerance buffer)
  constraint chk_money_accounts_credit_card_rules 
    check (
      type != 'credit_card' or (
        credit_limit is not null and 
        credit_limit > 0 and 
        current_balance >= 0 and 
        current_balance <= credit_limit
      )
    )
);

-- Idempotent constraint enforcement for existing environments
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'uq_money_accounts_user_id') then
    alter table public.money_accounts
      add constraint uq_money_accounts_user_id unique (user_id, id);
  end if;

  if exists (select 1 from pg_constraint where conname = 'chk_money_accounts_bank_cash_balance') then
    alter table public.money_accounts drop constraint chk_money_accounts_bank_cash_balance;
  end if;
  if exists (select 1 from pg_constraint where conname = 'chk_money_accounts_credit_limit') then
    alter table public.money_accounts drop constraint chk_money_accounts_credit_limit;
  end if;
  if exists (select 1 from pg_constraint where conname = 'chk_money_accounts_credit_card_limit') then
    alter table public.money_accounts drop constraint chk_money_accounts_credit_card_limit;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'chk_money_accounts_bank_cash_rules') then
    alter table public.money_accounts
      add constraint chk_money_accounts_bank_cash_rules 
      check (
        type = 'credit_card' or (
          current_balance >= 0 and 
          credit_limit is null and 
          billing_cycle_day is null
        )
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'chk_money_accounts_credit_card_rules') then
    alter table public.money_accounts
      add constraint chk_money_accounts_credit_card_rules 
      check (
        type != 'credit_card' or (
          credit_limit is not null and 
          credit_limit > 0 and 
          current_balance >= 0 and 
          current_balance <= credit_limit
        )
      );
  end if;
end;
$$;

-- Performance & Lookup Indexes for money_accounts
create index if not exists idx_money_accounts_user on public.money_accounts(user_id);
create index if not exists idx_money_accounts_user_type on public.money_accounts(user_id, type);
create index if not exists idx_money_accounts_user_archived on public.money_accounts(user_id, is_archived);

-- Partial Unique Index: Strictly guarantees at most one active, non-archived default account per user
create unique index if not exists idx_money_accounts_one_default_per_user 
  on public.money_accounts(user_id) 
  where (is_default = true and is_archived = false);

-- Automatic updated_at trigger for money_accounts
drop trigger if exists set_money_accounts_updated_at on public.money_accounts;
create trigger set_money_accounts_updated_at
  before update on public.money_accounts
  for each row execute procedure public.set_current_timestamp_updated_at();

-- Enable Row Level Security
alter table public.money_accounts enable row level security;

-- RLS Policies for money_accounts
drop policy if exists "Users can view own money accounts" on public.money_accounts;
create policy "Users can view own money accounts"
  on public.money_accounts for select
  using (auth.uid() = user_id);

drop policy if exists "Approved users can insert own money accounts" on public.money_accounts;
create policy "Approved users can insert own money accounts"
  on public.money_accounts for insert
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can update own money accounts" on public.money_accounts;
create policy "Approved users can update own money accounts"
  on public.money_accounts for update
  using (auth.uid() = user_id and public.is_approved())
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can delete own money accounts" on public.money_accounts;
create policy "Approved users can delete own money accounts"
  on public.money_accounts for delete
  using (auth.uid() = user_id and public.is_approved());


-- ==============================================================================
-- 2. RECURRING COMMITMENTS TABLE
-- Tracks fixed recurring financial obligations (rent, EMIs, insurance, bills, subscriptions)
-- used to calculate the user's Available-to-Spend balance.
-- Uses composite foreign key (user_id, default_account_id) to prevent referencing another user's account.
-- ON DELETE SET NULL (default_account_id) explicitly clears ONLY default_account_id, preserving user_id.
-- ==============================================================================
create table if not exists public.recurring_commitments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  amount numeric(12, 2) not null check (amount > 0),
  due_day_of_month integer not null check (due_day_of_month between 1 and 31),
  category text not null,
  priority text not null default 'essential' check (priority in ('essential', 'important', 'lifestyle', 'optional')),
  default_account_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Composite Foreign Key: Guarantees commitment references user's own account
  -- When account is deleted, ONLY default_account_id is nullified; user_id is preserved
  constraint fk_recurring_commitments_user_account
    foreign key (user_id, default_account_id)
    references public.money_accounts(user_id, id)
    on delete set null (default_account_id)
);

-- Idempotent constraint enforcement for recurring_commitments
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'fk_recurring_commitments_user_account') then
    alter table public.recurring_commitments
      add constraint fk_recurring_commitments_user_account
      foreign key (user_id, default_account_id)
      references public.money_accounts(user_id, id)
      on delete set null (default_account_id);
  end if;
end;
$$;

-- Performance & Lookup Indexes for recurring_commitments
create index if not exists idx_recurring_commitments_user on public.recurring_commitments(user_id);
create index if not exists idx_recurring_commitments_user_active on public.recurring_commitments(user_id, is_active);
create index if not exists idx_recurring_commitments_user_due on public.recurring_commitments(user_id, due_day_of_month);
create index if not exists idx_recurring_commitments_user_account on public.recurring_commitments(user_id, default_account_id);

-- Automatic updated_at trigger for recurring_commitments
drop trigger if exists set_recurring_commitments_updated_at on public.recurring_commitments;
create trigger set_recurring_commitments_updated_at
  before update on public.recurring_commitments
  for each row execute procedure public.set_current_timestamp_updated_at();

-- Enable Row Level Security
alter table public.recurring_commitments enable row level security;

-- RLS Policies for recurring_commitments
drop policy if exists "Users can view own recurring commitments" on public.recurring_commitments;
create policy "Users can view own recurring commitments"
  on public.recurring_commitments for select
  using (auth.uid() = user_id);

drop policy if exists "Approved users can insert own recurring commitments" on public.recurring_commitments;
create policy "Approved users can insert own recurring commitments"
  on public.recurring_commitments for insert
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can update own recurring commitments" on public.recurring_commitments;
create policy "Approved users can update own recurring commitments"
  on public.recurring_commitments for update
  using (auth.uid() = user_id and public.is_approved())
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can delete own recurring commitments" on public.recurring_commitments;
create policy "Approved users can delete own recurring commitments"
  on public.recurring_commitments for delete
  using (auth.uid() = user_id and public.is_approved());


-- ==============================================================================
-- 3. EXTEND TRANSACTIONS TABLE
-- Add account linkage and financial sub-type classifications.
-- Fully backward-compatible:
--   - Existing rows default to sub-type 'standard' and null account references.
--   - Existing type constraint check (type in ('expense', 'income')) remains intact.
--   - Composite FKs ensure account_id and destination_account_id belong to the same user.
--   - Account references use 'on delete restrict' to prevent accidental orphaned financial history.
--   - Transfer integrity: source account and destination account cannot be identical.
-- ==============================================================================
alter table public.transactions
  add column if not exists account_id uuid,
  add column if not exists destination_account_id uuid,
  add column if not exists transaction_sub_type text not null default 'standard';

-- Idempotent constraint configuration for transactions
do $$
begin
  -- Composite FK: Primary account must belong to the transaction's user
  if not exists (select 1 from pg_constraint where conname = 'fk_transactions_user_account') then
    alter table public.transactions
      add constraint fk_transactions_user_account
      foreign key (user_id, account_id)
      references public.money_accounts(user_id, id)
      on delete restrict;
  end if;

  -- Composite FK: Destination account must belong to the transaction's user
  if not exists (select 1 from pg_constraint where conname = 'fk_transactions_user_dest_account') then
    alter table public.transactions
      add constraint fk_transactions_user_dest_account
      foreign key (user_id, destination_account_id)
      references public.money_accounts(user_id, id)
      on delete restrict;
  end if;

  -- Transfer integrity: Prevent selecting the same account as source and destination
  if not exists (select 1 from pg_constraint where conname = 'chk_transactions_distinct_transfer_accounts') then
    alter table public.transactions
      add constraint chk_transactions_distinct_transfer_accounts
      check (account_id is null or destination_account_id is null or account_id != destination_account_id);
  end if;

  -- Transaction sub-type validation
  if not exists (select 1 from pg_constraint where conname = 'chk_transactions_sub_type') then
    alter table public.transactions
      add constraint chk_transactions_sub_type
      check (transaction_sub_type in ('standard', 'transfer', 'credit_repayment', 'reconciliation'));
  end if;
end;
$$;

-- Performance Indexes for transactions extensions
create index if not exists idx_transactions_user_account on public.transactions(user_id, account_id);
create index if not exists idx_transactions_user_dest_account on public.transactions(user_id, destination_account_id);
create index if not exists idx_transactions_sub_type on public.transactions(transaction_sub_type);


-- ==============================================================================
-- 4. EXTEND SAVINGS GOALS TABLE
-- Link savings goals to real money accounts while preserving virtual earmark support.
-- Fully backward-compatible:
--   - Existing goals remain virtual earmarks by default (is_virtual_earmark = true).
--   - linked_account_id is nullable.
--   - Composite FK (user_id, linked_account_id) prevents linking to another user's account.
--   - ON DELETE SET NULL (linked_account_id) nullifies ONLY linked_account_id, preserving user_id.
-- ==============================================================================
alter table public.savings_goals
  add column if not exists linked_account_id uuid,
  add column if not exists is_virtual_earmark boolean not null default true;

-- Idempotent constraint configuration for savings_goals
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'fk_savings_goals_user_account') then
    alter table public.savings_goals
      add constraint fk_savings_goals_user_account
      foreign key (user_id, linked_account_id)
      references public.money_accounts(user_id, id)
      on delete set null (linked_account_id);
  end if;
end;
$$;

-- Performance Index for savings_goals composite lookup
create index if not exists idx_savings_goals_user_linked_account on public.savings_goals(user_id, linked_account_id);


-- ==============================================================================
-- 5. GRANTS & ROLE PERMISSIONS
-- Grant appropriate access to authenticated and service_role Supabase roles.
-- ==============================================================================
grant select, insert, update, delete on public.money_accounts to authenticated;
grant select, insert, update, delete on public.recurring_commitments to authenticated;

grant all on public.money_accounts to service_role;
grant all on public.recurring_commitments to service_role;
