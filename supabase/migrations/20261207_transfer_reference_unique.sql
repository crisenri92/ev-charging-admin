-- Evita reutilizar un mismo número de comprobante (defensa en BD además del chequeo en la API).
-- Antes de aplicar, verificar que no existan duplicados:
--   select reference_number, count(*) from transfer_requests
--   where reference_number is not null and status in ('pending','approved')
--   group by 1 having count(*) > 1;
create unique index if not exists transfer_requests_reference_active_uniq
  on public.transfer_requests (reference_number)
  where reference_number is not null and status in ('pending', 'approved');
