-- Genera (en producción, solo lectura) las extensiones que hay que crear en staging ANTES del esquema.

-- 1. Extensiones (las de Supabase que ya vienen instaladas se saltan con IF NOT EXISTS)
SELECT format('CREATE EXTENSION IF NOT EXISTS %I WITH SCHEMA %I;', e.extname, n.nspname)
FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname NOT IN ('plpgsql')
ORDER BY e.extname;
