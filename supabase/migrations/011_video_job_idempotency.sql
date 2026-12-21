-- =============================================================================
-- Santa's Video Workshop — Server-Side Video Job Idempotency
-- Prevents duplicate charges / duplicate jobs from direct API replays,
-- network retries, or multi-tab races.
-- =============================================================================

alter table public.santa_video_jobs
  add column if not exists idempotency_key text;

create unique index if not exists santa_video_jobs_user_idempotency_idx
  on public.santa_video_jobs (user_id, idempotency_key)
  where idempotency_key is not null and status <> 'failed';

create index if not exists santa_video_jobs_user_recent_idx
  on public.santa_video_jobs (user_id, created_at desc);

-- Replace 6-arg overload with backward-compatible 7-arg signature (p_idempotency_key defaults to null)
drop function if exists public.santa_enqueue_video_with_credit(uuid, text, text, text, text, jsonb);

create or replace function public.santa_enqueue_video_with_credit(
  p_user_id uuid,
  p_notify_email text,
  p_provider text,
  p_child_name text,
  p_duration_mode text,
  p_payload jsonb,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg public.santa_credit_config;
  v_wallet public.santa_credit_wallets;
  v_cost_cents integer;
  v_promo_balance integer;
  v_promo_used integer;
  v_paid_used integer;
  v_new_balance integer;
  v_new_paid_balance integer;
  v_job public.santa_video_jobs;
  v_existing public.santa_video_jobs;
  v_key text := nullif(left(trim(coalesce(p_idempotency_key, '')), 128), '');
begin
  if p_duration_mode not in ('15s', '30s') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_DURATION', 'error', 'Invalid duration mode.');
  end if;

  select * into v_cfg from public.santa_credit_config where id = 1;
  if not found then
    v_cost_cents := case when p_duration_mode = '15s' then 499 else 899 end;
  else
    v_cost_cents := case when p_duration_mode = '15s' then v_cfg.price_15s_cents else v_cfg.price_30s_cents end;
  end if;

  -- Acquires FOR UPDATE row lock on the user's wallet, serializing concurrent requests for this user
  v_wallet := public.santa_ensure_credit_wallet(p_user_id);

  -- 1. Explicit Idempotency-Key deduplication (ignores failed/refunded jobs so retries work)
  if v_key is not null then
    select *
      into v_existing
    from public.santa_video_jobs
    where user_id = p_user_id
      and idempotency_key = v_key
      and status <> 'failed'
    order by created_at desc
    limit 1;

    if found then
      return jsonb_build_object(
        'ok', true,
        'deduplicated', true,
        'job', to_jsonb(v_existing),
        'balanceCents', v_wallet.balance_cents,
        'paidBalanceCents', v_wallet.paid_balance_cents,
        'costCents', 0
      );
    end if;
  end if;

  -- 2. Fallback payload deduplication for rapid duplicate requests without an Idempotency-Key
  --    (e.g., second-tab race or direct API replay within 2 minutes)
  select *
    into v_existing
  from public.santa_video_jobs
  where user_id = p_user_id
    and status <> 'failed'
    and child_name = p_child_name
    and duration_mode = p_duration_mode
    and (payload -> 'lines') = (p_payload -> 'lines')
    and created_at >= now() - interval '2 minutes'
  order by created_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'ok', true,
      'deduplicated', true,
      'job', to_jsonb(v_existing),
      'balanceCents', v_wallet.balance_cents,
      'paidBalanceCents', v_wallet.paid_balance_cents,
      'costCents', 0
    );
  end if;

  if v_wallet.balance_cents < v_cost_cents then
    return jsonb_build_object(
      'ok', false,
      'code', 'INSUFFICIENT_CREDITS',
      'error', 'Not enough credits to generate this video.',
      'balanceCents', v_wallet.balance_cents,
      'costCents', v_cost_cents
    );
  end if;

  -- Spend promo/coupon/welcome credits first; only touch paid card credits if needed
  v_promo_balance := greatest(0, v_wallet.balance_cents - v_wallet.paid_balance_cents);
  v_promo_used := least(v_promo_balance, v_cost_cents);
  v_paid_used := v_cost_cents - v_promo_used;

  v_new_balance := v_wallet.balance_cents - v_cost_cents;
  v_new_paid_balance := greatest(0, v_wallet.paid_balance_cents - v_paid_used);

  update public.santa_credit_wallets
  set balance_cents = v_new_balance,
      paid_balance_cents = v_new_paid_balance
  where user_id = p_user_id;

  insert into public.santa_video_jobs (
    user_id,
    notify_email,
    provider,
    status,
    stage,
    progress,
    child_name,
    duration_mode,
    payload,
    cost_cents,
    paid_cost_cents,
    idempotency_key
  )
  values (
    p_user_id,
    p_notify_email,
    coalesce(nullif(p_provider, ''), 'any'),
    'queued',
    'Queued in Santa''s workshop — waiting for the next available elf...',
    5,
    p_child_name,
    p_duration_mode,
    p_payload,
    v_cost_cents,
    v_paid_used,
    v_key
  )
  returning * into v_job;

  if v_cost_cents > 0 then
    insert into public.santa_credit_ledger (
      user_id,
      delta_cents,
      balance_after_cents,
      entry_type,
      reference_id,
      description,
      metadata
    )
    values (
      p_user_id,
      -v_cost_cents,
      v_new_balance,
      'video_charge',
      v_job.id::text,
      p_duration_mode || ' Santa video for ' || p_child_name,
      jsonb_build_object(
        'jobId', v_job.id,
        'childName', p_child_name,
        'durationMode', p_duration_mode,
        'promoUsedCents', v_promo_used,
        'paidUsedCents', v_paid_used
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'deduplicated', false,
    'job', to_jsonb(v_job),
    'balanceCents', v_new_balance,
    'paidBalanceCents', v_new_paid_balance,
    'costCents', v_cost_cents
  );
end;
$$;

revoke all on function public.santa_enqueue_video_with_credit(uuid, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.santa_enqueue_video_with_credit(uuid, text, text, text, text, jsonb, text) to service_role;
