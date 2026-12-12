-- =============================================================================
-- Santa's Video Workshop — Retry Backoff & Failure Email Notification Tracking
-- Adds:
--   1. `next_retry_at` so failed attempts wait before being re-claimed
--      (e.g., 5 minutes after attempt 1, 1 hour after attempt 2)
--   2. `failed_email_status` / `failed_email_sent_at` for decoupled failure emails
--   3. Updated `santa_claim_next_video_job` and `santa_requeue_stale_video_jobs`
-- =============================================================================

-- 1. Add retry scheduling and failure-email tracking columns
alter table public.santa_video_jobs
  add column if not exists next_retry_at timestamptz,
  add column if not exists failed_email_status text not null default 'pending'
    check (failed_email_status in ('pending', 'sent', 'failed')),
  add column if not exists failed_email_sent_at timestamptz;

-- Backfill any pre-existing failed rows as 'sent' so deploying this migration
-- does not spam users for old historical test failures.
update public.santa_video_jobs
set failed_email_status = 'sent'
where status = 'failed'
  and failed_email_status = 'pending'
  and failed_email_sent_at is null;

-- 2. Partial index for pending/failed failure-notification email retries
create index if not exists santa_video_jobs_failed_email_idx
  on public.santa_video_jobs (updated_at asc)
  where status = 'failed' and failed_email_status in ('pending', 'failed');

-- Refresh queue index to include next_retry_at
drop index if exists public.santa_video_jobs_queue_idx;
create index santa_video_jobs_queue_idx
  on public.santa_video_jobs (provider, next_retry_at nulls first, created_at asc)
  where status = 'queued';

-- 3. Update atomic worker claim RPC to respect next_retry_at backoff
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
    and (next_retry_at is null or next_retry_at <= now())
  order by coalesce(next_retry_at, created_at) asc, created_at asc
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
      next_retry_at = null,
      error_message = null
  where id = v_job.id
  returning * into v_job;

  return next v_job;
end;
$$;

-- 4. Update stale-job recovery RPC to apply the same backoff schedule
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
        when attempts >= max_attempts then 'Generation failed'
        when attempts = 1 then 'Worker timed out (attempt 1/' || max_attempts || ') — retrying in 5 minutes...'
        else 'Worker timed out (attempt ' || attempts || '/' || max_attempts || ') — retrying in 1 hour...'
      end,
      next_retry_at = case
        when attempts >= max_attempts then null
        when attempts = 1 then now() + interval '5 minutes'
        else now() + interval '1 hour'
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

-- Re-verify RPC permissions (service_role only)
revoke all on function public.santa_claim_next_video_job(text, text[]) from public, anon, authenticated;
grant execute on function public.santa_claim_next_video_job(text, text[]) to service_role;

revoke all on function public.santa_requeue_stale_video_jobs(integer) from public, anon, authenticated;
grant execute on function public.santa_requeue_stale_video_jobs(integer) to service_role;
