-- Cargadores de prueba ocultos para los clientes (17 dic 2026).
-- Solo agrega una columna y marca los 2 cargadores de prueba actuales. No borra datos.
-- El código de la app funciona antes y después de aplicarla (filtra en el cliente si la columna existe).

alter table public.chargers add column if not exists is_test boolean not null default false;

update public.chargers set is_test = true
where id in ('IOCHARGER-TEST', 'TESTBROWSER001');

-- Para ocultar/mostrar otro cargador:
--   update public.chargers set is_test = true  where id = '<ID>';
--   update public.chargers set is_test = false where id = '<ID>';
