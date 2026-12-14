-- =============================================================================
-- Santa's Video Workshop — Phase 2: Stripe Card Top-Ups & Card-Only Refunds
--
-- Spend order: Promo/coupon/welcome credits are spent FIRST; paid card credits
-- (`paid_balance_cents`) are spent LAST so card payments remain refundable as
-- long as possible, while promo/coupon credits can NEVER be refunded to a card.
-- =============================================================================

-- 1. Track refundable card-funded balance separately on santa_credit_wallets
alter table public.santa_credit_wallets
  add column if not exists paid_balance_cents integer not null default 0;

alter table public.santa_credit_wallets
  drop constraint if exists santa_credit_wallets_paid_balance_check;

alter table public.santa_credit_wallets
  add constraint santa_credit_wallets_paid_balance_check
  check (paid_balance_cents >= 0 and paid_balance_cents <= balance_cents);

-- 2. Track how much of a video job's cost came from paid card credits
--    so failed-video refunds restore the exact paid vs. promo split.
alter table public.santa_video_jobs
  add column if not exists paid_cost_cents integer not null default 0;

alter table public.santa_video_jobs
  drop constraint if exists santa_video_jobs_paid_cost_check;

alter table public.santa_video_jobs
  add constraint santa_video_jobs_paid_cost_check
  check (paid_cost_cents >= 0 and paid_cost_cents <= cost_cents);

-- 3. Expand santa_credit_ledger.entry_type to allow 'stripe_refund'
alter table public.santa_credit_ledger
  drop constraint if exists santa_credit_ledger_entry_type_check;

alter table public.santa_credit_ledger
  add constraint santa_credit_ledger_entry_type_check
  check (
    entry_type in (
      'welcome_bonus',
      'video_charge',
      'video_refund',
      'coupon_redeem',
      'stripe_topup',
      'stripe_refund',
      'admin_adjustment'
    )
  );

-- 4. Stripe Checkout top-up payments table (source of truth for card refunds)
create table if not exists public.santa_stripe_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  user_email text,
  stripe_session_id text not null unique,
  stripe_payment_intent_id text unique,
  stripe_charge_id text,
  amount_cents integer not null check (amount_cents > 0),
  refunded_cents integer not null default 0 check (
    refunded_cents >= 0
    and refunded_cents <= amount_cents
  ),
  currency text not null default 'usd',
  status text not null default 'completed' check (
    status in ('completed', 'partially_refunded', 'refunded')
  ),
  last_refund_id text,
  last_refund_reason text,
  last_refunded_by text,
  last_refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists santa_stripe_payments_user_idx
  on public.santa_stripe_payments (user_id, created_at desc);

create index if not exists santa_stripe_payments_created_idx
  on public.santa_stripe_payments (created_at desc);

alter table public.santa_stripe_payments enable row level security;

drop policy if exists "Users can view their own santa stripe payments" on public.santa_stripe_payments;
create policy "Users can view their own santa stripe payments"
  on public.santa_stripe_payments
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop trigger if exists trg_santa_stripe_payments_updated_at on public.santa_stripe_payments;
create trigger trg_santa_stripe_payments_updated_at
  before update on public.santa_stripe_payments
  for each row
  execute function public.set_santa_updated_at();

-- =============================================================================
-- 5. Updated RPCs (promo-first spend order + paid_balance_cents exposure)
-- =============================================================================

-- 5a. Read-only credit summary (now includes paidBalanceCents & promoBalanceCents)
create or replace function public.santa_get_credit_summary(
  p_user_id uuid default null,
  p_limit integer default 25
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg public.santa_credit_config;
  v_wallet public.santa_credit_wallets;
  v_has_wallet boolean := false;
  v_balance_cents integer;
  v_paid_balance_cents integer := 0;
  v_ledger jsonb := '[]'::jsonb;
begin
  select * into v_cfg from public.santa_credit_config where id = 1;
  if not found then
    v_cfg.welcome_credit_cents := 1000;
    v_cfg.price_15s_cents := 499;
    v_cfg.price_30s_cents := 899;
    v_cfg.allowed_topup_cents := array[1000, 2500, 5000, 10000];
  end if;

  if p_user_id is not null then
    select * into v_wallet
    from public.santa_credit_wallets
    where user_id = p_user_id;

    if found then
      v_has_wallet := true;
      v_balance_cents := v_wallet.balance_cents;
      v_paid_balance_cents := v_wallet.paid_balance_cents;

      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', l.id,
            'deltaCents', l.delta_cents,
            'balanceAfterCents', l.balance_after_cents,
            'entryType', l.entry_type,
            'referenceId', l.reference_id,
            'description', l.description,
            'createdAt', l.created_at
          )
          order by l.created_at desc
        ),
        '[]'::jsonb
      )
      into v_ledger
      from (
        select *
        from public.santa_credit_ledger
        where user_id = p_user_id
        order by created_at desc
        limit greatest(1, least(coalesce(p_limit, 25), 100))
      ) l;
    else
      v_balance_cents := v_cfg.welcome_credit_cents;
    end if;
  else
    v_balance_cents := v_cfg.welcome_credit_cents;
  end if;

  return jsonb_build_object(
    'balanceCents', v_balance_cents,
    'paidBalanceCents', v_paid_balance_cents,
    'promoBalanceCents', greatest(0, v_balance_cents - v_paid_balance_cents),
    'hasWallet', v_has_wallet,
    'pricing', jsonb_build_object(
      'welcomeCreditCents', v_cfg.welcome_credit_cents,
      'price15sCents', v_cfg.price_15s_cents,
      'price30sCents', v_cfg.price_30s_cents,
      'allowedTopupCents', to_jsonb(v_cfg.allowed_topup_cents)
    ),
    'ledger', v_ledger
  );
end;
$$;

-- 5b. Atomic video job enqueue + credit deduction (spends promo/coupon FIRST, card LAST)
create or replace function public.santa_enqueue_video_with_credit(
  p_user_id uuid,
  p_notify_email text,
  p_provider text,
  p_child_name text,
  p_duration_mode text,
  p_payload jsonb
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

  v_wallet := public.santa_ensure_credit_wallet(p_user_id);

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
    paid_cost_cents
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
    v_paid_used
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
    'job', to_jsonb(v_job),
    'balanceCents', v_new_balance,
    'paidBalanceCents', v_new_paid_balance,
    'costCents', v_cost_cents
  );
end;
$$;

-- 5c. Idempotent refund for a permanently failed video job (restores exact paid_cost_cents)
create or replace function public.santa_refund_video_job(
  p_job_id uuid,
  p_reason text default 'Video generation failed'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.santa_video_jobs;
  v_wallet public.santa_credit_wallets;
  v_new_balance integer;
  v_new_paid_balance integer;
begin
  select *
    into v_job
  from public.santa_video_jobs
  where id = p_job_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Job not found');
  end if;

  if v_job.cost_cents <= 0 or v_job.refunded_at is not null then
    return jsonb_build_object('ok', true, 'refunded', false, 'amountCents', 0);
  end if;

  v_wallet := public.santa_ensure_credit_wallet(v_job.user_id);
  v_new_balance := v_wallet.balance_cents + v_job.cost_cents;
  v_new_paid_balance := least(v_new_balance, v_wallet.paid_balance_cents + coalesce(v_job.paid_cost_cents, 0));

  update public.santa_credit_wallets
  set balance_cents = v_new_balance,
      paid_balance_cents = v_new_paid_balance
  where user_id = v_job.user_id;

  update public.santa_video_jobs
  set refunded_at = now()
  where id = v_job.id;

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
    v_job.user_id,
    v_job.cost_cents,
    v_new_balance,
    'video_refund',
    v_job.id::text,
    'Refund for failed ' || v_job.duration_mode || ' video (' || v_job.child_name || ')',
    jsonb_build_object(
      'jobId', v_job.id,
      'reason', coalesce(p_reason, 'Video generation failed'),
      'paidRestoredCents', coalesce(v_job.paid_cost_cents, 0)
    )
  )
  on conflict do nothing;

  return jsonb_build_object(
    'ok', true,
    'refunded', true,
    'amountCents', v_job.cost_cents,
    'balanceCents', v_new_balance,
    'paidBalanceCents', v_new_paid_balance
  );
end;
$$;

-- =============================================================================
-- 6. New Stripe RPCs (service_role only)
-- =============================================================================

-- 6a. Idempotently record a completed Stripe Checkout top-up
create or replace function public.santa_record_stripe_topup(
  p_user_id uuid,
  p_user_email text,
  p_amount_cents integer,
  p_session_id text,
  p_payment_intent_id text default null,
  p_charge_id text default null,
  p_currency text default 'usd'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.santa_stripe_payments;
  v_wallet public.santa_credit_wallets;
  v_new_balance integer;
  v_new_paid_balance integer;
  v_payment public.santa_stripe_payments;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'error', 'Top-up amount must be positive.');
  end if;

  if coalesce(trim(p_session_id), '') = '' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_SESSION', 'error', 'Missing Stripe session ID.');
  end if;

  -- Idempotency check on stripe_session_id
  select *
    into v_existing
  from public.santa_stripe_payments
  where stripe_session_id = p_session_id;

  if found then
    select * into v_wallet from public.santa_credit_wallets where user_id = v_existing.user_id;
    return jsonb_build_object(
      'ok', true,
      'alreadyRecorded', true,
      'paymentId', v_existing.id,
      'amountCents', v_existing.amount_cents,
      'balanceCents', coalesce(v_wallet.balance_cents, 0),
      'paidBalanceCents', coalesce(v_wallet.paid_balance_cents, 0)
    );
  end if;

  v_wallet := public.santa_ensure_credit_wallet(p_user_id);

  -- Re-check after acquiring wallet lock in case of concurrent confirm + webhook
  select *
    into v_existing
  from public.santa_stripe_payments
  where stripe_session_id = p_session_id;

  if found then
    return jsonb_build_object(
      'ok', true,
      'alreadyRecorded', true,
      'paymentId', v_existing.id,
      'amountCents', v_existing.amount_cents,
      'balanceCents', v_wallet.balance_cents,
      'paidBalanceCents', v_wallet.paid_balance_cents
    );
  end if;

  v_new_balance := v_wallet.balance_cents + p_amount_cents;
  v_new_paid_balance := v_wallet.paid_balance_cents + p_amount_cents;

  update public.santa_credit_wallets
  set balance_cents = v_new_balance,
      paid_balance_cents = v_new_paid_balance
  where user_id = p_user_id;

  insert into public.santa_stripe_payments (
    user_id,
    user_email,
    stripe_session_id,
    stripe_payment_intent_id,
    stripe_charge_id,
    amount_cents,
    currency,
    status
  )
  values (
    p_user_id,
    nullif(trim(coalesce(p_user_email, '')), ''),
    p_session_id,
    nullif(trim(coalesce(p_payment_intent_id, '')), ''),
    nullif(trim(coalesce(p_charge_id, '')), ''),
    p_amount_cents,
    lower(coalesce(nullif(trim(p_currency), ''), 'usd')),
    'completed'
  )
  returning * into v_payment;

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
    p_amount_cents,
    v_new_balance,
    'stripe_topup',
    p_session_id,
    'Card top-up ($' || to_char(p_amount_cents / 100.0, 'FM9999990.00') || ')',
    jsonb_build_object(
      'paymentId', v_payment.id,
      'sessionId', p_session_id,
      'paymentIntentId', p_payment_intent_id,
      'chargeId', p_charge_id
    )
  )
  on conflict do nothing;

  return jsonb_build_object(
    'ok', true,
    'alreadyRecorded', false,
    'paymentId', v_payment.id,
    'amountCents', p_amount_cents,
    'balanceCents', v_new_balance,
    'paidBalanceCents', v_new_paid_balance
  );
end;
$$;

-- 6b. Record a Stripe card refund and deduct ONLY from paid card balance
create or replace function public.santa_record_stripe_refund(
  p_payment_id uuid,
  p_refund_cents integer,
  p_stripe_refund_id text,
  p_reason text default null,
  p_admin_email text default null,
  p_allow_clamp boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.santa_stripe_payments;
  v_wallet public.santa_credit_wallets;
  v_remaining_payment integer;
  v_deduct_paid integer;
  v_new_balance integer;
  v_new_paid_balance integer;
  v_new_refunded integer;
  v_new_status text;
begin
  if p_refund_cents is null or p_refund_cents <= 0 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'error', 'Refund amount must be positive.');
  end if;

  if coalesce(trim(p_stripe_refund_id), '') = '' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_REFUND_ID', 'error', 'Missing Stripe refund ID.');
  end if;

  select *
    into v_payment
  from public.santa_stripe_payments
  where id = p_payment_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Stripe payment not found.');
  end if;

  -- Idempotency check on stripe_refund_id
  if exists (
    select 1
    from public.santa_credit_ledger
    where user_id = v_payment.user_id
      and entry_type = 'stripe_refund'
      and reference_id = p_stripe_refund_id
  ) then
    select * into v_wallet from public.santa_credit_wallets where user_id = v_payment.user_id;
    return jsonb_build_object(
      'ok', true,
      'alreadyRecorded', true,
      'paymentId', v_payment.id,
      'refundedCents', v_payment.refunded_cents,
      'status', v_payment.status,
      'balanceCents', coalesce(v_wallet.balance_cents, 0),
      'paidBalanceCents', coalesce(v_wallet.paid_balance_cents, 0)
    );
  end if;

  v_remaining_payment := v_payment.amount_cents - v_payment.refunded_cents;
  if p_refund_cents > v_remaining_payment then
    return jsonb_build_object(
      'ok', false,
      'code', 'EXCEEDS_PAYMENT',
      'error', 'Refund amount exceeds remaining unrefunded card payment.',
      'remainingPaymentCents', v_remaining_payment
    );
  end if;

  v_wallet := public.santa_ensure_credit_wallet(v_payment.user_id);

  if not p_allow_clamp and p_refund_cents > v_wallet.paid_balance_cents then
    return jsonb_build_object(
      'ok', false,
      'code', 'EXCEEDS_PAID_BALANCE',
      'error', 'Refund amount exceeds user''s refundable card credit balance (promo/coupon credits cannot be refunded to a card).',
      'paidBalanceCents', v_wallet.paid_balance_cents,
      'balanceCents', v_wallet.balance_cents
    );
  end if;

  v_deduct_paid := least(v_wallet.paid_balance_cents, p_refund_cents);
  v_new_paid_balance := v_wallet.paid_balance_cents - v_deduct_paid;
  v_new_balance := greatest(0, v_wallet.balance_cents - v_deduct_paid);

  update public.santa_credit_wallets
  set balance_cents = v_new_balance,
      paid_balance_cents = v_new_paid_balance
  where user_id = v_payment.user_id;

  v_new_refunded := v_payment.refunded_cents + p_refund_cents;
  v_new_status := case
    when v_new_refunded >= v_payment.amount_cents then 'refunded'
    else 'partially_refunded'
  end;

  update public.santa_stripe_payments
  set refunded_cents = v_new_refunded,
      status = v_new_status,
      last_refund_id = p_stripe_refund_id,
      last_refund_reason = coalesce(nullif(trim(p_reason), ''), last_refund_reason),
      last_refunded_by = coalesce(nullif(trim(p_admin_email), ''), last_refunded_by),
      last_refunded_at = now()
  where id = v_payment.id;

  if v_deduct_paid > 0 then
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
      v_payment.user_id,
      -v_deduct_paid,
      v_new_balance,
      'stripe_refund',
      p_stripe_refund_id,
      'Card refund ($' || to_char(p_refund_cents / 100.0, 'FM9999990.00') || ')',
      jsonb_build_object(
        'paymentId', v_payment.id,
        'stripeRefundId', p_stripe_refund_id,
        'stripeRefundCents', p_refund_cents,
        'walletDeductedCents', v_deduct_paid,
        'reason', p_reason,
        'adminEmail', p_admin_email
      )
    )
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'alreadyRecorded', false,
    'paymentId', v_payment.id,
    'refundCents', p_refund_cents,
    'walletDeductedCents', v_deduct_paid,
    'refundedCents', v_new_refunded,
    'status', v_new_status,
    'balanceCents', v_new_balance,
    'paidBalanceCents', v_new_paid_balance
  );
end;
$$;

-- 6c. Update admin overview RPC to include Stripe top-up & refund totals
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

-- Restrict new/updated RPCs to service_role only
revoke all on function public.santa_get_credit_summary(uuid, integer) from public, anon, authenticated;
grant execute on function public.santa_get_credit_summary(uuid, integer) to service_role;

revoke all on function public.santa_enqueue_video_with_credit(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.santa_enqueue_video_with_credit(uuid, text, text, text, text, jsonb) to service_role;

revoke all on function public.santa_refund_video_job(uuid, text) from public, anon, authenticated;
grant execute on function public.santa_refund_video_job(uuid, text) to service_role;

revoke all on function public.santa_record_stripe_topup(uuid, text, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.santa_record_stripe_topup(uuid, text, integer, text, text, text, text) to service_role;

revoke all on function public.santa_record_stripe_refund(uuid, integer, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.santa_record_stripe_refund(uuid, integer, text, text, text, boolean) to service_role;

revoke all on function public.santa_admin_overview() from public, anon, authenticated;
grant execute on function public.santa_admin_overview() to service_role;
