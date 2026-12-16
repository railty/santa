-- =============================================================================
-- Santa's Video Workshop — Admin Registered Users List RPC
-- Returns registered (non-anonymous, non-null email) Santa users with basic
-- activity and wallet summary. Matches the exact user set counted by
-- `public.santa_admin_overview()`.
-- Restricted strictly to `service_role`.
-- =============================================================================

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

revoke all on function public.santa_admin_registered_users() from public, anon, authenticated;
grant execute on function public.santa_admin_registered_users() to service_role;
