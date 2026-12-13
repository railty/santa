-- =============================================================================
-- Santa's Video Workshop — Phase 1: Credit System, Pricing Config & Coupons
-- Prefixed with `santa_` to share the `dondom` Supabase project safely.
-- All monetary amounts are stored as integer cents (e.g. 1000 = $10.00).
-- =============================================================================

-- 1. Singleton pricing & credit configuration table (editable by future Admin UI)
create table if not exists public.santa_credit_config (
  id integer primary key default 1 check (id = 1),
  welcome_credit_cents integer not null default 1000 check (welcome_credit_cents >= 0),
  price_15s_cents integer not null default 499 check (price_15s_cents >= 0),
  price_30s_cents integer not null default 899 check (price_30s_cents >= 0),
  allowed_topup_cents integer[] not null default array[1000, 2500, 5000, 10000],
  updated_at timestamptz not null default now()
);

insert into public.santa_credit_config (id, welcome_credit_cents, price_15s_cents, price_30s_cents, allowed_topup_cents)
values (1, 1000, 499, 899, array[1000, 2500, 5000, 10000])
on conflict (id) do nothing;

alter table public.santa_credit_config enable row level security;

drop policy if exists "Anyone can read santa credit config" on public.santa_credit_config;
create policy "Anyone can read santa credit config"
  on public.santa_credit_config
  for select
  to anon, authenticated
  using (true);

-- 2. Per-user credit wallets (lazy-created on first credit action)
create table if not exists public.santa_credit_wallets (
  user_id uuid primary key references auth.users (id) on delete cascade,
  balance_cents integer not null default 0 check (balance_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.santa_credit_wallets enable row level security;

drop policy if exists "Users can view their own santa credit wallet" on public.santa_credit_wallets;
create policy "Users can view their own santa credit wallet"
  on public.santa_credit_wallets
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Immutable credit transaction ledger (audit trail + idempotency)
create table if not exists public.santa_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  delta_cents integer not null check (delta_cents <> 0),
  balance_after_cents integer not null check (balance_after_cents >= 0),
  entry_type text not null check (
    entry_type in (
      'welcome_bonus',
      'video_charge',
      'video_refund',
      'coupon_redeem',
      'stripe_topup',
      'admin_adjustment'
    )
  ),
  reference_id text,
  description text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists santa_credit_ledger_user_idx
  on public.santa_credit_ledger (user_id, created_at desc);

create unique index if not exists santa_credit_ledger_idempotency_idx
  on public.santa_credit_ledger (user_id, entry_type, reference_id)
  where reference_id is not null;

alter table public.santa_credit_ledger enable row level security;

drop policy if exists "Users can view their own santa credit ledger" on public.santa_credit_ledger;
create policy "Users can view their own santa credit ledger"
  on public.santa_credit_ledger
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 4. 6-letter coupon codes ($10, $25, $50, $100)
create table if not exists public.santa_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (
    code = upper(code)
    and char_length(code) = 6
    and code ~ '^[A-Z]{6}$'
  ),
  amount_cents integer not null check (amount_cents in (1000, 2500, 5000, 10000)),
  max_redemptions integer not null default 1 check (max_redemptions >= 1),
  redemption_count integer not null default 0 check (
    redemption_count >= 0
    and redemption_count <= max_redemptions
  ),
  is_active boolean not null default true,
  note text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.santa_coupons enable row level security;
-- No public select policy on santa_coupons; accessed only via service_role RPCs / CLI / Admin UI.

-- 5. Coupon redemption records (prevents same user redeeming same coupon twice)
create table if not exists public.santa_coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.santa_coupons (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  code text not null,
  amount_cents integer not null,
  redeemed_at timestamptz not null default now(),
  unique (coupon_id, user_id)
);

create index if not exists santa_coupon_redemptions_user_idx
  on public.santa_coupon_redemptions (user_id, redeemed_at desc);

alter table public.santa_coupon_redemptions enable row level security;

drop policy if exists "Users can view their own santa coupon redemptions" on public.santa_coupon_redemptions;
create policy "Users can view their own santa coupon redemptions"
  on public.santa_coupon_redemptions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 6. Track video cost & refund state on santa_video_jobs
alter table public.santa_video_jobs
  add column if not exists cost_cents integer not null default 0 check (cost_cents >= 0),
  add column if not exists refunded_at timestamptz;

-- 7. Shared updated_at trigger helper
create or replace function public.set_santa_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_santa_credit_config_updated_at on public.santa_credit_config;
create trigger trg_santa_credit_config_updated_at
  before update on public.santa_credit_config
  for each row
  execute function public.set_santa_updated_at();

drop trigger if exists trg_santa_credit_wallets_updated_at on public.santa_credit_wallets;
create trigger trg_santa_credit_wallets_updated_at
  before update on public.santa_credit_wallets
  for each row
  execute function public.set_santa_updated_at();

drop trigger if exists trg_santa_coupons_updated_at on public.santa_coupons;
create trigger trg_santa_coupons_updated_at
  before update on public.santa_coupons
  for each row
  execute function public.set_santa_updated_at();

-- =============================================================================
-- 8. Atomic RPCs (service_role only)
-- =============================================================================

-- 8a. Ensure a user has a wallet row (granting welcome credit once) and return it locked.
create or replace function public.santa_ensure_credit_wallet(
  p_user_id uuid
)
returns public.santa_credit_wallets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg public.santa_credit_config;
  v_wallet public.santa_credit_wallets;
  v_inserted_count integer := 0;
begin
  select * into v_cfg from public.santa_credit_config where id = 1;
  if not found then
    v_cfg.welcome_credit_cents := 1000;
  end if;

  insert into public.santa_credit_wallets (user_id, balance_cents)
  values (p_user_id, v_cfg.welcome_credit_cents)
  on conflict (user_id) do nothing;

  get diagnostics v_inserted_count = row_count;

  select *
    into v_wallet
  from public.santa_credit_wallets
  where user_id = p_user_id
  for update;

  if v_inserted_count > 0 and v_cfg.welcome_credit_cents > 0 then
    insert into public.santa_credit_ledger (
      user_id,
      delta_cents,
      balance_after_cents,
      entry_type,
      reference_id,
      description
    )
    values (
      p_user_id,
      v_cfg.welcome_credit_cents,
      v_wallet.balance_cents,
      'welcome_bonus',
      'welcome:' || p_user_id::text,
      'Welcome credit from Santa''s Workshop'
    )
    on conflict do nothing;
  end if;

  return v_wallet;
end;
$$;

-- 8b. Read-only credit summary (does NOT create a wallet for casual visitors)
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

-- 8c. Atomic video job enqueue + credit deduction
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
  v_new_balance integer;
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

  v_new_balance := v_wallet.balance_cents - v_cost_cents;

  update public.santa_credit_wallets
  set balance_cents = v_new_balance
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
    cost_cents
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
    v_cost_cents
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
      jsonb_build_object('jobId', v_job.id, 'childName', p_child_name, 'durationMode', p_duration_mode)
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'job', to_jsonb(v_job),
    'balanceCents', v_new_balance,
    'costCents', v_cost_cents
  );
end;
$$;

-- 8d. Atomic 6-letter coupon redemption
create or replace function public.santa_redeem_coupon(
  p_user_id uuid,
  p_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_coupon public.santa_coupons;
  v_wallet public.santa_credit_wallets;
  v_new_balance integer;
begin
  if v_code !~ '^[A-Z]{6}$' then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_FORMAT',
      'error', 'Coupon code must be exactly 6 letters (A-Z).'
    );
  end if;

  select *
    into v_coupon
  from public.santa_coupons
  where code = v_code
  for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_CODE',
      'error', 'Coupon code not found. Please check the 6 letters and try again.'
    );
  end if;

  if not v_coupon.is_active then
    return jsonb_build_object(
      'ok', false,
      'code', 'COUPON_INACTIVE',
      'error', 'This coupon code is no longer active.'
    );
  end if;

  if v_coupon.expires_at is not null and v_coupon.expires_at <= now() then
    return jsonb_build_object(
      'ok', false,
      'code', 'COUPON_EXPIRED',
      'error', 'This coupon code has expired.'
    );
  end if;

  if exists (
    select 1
    from public.santa_coupon_redemptions
    where coupon_id = v_coupon.id
      and user_id = p_user_id
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_REDEEMED',
      'error', 'You have already redeemed this coupon code.'
    );
  end if;

  if v_coupon.redemption_count >= v_coupon.max_redemptions then
    return jsonb_build_object(
      'ok', false,
      'code', 'COUPON_EXHAUSTED',
      'error', 'This coupon code has already been used.'
    );
  end if;

  v_wallet := public.santa_ensure_credit_wallet(p_user_id);
  v_new_balance := v_wallet.balance_cents + v_coupon.amount_cents;

  update public.santa_credit_wallets
  set balance_cents = v_new_balance
  where user_id = p_user_id;

  update public.santa_coupons
  set redemption_count = redemption_count + 1
  where id = v_coupon.id;

  insert into public.santa_coupon_redemptions (coupon_id, user_id, code, amount_cents)
  values (v_coupon.id, p_user_id, v_coupon.code, v_coupon.amount_cents);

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
    v_coupon.amount_cents,
    v_new_balance,
    'coupon_redeem',
    v_coupon.id::text,
    'Coupon redeemed (' || v_coupon.code || ')',
    jsonb_build_object('couponId', v_coupon.id, 'code', v_coupon.code)
  );

  return jsonb_build_object(
    'ok', true,
    'code', v_coupon.code,
    'amountCents', v_coupon.amount_cents,
    'balanceCents', v_new_balance
  );
end;
$$;

-- 8e. Idempotent refund for a permanently failed video job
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

  update public.santa_credit_wallets
  set balance_cents = v_new_balance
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
    jsonb_build_object('jobId', v_job.id, 'reason', coalesce(p_reason, 'Video generation failed'))
  )
  on conflict do nothing;

  return jsonb_build_object(
    'ok', true,
    'refunded', true,
    'amountCents', v_job.cost_cents,
    'balanceCents', v_new_balance
  );
end;
$$;

-- 8f. Update stale-job recovery RPC to auto-refund any job that permanently fails
create or replace function public.santa_requeue_stale_video_jobs(
  p_stale_minutes integer default 15
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_failed_job record;
begin
  with updated as (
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
      and heartbeat_at < now() - make_interval(mins => p_stale_minutes)
    returning id, status, cost_cents, refunded_at
  )
  select count(*) into v_count from updated;

  -- Refund any stale job that transitioned to failed and has not been refunded yet
  for v_failed_job in
    select id
    from public.santa_video_jobs
    where status = 'failed'
      and cost_cents > 0
      and refunded_at is null
  loop
    perform public.santa_refund_video_job(v_failed_job.id, 'Worker timed out after max attempts');
  end loop;

  return v_count;
end;
$$;

-- Restrict all credit RPCs to service_role only
revoke all on function public.santa_ensure_credit_wallet(uuid) from public, anon, authenticated;
grant execute on function public.santa_ensure_credit_wallet(uuid) to service_role;

revoke all on function public.santa_get_credit_summary(uuid, integer) from public, anon, authenticated;
grant execute on function public.santa_get_credit_summary(uuid, integer) to service_role;

revoke all on function public.santa_enqueue_video_with_credit(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.santa_enqueue_video_with_credit(uuid, text, text, text, text, jsonb) to service_role;

revoke all on function public.santa_redeem_coupon(uuid, text) from public, anon, authenticated;
grant execute on function public.santa_redeem_coupon(uuid, text) to service_role;

revoke all on function public.santa_refund_video_job(uuid, text) from public, anon, authenticated;
grant execute on function public.santa_refund_video_job(uuid, text) to service_role;

revoke all on function public.santa_requeue_stale_video_jobs(integer) from public, anon, authenticated;
grant execute on function public.santa_requeue_stale_video_jobs(integer) to service_role;
