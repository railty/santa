-- =============================================================================
-- Santa's Video Workshop — Phase 1: Persistent Job Queue Schema (Supabase)
-- Prefixed with `santa_` to share the `dondom` Supabase project safely.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Job queue table
create table if not exists public.santa_video_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  notify_email text not null,

  -- Queue routing & status
  provider text not null default 'any' check (provider in ('any', 'comfyui', 'replicate')),
  status text not null default 'queued' check (status in ('queued', 'processing', 'uploading', 'completed', 'failed')),
  stage text not null default 'queued',
  progress integer not null default 0 check (progress >= 0 and progress <= 100),

  -- Script & generation parameters
  child_name text not null,
  duration_mode text not null default '30s' check (duration_mode in ('15s', '30s')),
  payload jsonb not null, -- { childName, lines, durationMode, ... }

  -- Storage output (Cloudflare R2)
  r2_key text,
  video_url text,

  -- Email notification tracking (decoupled from rendering so retries never re-render)
  queued_email_status text not null default 'pending' check (queued_email_status in ('pending', 'sent', 'failed')),
  queued_email_sent_at timestamptz,
  ready_email_status text not null default 'pending' check (ready_email_status in ('pending', 'sent', 'failed')),
  ready_email_sent_at timestamptz,

  -- Worker leasing, retries & crash recovery
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  locked_by text,
  heartbeat_at timestamptz,
  error_message text,

  -- Timestamps
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Indexes for fast worker claiming & user history lookups
create index if not exists santa_video_jobs_queue_idx
  on public.santa_video_jobs (status, provider, created_at asc)
  where status = 'queued';

create index if not exists santa_video_jobs_user_idx
  on public.santa_video_jobs (user_id, created_at desc);

create index if not exists santa_video_jobs_stale_idx
  on public.santa_video_jobs (status, heartbeat_at)
  where status in ('processing', 'uploading');

-- Keep updated_at current automatically
create or replace function public.set_santa_video_jobs_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_santa_video_jobs_updated_at on public.santa_video_jobs;
create trigger trg_santa_video_jobs_updated_at
  before update on public.santa_video_jobs
  for each row
  execute function public.set_santa_video_jobs_updated_at();

-- 2. Row Level Security (RLS)
alter table public.santa_video_jobs enable row level security;

-- Authenticated (non-anonymous) users can view their own Santa video jobs
drop policy if exists "Users can view their own santa video jobs" on public.santa_video_jobs;
create policy "Users can view their own santa video jobs"
  on public.santa_video_jobs
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

-- Note: Job creation, worker claiming, and status updates are performed by the
-- backend server / worker using the Supabase service_role key (bypasses RLS),
-- so users cannot spoof job status, r2_key, or bypass email verification.

-- 3. Atomic worker claim RPC (safe for concurrent workers via SKIP LOCKED)
create or replace function public.santa_claim_next_video_job(
  p_worker_id text,
  p_providers text[] default array['any', 'comfyui', 'replicate']
)
returns setof public.santa_video_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.santa_video_jobs;
begin
  select *
    into v_job
  from public.santa_video_jobs
  where status = 'queued'
    and attempts < max_attempts
    and provider = any(p_providers)
  order by created_at asc
  for update skip locked
  limit 1;

  if not found then
    return;
  end if;

  update public.santa_video_jobs
  set status = 'processing',
      stage = 'claimed',
      locked_by = p_worker_id,
      attempts = attempts + 1,
      started_at = coalesce(started_at, now()),
      heartbeat_at = now(),
      error_message = null
  where id = v_job.id
  returning * into v_job;

  return next v_job;
end;
$$;

-- 4. Stale-job recovery RPC (re-queues jobs whose worker died mid-render)
create or replace function public.santa_requeue_stale_video_jobs(
  p_stale_minutes integer default 15
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.santa_video_jobs
  set status = case
        when attempts >= max_attempts then 'failed'
        else 'queued'
      end,
      stage = case
        when attempts >= max_attempts then 'failed'
        else 'queued'
      end,
      locked_by = null,
      heartbeat_at = null,
      error_message = case
        when attempts >= max_attempts then 'Worker timed out after max attempts'
        else 'Re-queued after worker heartbeat timeout'
      end
  where status in ('processing', 'uploading')
    and heartbeat_at < now() - make_interval(mins => p_stale_minutes);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Restrict RPC execution to service_role only
revoke all on function public.santa_claim_next_video_job(text, text[]) from public, anon, authenticated;
grant execute on function public.santa_claim_next_video_job(text, text[]) to service_role;

revoke all on function public.santa_requeue_stale_video_jobs(integer) from public, anon, authenticated;
grant execute on function public.santa_requeue_stale_video_jobs(integer) to service_role;

-- 5. Enable Realtime updates on santa_video_jobs (for live UI status)
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'santa_video_jobs'
  ) then
    alter publication supabase_realtime add table public.santa_video_jobs;
  end if;
end $$;
