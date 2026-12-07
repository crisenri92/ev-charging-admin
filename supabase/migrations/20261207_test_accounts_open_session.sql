-- Aplicado en producción el 7 dic 2026 (SQL editor), aprobado por Christian.
-- Una sola sesión abierta por cargador (evita filas duplicadas como la del 2 dic).
create unique index if not exists charging_sessions_one_open_per_charger
  on public.charging_sessions (charger_id) where status in ('active','pending_ocpp');

-- Cuentas de prueba: se excluyen de los totales del panel.
alter table public.profiles add column if not exists is_test boolean not null default false;
