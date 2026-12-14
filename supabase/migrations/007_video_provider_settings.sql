-- =============================================================================
-- Santa's Video Workshop — Dynamic Video Provider Routing Settings
-- Single-row table controlled from the /claus admin panel:
--   - Neither enabled  -> jobs stay queued for local ComfyUI worker (.ps1)
--   - One enabled      -> Cloudflare Worker dispatches GitHub Actions cloud worker
--   - Both enabled     -> Replicate primary, automatic failover to MiniMax
-- =============================================================================

create table if not exists public.santa_settings (
  id integer primary key default 1 check (id = 1),
  cloud_replicate_enabled boolean not null default true,
  cloud_minimax_enabled boolean not null default false,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- Keep updated_at current automatically
create or replace function public.set_santa_settings_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_santa_settings_updated_at on public.santa_settings;
create trigger trg_santa_settings_updated_at
  before update on public.santa_settings
  for each row
  execute function public.set_santa_settings_updated_at();

-- Enable RLS with no public/authenticated policies (service_role only)
alter table public.santa_settings enable row level security;

-- Seed default single row (matches existing production behavior: Replicate cloud ON)
insert into public.santa_settings (id, cloud_replicate_enabled, cloud_minimax_enabled)
values (1, true, false)
on conflict (id) do nothing;
