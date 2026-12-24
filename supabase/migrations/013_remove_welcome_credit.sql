-- Remove initial welcome credit for new/anonymous users.
-- Existing wallets that already received a welcome bonus keep their balance.

alter table public.santa_credit_config
  alter column welcome_credit_cents set default 0;

update public.santa_credit_config
set welcome_credit_cents = 0
where id = 1;
