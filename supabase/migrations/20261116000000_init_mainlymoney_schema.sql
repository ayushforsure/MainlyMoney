-- ==============================================================================
-- MainlyMoney Multi-User Financial Platform Schema & Migrations
-- Target Database: Supabase PostgreSQL
-- Features: User Profiles, Approval Workflow, Financial Data Isolation,
--           Row Level Security (RLS), AI Usage & Voice Session Metering, System Controls
-- Repeatable / Idempotent: Can be executed repeatedly in Supabase SQL Editor safely
-- Migration Version: 20261116000000
-- ==============================================================================

-- 1. Enable required extensions
create extension if not exists "uuid-ossp";

-- 2. User Profiles Table
-- Linked to Supabase auth.users via id. All new users default to role='user' and status='pending'.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended')),
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for status, role, email lookups
create index if not exists idx_profiles_status on public.profiles(status);
create index if not exists idx_profiles_role on public.profiles(role);
create index if not exists idx_profiles_email on public.profiles(email);

-- 3. Transactions Table
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('expense', 'income')),
  amount numeric(12, 2) not null check (amount > 0),
  category text not null,
  description text not null,
  date date not null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_date on public.transactions(user_id, date desc);
create index if not exists idx_transactions_user_category on public.transactions(user_id, category);

-- 4. Budgets Table
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null,
  limit_amount numeric(12, 2) not null default 0 check (limit_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, category)
);

create index if not exists idx_budgets_user on public.budgets(user_id);

-- 5. Savings Goals Table
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  preset_type text not null default 'Custom',
  target_amount numeric(12, 2) not null check (target_amount > 0),
  current_savings numeric(12, 2) not null default 0 check (current_savings >= 0),
  monthly_contribution numeric(12, 2) not null default 0 check (monthly_contribution >= 0),
  target_date date,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_savings_goals_user on public.savings_goals(user_id);

-- 6. User Preferences Table
create table if not exists public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  selected_month text not null default to_char(now(), 'YYYY-MM'),
  default_inflation_rate numeric(4, 2) not null default 6.0,
  voice_auto_speak boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. AI Usage Logs Table (Gemini Token & Cost Tracking)
create table if not exists public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  endpoint text not null,
  model text not null,
  prompt_tokens integer not null default 0,
  candidates_tokens integer not null default 0,
  total_tokens integer not null default 0,
  estimated_cost_usd numeric(10, 6) not null default 0,
  success boolean not null default true,
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_usage_user_created on public.ai_usage_logs(user_id, created_at desc);
create index if not exists idx_ai_usage_created on public.ai_usage_logs(created_at desc);

-- 8. Voice Sessions Table (Bolna Voice Agent Minutes & Tracking)
create table if not exists public.voice_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  bolna_call_id text,
  duration_seconds integer not null default 0,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  estimated_cost_usd numeric(10, 4) not null default 0,
  status text not null default 'completed',
  created_at timestamptz not null default now()
);

create index if not exists idx_voice_sessions_user on public.voice_sessions(user_id, started_at desc);

-- 9. System Settings Table (Kill Switches & Global Limits)
create table if not exists public.system_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

-- Seed initial system settings
insert into public.system_settings (key, value)
values
  ('gemini_kill_switch', 'false'::jsonb),
  ('bolna_kill_switch', 'false'::jsonb),
  ('global_ai_kill_switch', 'false'::jsonb),
  ('daily_user_gemini_limit', '10'::jsonb),
  ('monthly_user_gemini_limit', '150'::jsonb),
  ('daily_global_spend_cap_usd', '0.50'::jsonb),
  ('monthly_global_spend_cap_usd', '10.00'::jsonb),
  ('daily_user_voice_minutes', '5'::jsonb)
on conflict (key) do nothing;

-- 10. AI Recommendations Table (Google AI Studio & Gemini imports)
create table if not exists public.ai_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  month text not null,
  source text not null default 'google_ai_studio_import',
  headline text not null,
  narrative text not null,
  action_steps jsonb not null default '[]'::jsonb,
  imported_at date not null default current_date,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_recs_user_month on public.ai_recommendations(user_id, month);

-- ==============================================================================
-- AUTOMATIC updated_at TRIGGER FUNCTION & TRIGGERS
-- ==============================================================================
create or replace function public.set_current_timestamp_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute procedure public.set_current_timestamp_updated_at();

drop trigger if exists set_transactions_updated_at on public.transactions;
create trigger set_transactions_updated_at
  before update on public.transactions
  for each row execute procedure public.set_current_timestamp_updated_at();

drop trigger if exists set_budgets_updated_at on public.budgets;
create trigger set_budgets_updated_at
  before update on public.budgets
  for each row execute procedure public.set_current_timestamp_updated_at();

drop trigger if exists set_savings_goals_updated_at on public.savings_goals;
create trigger set_savings_goals_updated_at
  before update on public.savings_goals
  for each row execute procedure public.set_current_timestamp_updated_at();

drop trigger if exists set_user_preferences_updated_at on public.user_preferences;
create trigger set_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute procedure public.set_current_timestamp_updated_at();

drop trigger if exists set_system_settings_updated_at on public.system_settings;
create trigger set_system_settings_updated_at
  before update on public.system_settings
  for each row execute procedure public.set_current_timestamp_updated_at();

-- ==============================================================================
-- AUTOMATED USER REGISTRATION TRIGGER
-- When a user registers in auth.users, create their public.profiles row.
-- Automatically assign role='user' and status='pending'.
-- ==============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  insert into public.profiles (id, full_name, email, role, status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce(new.email, ''),
    'user',
    'pending'
  )
  on conflict (id) do nothing;

  -- Create default preferences
  insert into public.user_preferences (user_id, selected_month)
  values (new.id, to_char(now(), 'YYYY-MM'))
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ==============================================================================
-- SECURITY HELPER FUNCTIONS (NON-RECURSIVE, PL/PGSQL SECURITY DEFINER)
-- ==============================================================================

-- Helper function to check if the requesting user is an active approved admin
create or replace function public.is_admin()
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_status text;
begin
  if auth.uid() is null then
    return false;
  end if;

  select role, status into v_role, v_status
  from public.profiles
  where id = auth.uid();

  return (v_role = 'admin' and v_status = 'approved');
end;
$$;

-- Helper function to check if the requesting user is approved
create or replace function public.is_approved()
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_status text;
begin
  if auth.uid() is null then
    return false;
  end if;

  select status into v_status
  from public.profiles
  where id = auth.uid();

  return (v_status = 'approved');
end;
$$;

-- Grant execution permissions
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_approved() to authenticated;

-- Trigger to protect sensitive profile columns from unauthorized alteration
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_is_admin boolean;
begin
  -- Check if caller is backend service_role or active admin
  if auth.role() = 'service_role' then
    v_is_admin := true;
  else
    v_is_admin := public.is_admin();
  end if;

  -- If not admin or service role, enforce strict column immutability
  if not v_is_admin then
    if new.role is distinct from old.role then
      raise exception 'Unauthorized: Only administrators can modify user roles.';
    end if;

    if new.status is distinct from old.status then
      raise exception 'Unauthorized: Only administrators can modify account approval status.';
    end if;

    if new.approved_at is distinct from old.approved_at then
      raise exception 'Unauthorized: Only administrators can modify approval timestamps.';
    end if;

    if new.approved_by is distinct from old.approved_by then
      raise exception 'Unauthorized: Only administrators can modify approval attributes.';
    end if;

    if new.id is distinct from old.id then
      raise exception 'Unauthorized: User identifier cannot be changed.';
    end if;

    if new.email is distinct from old.email then
      raise exception 'Unauthorized: Email address is managed by authentication service.';
    end if;
  else
    -- If admin or service_role is approving the user, automatically record approved_at and approved_by
    if new.status = 'approved' and old.status is distinct from 'approved' then
      new.approved_at := coalesce(new.approved_at, now());
      new.approved_by := coalesce(new.approved_by, auth.uid());
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_fields on public.profiles;
create trigger trg_protect_profile_fields
  before update on public.profiles
  for each row execute procedure public.protect_profile_fields();

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

-- Enable RLS on all tables
alter table public.profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.savings_goals enable row level security;
alter table public.user_preferences enable row level security;
alter table public.ai_usage_logs enable row level security;
alter table public.voice_sessions enable row level security;
alter table public.system_settings enable row level security;
alter table public.ai_recommendations enable row level security;

-- ------------------------------------------------------------------------------
-- 1. PROFILES POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own profile or admin can view all" on public.profiles;
drop policy if exists "Users can view own profile or admins can view all" on public.profiles;
create policy "Users can view own profile or admins can view all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Users can update own display name only" on public.profiles;
drop policy if exists "Users can update own profile or admins can update any" on public.profiles;
create policy "Users can update own profile or admins can update any"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

drop policy if exists "Admins can update any profile role and status" on public.profiles;
drop policy if exists "Admins can insert profiles" on public.profiles;
create policy "Admins can insert profiles"
  on public.profiles for insert
  with check (public.is_admin());

drop policy if exists "Only admins can delete profiles" on public.profiles;
create policy "Only admins can delete profiles"
  on public.profiles for delete
  using (public.is_admin());

-- ------------------------------------------------------------------------------
-- 2. TRANSACTIONS POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own transactions" on public.transactions;
create policy "Users can view own transactions"
  on public.transactions for select
  using (auth.uid() = user_id);

drop policy if exists "Approved users can insert own transactions" on public.transactions;
create policy "Approved users can insert own transactions"
  on public.transactions for insert
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can update own transactions" on public.transactions;
create policy "Approved users can update own transactions"
  on public.transactions for update
  using (auth.uid() = user_id and public.is_approved())
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can delete own transactions" on public.transactions;
create policy "Approved users can delete own transactions"
  on public.transactions for delete
  using (auth.uid() = user_id and public.is_approved());

-- ------------------------------------------------------------------------------
-- 3. BUDGETS POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own budgets" on public.budgets;
create policy "Users can view own budgets"
  on public.budgets for select
  using (auth.uid() = user_id);

drop policy if exists "Approved users can insert own budgets" on public.budgets;
create policy "Approved users can insert own budgets"
  on public.budgets for insert
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can update own budgets" on public.budgets;
create policy "Approved users can update own budgets"
  on public.budgets for update
  using (auth.uid() = user_id and public.is_approved())
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can delete own budgets" on public.budgets;
create policy "Approved users can delete own budgets"
  on public.budgets for delete
  using (auth.uid() = user_id and public.is_approved());

-- ------------------------------------------------------------------------------
-- 4. SAVINGS GOALS POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own goals" on public.savings_goals;
create policy "Users can view own goals"
  on public.savings_goals for select
  using (auth.uid() = user_id);

drop policy if exists "Approved users can insert own goals" on public.savings_goals;
create policy "Approved users can insert own goals"
  on public.savings_goals for insert
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can update own goals" on public.savings_goals;
create policy "Approved users can update own goals"
  on public.savings_goals for update
  using (auth.uid() = user_id and public.is_approved())
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can delete own goals" on public.savings_goals;
create policy "Approved users can delete own goals"
  on public.savings_goals for delete
  using (auth.uid() = user_id and public.is_approved());

-- ------------------------------------------------------------------------------
-- 5. USER PREFERENCES POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own preferences" on public.user_preferences;
create policy "Users can view own preferences"
  on public.user_preferences for select
  using (auth.uid() = user_id);

drop policy if exists "Approved users can update own preferences" on public.user_preferences;
create policy "Approved users can update own preferences"
  on public.user_preferences for update
  using (auth.uid() = user_id and public.is_approved())
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can insert own preferences" on public.user_preferences;
create policy "Approved users can insert own preferences"
  on public.user_preferences for insert
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can delete own preferences" on public.user_preferences;
create policy "Approved users can delete own preferences"
  on public.user_preferences for delete
  using (auth.uid() = user_id and public.is_approved());

-- ------------------------------------------------------------------------------
-- 6. AI RECOMMENDATIONS POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own recommendations" on public.ai_recommendations;
create policy "Users can view own recommendations"
  on public.ai_recommendations for select
  using (auth.uid() = user_id);

drop policy if exists "Approved users can insert own recommendations" on public.ai_recommendations;
create policy "Approved users can insert own recommendations"
  on public.ai_recommendations for insert
  with check (auth.uid() = user_id and public.is_approved());

drop policy if exists "Approved users can delete own recommendations" on public.ai_recommendations;
create policy "Approved users can delete own recommendations"
  on public.ai_recommendations for delete
  using (auth.uid() = user_id and public.is_approved());

-- ------------------------------------------------------------------------------
-- 7. AI USAGE LOGS POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own ai logs" on public.ai_usage_logs;
drop policy if exists "Users can view own ai logs or admin can view all" on public.ai_usage_logs;
create policy "Users can view own ai logs or admin can view all"
  on public.ai_usage_logs for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Only admins can delete ai logs" on public.ai_usage_logs;
create policy "Only admins can delete ai logs"
  on public.ai_usage_logs for delete
  using (public.is_admin());

-- ------------------------------------------------------------------------------
-- 8. VOICE SESSIONS POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Users can view own voice sessions" on public.voice_sessions;
drop policy if exists "Users can view own voice sessions or admin can view all" on public.voice_sessions;
create policy "Users can view own voice sessions or admin can view all"
  on public.voice_sessions for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Only admins can delete voice sessions" on public.voice_sessions;
create policy "Only admins can delete voice sessions"
  on public.voice_sessions for delete
  using (public.is_admin());

-- ------------------------------------------------------------------------------
-- 9. SYSTEM SETTINGS POLICIES
-- ------------------------------------------------------------------------------
drop policy if exists "Anyone can read system settings" on public.system_settings;
drop policy if exists "Only admin can view system settings" on public.system_settings;
create policy "Only admin can view system settings"
  on public.system_settings for select
  using (public.is_admin());

drop policy if exists "Only admin can insert system settings" on public.system_settings;
create policy "Only admin can insert system settings"
  on public.system_settings for insert
  with check (public.is_admin());

drop policy if exists "Only admin can update system settings" on public.system_settings;
create policy "Only admin can update system settings"
  on public.system_settings for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Only admin can delete system settings" on public.system_settings;
create policy "Only admin can delete system settings"
  on public.system_settings for delete
  using (public.is_admin());
