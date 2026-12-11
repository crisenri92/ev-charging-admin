-- Varios conectores por cargador + cierre de sesiones colgadas (10 dic 2026).
-- Seguro de aplicar antes o después del deploy del panel y del CSMS (ambos toleran que falte).
-- Orden recomendado: deploy del panel -> esta migración -> deploy del CSMS.
begin;

-- 1. Transacción OCPP de cada sesión. El CSMS la guarda en StartTransaction; el panel la usa para
--    detener / cerrar exactamente esa carga aunque el cargador tenga varias abiertas.
alter table public.charging_sessions add column if not exists transaction_id bigint;
create index if not exists charging_sessions_transaction_id_idx
  on public.charging_sessions (transaction_id) where transaction_id is not null;

-- 2. Conector de cada sesión (la columna ya existe con default 1): nunca nulo.
update public.charging_sessions set connector_id = 1 where connector_id is null;
alter table public.charging_sessions alter column connector_id set default 1;
alter table public.charging_sessions alter column connector_id set not null;

-- 3. Una sesión abierta por CONECTOR (antes: por cargador, lo que bloqueaba el segundo conector).
create unique index if not exists charging_sessions_one_open_per_connector
  on public.charging_sessions (charger_id, connector_id) where status in ('active','pending_ocpp');
drop index if exists public.charging_sessions_one_open_per_charger;

-- 4. Número de conectores de cada cargador (VESTEL EVC04 = 1, BENY 2x22 = 2).
--    max_power_kw es la potencia máxima POR CONECTOR.
alter table public.chargers add column if not exists connector_count integer not null default 1;
do $$ begin
  alter table public.chargers add constraint chargers_connector_count_check check (connector_count between 1 and 8);
exception when duplicate_object then null; end $$;

-- 5. charger_connectors (estado por conector, lo escribe el CSMS con service role):
--    lectura pública para la app; sin escritura desde el navegador. Hoy tiene RLS sin políticas
--    (nadie lo lee) y permisos de escritura para anon/authenticated.
revoke insert, update, delete, truncate, references, trigger on public.charger_connectors from anon, authenticated;
drop policy if exists charger_connectors_public_read on public.charger_connectors;
create policy charger_connectors_public_read on public.charger_connectors for select using (true);

-- 6. chargers: se eliminan las políticas que dejaban a CUALQUIERA (clave anon pública) crear, editar
--    o borrar cargadores (precio, estado, potencia). El panel ahora escribe vía /api/admin/chargers.
drop policy if exists anon_insert_chargers on public.chargers;
drop policy if exists anon_update_chargers on public.chargers;
drop policy if exists anon_delete_chargers on public.chargers;
revoke insert, update, delete, truncate, references, trigger on public.chargers from anon, authenticated;

commit;
