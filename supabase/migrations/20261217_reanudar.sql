-- Reanudación automática tras un corte de luz (17 dic 2026).
-- Solo agrega una columna (no borra ni cambia datos). Se puede aplicar antes o después de desplegar:
-- el CSMS crea la sesión sin esta columna si aún no existe.

-- Sesión de la que viene esta carga cuando el servidor la reanudó tras un corte de luz.
alter table public.charging_sessions
  add column if not exists resumed_from uuid references public.charging_sessions(id) on delete set null;

create index if not exists charging_sessions_resumed_from_idx
  on public.charging_sessions (resumed_from) where resumed_from is not null;
