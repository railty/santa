-- =============================================================================
-- Santa's Video Workshop — Admin Dashboard Overview RPC
-- Computes user counts (guest vs registered), credit/coupon totals, and
-- task queue timing metrics in a single server-side query.
-- Restricted strictly to `service_role`.
-- =============================================================================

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
begin
  -- 1. User counts: both Santa-active users and overall shared-project auth.users
  with santa_user_ids as (
    select distinct user_id from public.app_conversations where project = 'santa'
    union
    select distinct user_id from public.santa_video_jobs
    union
    select distinct user_id from public.santa_credit_wallets
  ),
  santa_users as (
    select
      u.id,
      u.created_at,
      u.last_sign_in_at,
      (coalesce(u.is_anonymous, false) or u.email is null) as is_guest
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
      'activeLast7d', coalesce((select count(*) from santa_users where coalesce(last_sign_in_at, created_at) >= now() - interval '7 days'), 0)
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

  -- 2. Credits & coupons summary
  select jsonb_build_object(
    'walletsCount', coalesce((select count(*) from public.santa_credit_wallets), 0),
    'totalBalanceCents', coalesce((select sum(balance_cents) from public.santa_credit_wallets), 0),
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

  return jsonb_build_object(
    'generatedAt', now(),
    'users', v_users,
    'credits', v_credits,
    'conversations', v_conversations,
    'jobs', v_jobs
  );
end;
$$;

revoke all on function public.santa_admin_overview() from public, anon, authenticated;
grant execute on function public.santa_admin_overview() to service_role;
