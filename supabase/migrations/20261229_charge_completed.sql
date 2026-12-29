-- Aviso de "Carga completa" (28 dic 2026).
-- Solo agrega una columna (no borra ni cambia datos). La app y el CSMS funcionan sin ella (sin el aviso),
-- así que puede aplicarse antes o después de desplegar; mejor antes.

-- Momento en que el CSMS dio la carga por completa: el auto lleva 10 min sin pedir energía (SuspendedEV).
-- La sesión sigue abierta. Vuelve a null si el auto retoma la carga.
alter table public.charging_sessions add column if not exists charge_completed_at timestamptz;
