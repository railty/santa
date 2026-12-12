-- =============================================================================
-- Shared Multi-Project Chat History Schema (`public.app_conversations`)
-- Designed to be shared safely across multiple apps in the `dondom` Supabase
-- project (e.g. project = 'santa', future apps) without modifying existing
-- production tables (`domain_conversations`, `sites_chat_messages`).
-- =============================================================================

create extension if not exists pgcrypto;

create table if not exists public.app_conversations (
  id uuid primary key default gen_random_uuid(),
  project text not null check (char_length(trim(project)) > 0),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New Conversation',
  preview text,
  messages jsonb not null default '[]'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  pinned boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Fast sidebar listing per project & user (active, non-archived conversations)
create index if not exists app_conversations_project_user_updated_idx
  on public.app_conversations (project, user_id, pinned desc, updated_at desc)
  where archived_at is null;

-- Index on user_id for FK cascade deletes & user-level lookups
create index if not exists app_conversations_user_idx
  on public.app_conversations (user_id);

-- Keep updated_at current automatically on every update
create or replace function public.set_app_conversations_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_app_conversations_updated_at on public.app_conversations;
create trigger trg_app_conversations_updated_at
  before update on public.app_conversations
  for each row
  execute function public.set_app_conversations_updated_at();

-- Explicit table privileges for Supabase Data API
revoke all on table public.app_conversations from anon;
grant select, insert, update, delete on table public.app_conversations to authenticated;

-- Row Level Security (RLS)
-- Works identically for Supabase anonymous sessions and upgraded email/OAuth users,
-- since both use the `authenticated` role and a stable `auth.uid()`.
alter table public.app_conversations enable row level security;

drop policy if exists "Users can view own app conversations" on public.app_conversations;
create policy "Users can view own app conversations"
  on public.app_conversations
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own app conversations" on public.app_conversations;
create policy "Users can insert own app conversations"
  on public.app_conversations
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own app conversations" on public.app_conversations;
create policy "Users can update own app conversations"
  on public.app_conversations
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own app conversations" on public.app_conversations;
create policy "Users can delete own app conversations"
  on public.app_conversations
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
