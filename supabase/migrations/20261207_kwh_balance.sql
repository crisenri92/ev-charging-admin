-- Saldo de energía prepagada (kWh). Decidido 2026-12-07: no mostrar saldo en dinero.
-- Paso 1 (aditivo, seguro de correr antes del deploy): columnas nuevas.
alter table public.user_balances
  add column if not exists kwh_balance numeric(12,3) not null default 0;

alter table public.balance_transactions
  add column if not exists kwh_amount numeric(12,3),
  add column if not exists kwh_before numeric(12,3),
  add column if not exists kwh_after  numeric(12,3);

-- Paso 2 (SOLO con aprobación explícita y en el mismo momento del deploy):
-- respaldo + conversión de saldos USD y minutos a kWh a $0.15/kWh y 7.2 kW.
--
-- create table if not exists public.user_balances_backup_20261207 as
--   select * from public.user_balances;
--
-- begin;
-- with conv as (
--   select user_id,
--          round(coalesce(balance,0) / 0.15
--                + coalesce(minutes_balance,0) * 7.2 / 60, 3) as kwh
--   from public.user_balances
--   where coalesce(balance,0) > 0 or coalesce(minutes_balance,0) > 0
-- )
-- insert into public.balance_transactions
--   (user_id, amount, type, description, balance_before, balance_after,
--    minutes_before, minutes_after, kwh_amount, kwh_before, kwh_after)
-- select ub.user_id, 0, 'manual_adjustment',  -- CHECK solo admite recharge|charge_deduction|manual_adjustment|refund
--        'Conversión de saldo a energía ($0.15/kWh)',
--        ub.balance, 0, ub.minutes_balance, 0, conv.kwh, ub.kwh_balance, ub.kwh_balance + conv.kwh
-- from public.user_balances ub join conv using (user_id);
--
-- update public.user_balances ub
--    set kwh_balance = ub.kwh_balance + conv.kwh,
--        balance = 0,
--        minutes_balance = 0,
--        updated_at = now()
--   from conv
--  where conv.user_id = ub.user_id;
-- commit;
