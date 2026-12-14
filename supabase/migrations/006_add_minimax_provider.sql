-- =============================================================================
-- Allow 'minimax' as an explicit target provider on public.santa_video_jobs
-- (Jobs queued with provider = 'any' already work without this migration.)
-- =============================================================================

alter table public.santa_video_jobs
  drop constraint if exists santa_video_jobs_provider_check;

alter table public.santa_video_jobs
  add constraint santa_video_jobs_provider_check
  check (provider in ('any', 'minimax', 'comfyui', 'replicate'));
