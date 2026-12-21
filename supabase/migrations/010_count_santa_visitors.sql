-- =============================================================================
-- Santa's Video Workshop — Include Santa Landing Visitors in Admin User Counts
-- Includes auth.users tagged with raw_user_meta_data->>'project' = 'santa'
-- (set on anonymous/OTP sign-in from meetsanta.app) in both
-- `public.santa_admin_overview()` and `public.santa_admin_registered_users()`.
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

  return jsonb_build_object(
    'generatedAt', now(),
    'users', v_users,
    'credits', v_credits,
    'conversations', v_conversations,
    'jobs', v_jobs
  );
end;
$$;

create or replace function public.santa_admin_registered_users()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_users jsonb;
begin
  with santa_user_ids as (
    select distinct user_id from public.app_conversations where project = 'santa'
    union
    select distinct user_id from public.santa_video_jobs
    union
    select distinct user_id from public.santa_credit_wallets
    union
    select u.id as user_id
    from auth.users u
    where u.raw_user_meta_data ->> 'project' = 'santa'
  ),
  job_counts as (
    select user_id, count(*)::integer as video_count
    from public.santa_video_jobs
    group by user_id
  ),
  conv_counts as (
    select user_id, count(*)::integer as conversation_count
    from public.app_conversations
    where project = 'santa'
    group by user_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'createdAt', u.created_at,
        'lastSignInAt', u.last_sign_in_at,
        'balanceCents', coalesce(w.balance_cents, 0),
        'videoCount', coalesce(j.video_count, 0),
        'conversationCount', coalesce(c.conversation_count, 0)
      )
      order by u.created_at desc
    ),
    '[]'::jsonb
  )
  into v_users
  from auth.users u
  inner join santa_user_ids s on s.user_id = u.id
  left join public.santa_credit_wallets w on w.user_id = u.id
  left join job_counts j on j.user_id = u.id
  left join conv_counts c on c.user_id = u.id
  where not coalesce(u.is_anonymous, false)
    and u.email is not null;

  return v_users;
end;
$$;

revoke all on function public.santa_admin_overview() from public, anon, authenticated;
grant execute on function public.santa_admin_overview() to service_role;

revoke all on function public.santa_admin_registered_users() from public, anon, authenticated;
grant execute on function public.santa_admin_registered_users() to service_role;
