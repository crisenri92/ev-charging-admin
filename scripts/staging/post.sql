-- Genera (en producción, solo lectura) el SQL de lo que pg_dump --schema=public no incluye:
-- triggers sobre auth.users, buckets y políticas de storage, y tareas pg_cron.
-- La salida se ejecuta en staging. No copia filas de clientes.

-- 2. Triggers propios sobre tablas de auth (p. ej. crear el perfil al registrarse)
SELECT format('DROP TRIGGER IF EXISTS %I ON auth.%I; %s;', t.tgname, c.relname, pg_get_triggerdef(t.oid))
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'auth' AND NOT t.tgisinternal;

-- 3. Buckets de storage (solo la definición, sin archivos)
SELECT format(
  'INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES (%L, %L, %L, %s, %s) ON CONFLICT (id) DO NOTHING;',
  id, name, public,
  coalesce(file_size_limit::text, 'NULL'),
  coalesce(quote_literal(allowed_mime_types::text) || '::text[]', 'NULL'))
FROM storage.buckets;

-- 4. Políticas RLS de storage.objects
SELECT format('DROP POLICY IF EXISTS %I ON storage.objects; CREATE POLICY %I ON storage.objects AS %s FOR %s TO %s%s%s;',
  policyname, policyname, permissive, cmd,
  array_to_string(roles, ', '),
  CASE WHEN qual IS NOT NULL THEN ' USING (' || qual || ')' ELSE '' END,
  CASE WHEN with_check IS NOT NULL THEN ' WITH CHECK (' || with_check || ')' ELSE '' END)
FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects';

-- 5. Tareas pg_cron (corte automático por saldo, etc.).
--    Solo se programan las que son SQL puro. Las que llaman a una URL (http/net.*) podrían golpear
--    producción, así que se dejan como comentario para revisarlas y crearlas a mano en staging.
SELECT CASE
  WHEN command ~* '(https?://|net\.http|recargat\.app|railway\.app)'
    THEN format('-- REVISAR (llama a una URL, no se programó; ver cron.job en producción): %s | %s', jobname, schedule)
  ELSE format('SELECT cron.schedule(%L, %L, %L);', jobname, schedule, command)
END
FROM cron.job
WHERE active;
