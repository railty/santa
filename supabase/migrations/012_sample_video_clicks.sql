-- =============================================================================
-- Santa's Video Workshop — Demo / Sample Video Click Tracking
-- Records exact clicks when users open a sample video preview in the frontend,
-- and exposes per-video totals (all-time, 24h, 7d, unique users, by source)
-- in `public.santa_admin_overview()`.
-- =============================================================================

create table if not exists public.santa_sample_video_clicks (
  id bigint generated always as identity primary key,
  video_id text not null check (
    video_id in (
      'fireplace_cabin',
      'cookie_kitchen',
      'northern_lights',
      'toy_workshop',
      'reindeer_stable',
      'mailroom_globe'
    )
  ),
  source text not null default 'chat_starter' check (
    source in ('chat_starter', 'scene_picker')
  ),
  user_id uuid null,
  created_at timestamptz not null default now()
);

create index if not exists idx_santa_sample_video_clicks_video_created
  on public.santa_sample_video_clicks (video_id, created_at desc);

create index if not exists idx_santa_sample_video_clicks_created_at
  on public.santa_sample_video_clicks (created_at desc);

alter table public.santa_sample_video_clicks enable row level security;

revoke all on table public.santa_sample_video_clicks from public, anon, authenticated;
grant select, insert on table public.santa_sample_video_clicks to service_role;
grant usage, select on sequence public.santa_sample_video_clicks_id_seq to service_role;

create or replace function public.santa_admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_users jsonb;
  v_credits jsonb;
  v_conversations jsonb;
  v_jobs jsonb;
  v_sample_videos jsonb;
begin
  -- 1. User counts: both Santa users (visitors + active) and overall shared-project auth.users
  with santa_engaged_ids as (
    select distinct user_id from public.app_conversations where project = 'santa'
    union
    select distinct user_id from public.santa_video_jobs
    union
    select distinct user_id from public.santa_credit_wallets
  ),
  santa_user_ids as (
    select user_id from santa_engaged_ids
    union
    select u.id as user_id
    from auth.users u
    where u.raw_user_meta_data ->> 'project' = 'santa'
  ),
  santa_users as (
    select
      u.id,
      u.created_at,
      u.last_sign_in_at,
      (coalesce(u.is_anonymous, false) or u.email is null) as is_guest,
      (u.raw_user_meta_data ->> 'project' = 'santa') as is_tagged_visitor,
      exists (select 1 from santa_engaged_ids e where e.user_id = u.id) as is_engaged
    from auth.users u
    inner join santa_user_ids s on s.user_id = u.id
  ),
  all_auth_users as (
    select
      u.id,
      u.created_at,
      (coalesce(u.is_anonymous, false) or u.email is null) as is_guest
    from auth.users u
  )
  select jsonb_build_object(
    'santa', jsonb_build_object(
      'total', coalesce((select count(*) from santa_users), 0),
      'guest', coalesce((select count(*) from santa_users where is_guest), 0),
      'registered', coalesce((select count(*) from santa_users where not is_guest), 0),
      'newLast24h', coalesce((select count(*) from santa_users where created_at >= now() - interval '24 hours'), 0),
      'newLast7d', coalesce((select count(*) from santa_users where created_at >= now() - interval '7 days'), 0),
      'activeLast24h', coalesce((select count(*) from santa_users where coalesce(last_sign_in_at, created_at) >= now() - interval '24 hours'), 0),
      'activeLast7d', coalesce((select count(*) from santa_users where coalesce(last_sign_in_at, created_at) >= now() - interval '7 days'), 0),
      'landingVisitors', coalesce((select count(*) from santa_users where is_tagged_visitor), 0),
      'landingVisitorsLast24h', coalesce((select count(*) from santa_users where is_tagged_visitor and created_at >= now() - interval '24 hours'), 0),
      'landingVisitorsLast7d', coalesce((select count(*) from santa_users where is_tagged_visitor and created_at >= now() - interval '7 days'), 0),
      'landingOnlyGuests', coalesce((select count(*) from santa_users where is_tagged_visitor and is_guest and not is_engaged), 0)
    ),
    'authTotal', jsonb_build_object(
      'total', coalesce((select count(*) from all_auth_users), 0),
      'guest', coalesce((select count(*) from all_auth_users where is_guest), 0),
      'registered', coalesce((select count(*) from all_auth_users where not is_guest), 0),
      'newLast24h', coalesce((select count(*) from all_auth_users where created_at >= now() - interval '24 hours'), 0),
      'newLast7d', coalesce((select count(*) from all_auth_users where created_at >= now() - interval '7 days'), 0)
    )
  )
  into v_users;

  -- 2. Credits, coupons & Stripe payments summary
  select jsonb_build_object(
    'walletsCount', coalesce((select count(*) from public.santa_credit_wallets), 0),
    'totalBalanceCents', coalesce((select sum(balance_cents) from public.santa_credit_wallets), 0),
    'totalPaidBalanceCents', coalesce((select sum(paid_balance_cents) from public.santa_credit_wallets), 0),
    'totalSpentCents', coalesce((
      select sum(-delta_cents)
      from public.santa_credit_ledger
      where entry_type = 'video_charge'
    ), 0) - coalesce((
      select sum(delta_cents)
      from public.santa_credit_ledger
      where entry_type = 'video_refund'
    ), 0),
    'totalWelcomeBonusCents', coalesce((
      select sum(delta_cents)
      from public.santa_credit_ledger
      where entry_type = 'welcome_bonus'
    ), 0),
    'totalCouponRedeemedCents', coalesce((
      select sum(amount_cents)
      from public.santa_coupon_redemptions
    ), 0),
    'totalStripeTopupCents', coalesce((
      select sum(amount_cents)
      from public.santa_stripe_payments
    ), 0),
    'totalStripeRefundedCents', coalesce((
      select sum(refunded_cents)
      from public.santa_stripe_payments
    ), 0),
    'stripePaymentsCount', coalesce((select count(*) from public.santa_stripe_payments), 0),
    'couponsTotal', coalesce((select count(*) from public.santa_coupons), 0),
    'couponsActive', coalesce((
      select count(*)
      from public.santa_coupons
      where is_active = true
        and redemption_count < max_redemptions
        and (expires_at is null or expires_at > now())
    ), 0),
    'couponRedemptionsCount', coalesce((select count(*) from public.santa_coupon_redemptions), 0)
  )
  into v_credits;

  -- 3. Conversations summary
  select jsonb_build_object(
    'total', coalesce((select count(*) from public.app_conversations where project = 'santa'), 0),
    'last24h', coalesce((
      select count(*)
      from public.app_conversations
      where project = 'santa'
        and updated_at >= now() - interval '24 hours'
    ), 0),
    'last7d', coalesce((
      select count(*)
      from public.app_conversations
      where project = 'santa'
        and updated_at >= now() - interval '7 days'
    ), 0)
  )
  into v_conversations;

  -- 4. Task queue counts & timing metrics
  with completed_timings as (
    select
      duration_mode,
      provider,
      extract(epoch from (started_at - created_at)) as wait_sec,
      extract(epoch from (completed_at - started_at)) as run_sec,
      extract(epoch from (completed_at - created_at)) as total_sec
    from public.santa_video_jobs
    where status = 'completed'
      and started_at is not null
      and completed_at is not null
      and completed_at >= started_at
  ),
  by_mode as (
    select
      duration_mode,
      count(*) as completed_count,
      round(avg(wait_sec)::numeric, 1) as avg_wait_sec,
      round(avg(run_sec)::numeric, 1) as avg_run_sec,
      round(avg(total_sec)::numeric, 1) as avg_total_sec,
      round((percentile_cont(0.5) within group (order by run_sec))::numeric, 1) as p50_run_sec
    from completed_timings
    group by duration_mode
  )
  select jsonb_build_object(
    'counts', jsonb_build_object(
      'total', coalesce((select count(*) from public.santa_video_jobs), 0),
      'queued', coalesce((select count(*) from public.santa_video_jobs where status = 'queued'), 0),
      'processing', coalesce((select count(*) from public.santa_video_jobs where status = 'processing'), 0),
      'uploading', coalesce((select count(*) from public.santa_video_jobs where status = 'uploading'), 0),
      'completed', coalesce((select count(*) from public.santa_video_jobs where status = 'completed'), 0),
      'failed', coalesce((select count(*) from public.santa_video_jobs where status = 'failed'), 0),
      'last24h', coalesce((select count(*) from public.santa_video_jobs where created_at >= now() - interval '24 hours'), 0)
    ),
    'timings', jsonb_build_object(
      'sampleCount', coalesce((select count(*) from completed_timings), 0),
      'avgWaitSec', (select round(avg(wait_sec)::numeric, 1) from completed_timings),
      'avgRunSec', (select round(avg(run_sec)::numeric, 1) from completed_timings),
      'avgTotalSec', (select round(avg(total_sec)::numeric, 1) from completed_timings),
      'p50RunSec', (select round((percentile_cont(0.5) within group (order by run_sec))::numeric, 1) from completed_timings),
      'p90RunSec', (select round((percentile_cont(0.9) within group (order by run_sec))::numeric, 1) from completed_timings),
      'byDurationMode', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'durationMode', duration_mode,
            'completedCount', completed_count,
            'avgWaitSec', avg_wait_sec,
            'avgRunSec', avg_run_sec,
            'avgTotalSec', avg_total_sec,
            'p50RunSec', p50_run_sec
          )
          order by duration_mode
        )
        from by_mode
      ), '[]'::jsonb)
    )
  )
  into v_jobs;

  -- 5. Demo / sample video clicks summary
  with by_video as (
    select
      video_id,
      count(*)::integer as total,
      count(*) filter (where created_at >= now() - interval '24 hours')::integer as last_24h,
      count(*) filter (where created_at >= now() - interval '7 days')::integer as last_7d,
      count(distinct user_id) filter (where user_id is not null)::integer as unique_users,
      count(*) filter (where source = 'chat_starter')::integer as starter_clicks,
      count(*) filter (where source = 'scene_picker')::integer as scene_picker_clicks
    from public.santa_sample_video_clicks
    group by video_id
  )
  select jsonb_build_object(
    'total', coalesce((select count(*)::integer from public.santa_sample_video_clicks), 0),
    'last24h', coalesce((select count(*)::integer from public.santa_sample_video_clicks where created_at >= now() - interval '24 hours'), 0),
    'last7d', coalesce((select count(*)::integer from public.santa_sample_video_clicks where created_at >= now() - interval '7 days'), 0),
    'uniqueUsers', coalesce((select count(distinct user_id)::integer from public.santa_sample_video_clicks where user_id is not null), 0),
    'byVideo', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'videoId', video_id,
          'total', total,
          'last24h', last_24h,
          'last7d', last_7d,
          'uniqueUsers', unique_users,
          'starterClicks', starter_clicks,
          'scenePickerClicks', scene_picker_clicks
        )
        order by total desc, video_id asc
      )
      from by_video
    ), '[]'::jsonb)
  )
  into v_sample_videos;

  return jsonb_build_object(
    'generatedAt', now(),
    'users', v_users,
    'credits', v_credits,
    'conversations', v_conversations,
    'jobs', v_jobs,
    'sampleVideos', v_sample_videos
  );
end;
$$;

revoke all on function public.santa_admin_overview() from public, anon, authenticated;
grant execute on function public.santa_admin_overview() to service_role;
