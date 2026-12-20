-- Optional account sync schema for Supabase.
-- Copy this SQL into the Supabase SQL editor to reproduce the sync table.
-- The app client uses only the publishable key; no service-role key is used.

create table public.sync_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  snapshot jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.sync_state enable row level security;

create policy "sync_state_select_own"
  on public.sync_state
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "sync_state_insert_own"
  on public.sync_state
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "sync_state_update_own"
  on public.sync_state
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
