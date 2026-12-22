-- QuickUtilityHub PRO membership records.
-- Run this in the Supabase SQL Editor after creating your Supabase project.

create table if not exists public.pro_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'razorpay',
  provider_subscription_id text not null unique,
  plan_code text not null check (plan_code in ('monthly', 'yearly')),
  status text not null default 'created',
  current_start bigint,
  current_end bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pro_memberships_user_status_idx
  on public.pro_memberships (user_id, status);

alter table public.pro_memberships enable row level security;

drop policy if exists "Users can read their own PRO memberships" on public.pro_memberships;
create policy "Users can read their own PRO memberships"
  on public.pro_memberships for select
  to authenticated
  using (auth.uid() = user_id);

-- No client insert/update/delete policies are created.
-- Only trusted Edge Functions using the server-side secret may write membership status.
