-- Corte y cobro por kWh MEDIDOS (revisión 10 dic 2026).
-- Aplicar ANTES de desplegar admin y csms. Solo agrega columnas (no borra ni cambia datos).

-- Última lectura del medidor durante la carga (MeterValues). La usa el CSMS para cortar al agotarse
-- el saldo y el admin para cobrar lo medido si nunca llega el StopTransaction.
alter table public.charging_sessions add column if not exists meter_last numeric;
alter table public.charging_sessions add column if not exists meter_last_at timestamptz;
-- Límite de tiempo pedido por el usuario al iniciar (opcional). El CSMS nunca extiende expires_at más allá.
alter table public.charging_sessions add column if not exists limit_at timestamptz;
-- Origen de la sesión: 'app' (inicio remoto) o 'rfid' (tarjeta en el cargador).
alter table public.charging_sessions add column if not exists source text default 'app';

-- Potencia máxima de cada cargador (kW). Sirve para el corte de respaldo y los minutos estimados.
-- CHARGER001 (VESTEL EVC04, 32 A monofásico) = 7.2. Un BENY 22 kW = 22.
alter table public.chargers add column if not exists max_power_kw numeric not null default 7.2;
