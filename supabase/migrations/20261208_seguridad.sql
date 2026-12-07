-- Seguridad (auditoría 7 dic 2026). Ejecutar en el SQL editor de Supabase ANTES de desplegar el código.
-- Respaldo de las políticas actuales (para revertir si hiciera falta):
create table if not exists public.pg_policies_backup_20261208 as
  select now() as saved_at, * from pg_policies
  where schemaname in ('public', 'storage');
alter table public.pg_policies_backup_20261208 enable row level security;
revoke all on public.pg_policies_backup_20261208 from anon, authenticated;

begin;

-- 1) profiles: un usuario no puede cambiar su rol ni su marca de prueba.
create or replace function public.protect_profile_privileged_columns()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.role := 'client';
      new.is_test := false;
    else
      if new.role is distinct from old.role or new.is_test is distinct from old.is_test then
        raise exception 'No autorizado para cambiar role/is_test';
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists protect_profile_privileged_columns on public.profiles;
create trigger protect_profile_privileged_columns
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileged_columns();

-- Políticas "Service role ..." que en realidad aplicaban a cualquier rol con check true
drop policy if exists "Service role can insert profiles" on public.profiles;
drop policy if exists "Service role can insert balances" on public.user_balances;

-- 2) transfer_requests: solo se crean vía API (service role), nunca directo desde el cliente
drop policy if exists "Users insert own transfer requests" on public.transfer_requests;
drop policy if exists "Users can create transfer requests" on public.transfer_requests;

-- 3) Comprobantes privados (el admin los ve con URL firmada)
update storage.buckets set public = false where id = 'transfer-receipts';

-- 4) Un número de comprobante solo una vez (falla si ya hay duplicados: revisar antes)
create unique index if not exists transfer_requests_reference_active_uniq
  on public.transfer_requests (reference_number)
  where reference_number is not null and status in ('pending', 'approved');

-- 5) Ajuste atómico del saldo de energía (bloquea la fila; nunca deja saldo negativo)
create or replace function public.adjust_kwh(p_user_id uuid, p_delta numeric)
returns table (kwh_before numeric, kwh_applied numeric, kwh_after numeric)
language plpgsql as $$
declare
  v_before numeric;
  v_applied numeric;
begin
  insert into public.user_balances (user_id, kwh_balance)
  values (p_user_id, 0)
  on conflict (user_id) do nothing;

  select ub.kwh_balance into v_before
  from public.user_balances ub
  where ub.user_id = p_user_id
  for update;

  v_before := coalesce(v_before, 0);
  v_applied := case when p_delta < 0 then -least(-p_delta, greatest(v_before, 0)) else p_delta end;

  update public.user_balances
  set kwh_balance = round(v_before + v_applied, 3), updated_at = now()
  where user_id = p_user_id;

  return query select v_before, round(v_applied, 3), round(v_before + v_applied, 3);
end $$;

revoke all on function public.adjust_kwh(uuid, numeric) from public, anon, authenticated;
grant execute on function public.adjust_kwh(uuid, numeric) to service_role;

commit;
