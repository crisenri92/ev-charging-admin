-- Alertas por WhatsApp (CallMeBot) y/o Telegram desde Supabase: 10 dic 2026.
--
-- Por qué en Supabase y no en Railway ni en GitHub Actions:
--   * Un servidor no puede avisar de su propia caída: el monitor debe vivir fuera de Railway.
--   * Los cron de GitHub Actions están muy retrasados en este repo ("*/5" corre cada ~10 h).
--   * Supabase ya corre pg_cron cada minuto (corte por saldo) y trae pg_net para hacer HTTP.
--
-- Qué avisa (un solo mensaje por minuto como máximo, con todo lo nuevo agrupado):
--   * recargat.app o el CSMS sin responder 3 minutos seguidos, y su vuelta (2 respuestas OK).
--   * Cargador sin comunicarse más de N minutos (por defecto 10), y su vuelta con la duración.
--     Si el CSMS está caído (o volvió hace menos de N min) no se evalúan los cargadores: el aviso
--     del CSMS ya lo cubre y así no llega un mensaje por cargador.
--   * Cargador en Faulted más de 2 minutos, y cuando sale de Faulted.
--   * Recordatorio cada 3 h mientras algo siga caído.
--
-- Secretos (NO van en el código). Una sola vez, en el SQL Editor de Supabase. Canal WhatsApp y/o Telegram:
--   select vault.create_secret('<apikey de CallMeBot>', 'callmebot_apikey');
--   select vault.create_secret('+593XXXXXXXXX', 'alert_whatsapp_phone');
--   select vault.create_secret('<token de @BotFather>', 'telegram_bot_token');
--   select vault.create_secret('<chat_id>', 'telegram_chat_id');
-- Sin secretos el monitor corre igual pero no envía nada (queda registrado en alert_log).
--
-- Desactivar todo:  select cron.unschedule('monitor-alertas');
-- Probar el envío:  select public.alert_send('Prueba de alertas recargat');

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ─── Configuración editable sin desplegar ───────────────────────────────────
create table if not exists public.monitor_config (
  key   text primary key,
  value text not null
);
insert into public.monitor_config (key, value) values
  ('charger_offline_min', '10'),     -- minutos sin comunicación para avisar
  ('charger_faulted_min', '2'),      -- minutos en Faulted para avisar
  ('service_fail_count',  '3'),      -- fallos seguidos (1 por minuto) para declarar caído un servicio
  ('service_ok_count',    '2'),      -- respuestas OK seguidas para declararlo recuperado
  ('reminder_min',        '180'),    -- recordatorio mientras siga caído
  ('url_app',  'https://recargat.app/api/health'),
  ('url_csms', 'https://ev-charging-csms-production.up.railway.app/health')
on conflict (key) do nothing;

-- ─── Estado de cada cosa vigilada ───────────────────────────────────────────
create table if not exists public.monitor_state (
  key            text primary key,          -- 'svc:app', 'svc:csms', 'chg:CHARGER001', 'flt:CHARGER001'
  status         text not null default 'up', -- 'up' | 'down'
  fail_count     int  not null default 0,
  ok_count       int  not null default 0,
  down_since     timestamptz,
  last_alert_at  timestamptz,
  last_request   bigint,                    -- id de pg_net de la última comprobación HTTP
  last_detail    text,
  updated_at     timestamptz not null default now()
);

create table if not exists public.alert_log (
  id         bigserial primary key,
  created_at timestamptz not null default now(),
  message    text not null,
  sent       boolean not null,
  request_id bigint
);

-- Solo el servidor (service_role) toca estas tablas: RLS activo y sin políticas.
alter table public.monitor_config enable row level security;
alter table public.monitor_state  enable row level security;
alter table public.alert_log      enable row level security;

create or replace function public.monitor_cfg(p_key text, p_default text)
returns text language sql stable as $$
  select coalesce((select value from public.monitor_config where key = p_key), p_default);
$$;

-- ─── Envío: WhatsApp (CallMeBot) y/o Telegram, según qué secretos existan ────
create or replace function public.alert_send(p_text text)
returns bigint
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_key   text;
  v_phone text;
  v_tg    text;
  v_chat  text;
  v_req   bigint;
  v_text  text := left(p_text, 1500);
begin
  select decrypted_secret into v_key   from vault.decrypted_secrets where name = 'callmebot_apikey';
  select decrypted_secret into v_phone from vault.decrypted_secrets where name = 'alert_whatsapp_phone';
  select decrypted_secret into v_tg    from vault.decrypted_secrets where name = 'telegram_bot_token';
  select decrypted_secret into v_chat  from vault.decrypted_secrets where name = 'telegram_chat_id';
  -- pg_net codifica los params en la URL.
  if v_key is not null and v_phone is not null then
    select net.http_get(
      url := 'https://api.callmebot.com/whatsapp.php',
      params := jsonb_build_object('phone', v_phone, 'text', v_text, 'apikey', v_key),
      timeout_milliseconds := 15000
    ) into v_req;
  end if;
  if v_tg is not null and v_chat is not null then
    select net.http_get(
      url := 'https://api.telegram.org/bot' || v_tg || '/sendMessage',
      params := jsonb_build_object('chat_id', v_chat, 'text', v_text),
      timeout_milliseconds := 15000
    ) into v_req;
  end if;
  insert into public.alert_log (message, sent, request_id) values (v_text, v_req is not null, v_req);
  return v_req;
end;
$$;
revoke all on function public.alert_send(text) from public, anon, authenticated;

create or replace function public.monitor_fmt_dur(p interval)
returns text language sql immutable as $$
  select case
    when p < interval '1 hour' then greatest(1, floor(extract(epoch from p) / 60))::int || ' min'
    else floor(extract(epoch from p) / 3600)::int || ' h ' || (floor(extract(epoch from p) / 60)::int % 60) || ' min'
  end;
$$;

-- ─── Un servicio HTTP: lee el resultado anterior y lanza la siguiente comprobación ─
create or replace function public.monitor_check_service(p_key text, p_name text, p_url text, p_msgs inout text[])
language plpgsql security definer set search_path = public, extensions
as $$
declare
  st        public.monitor_state;
  r_status  int;
  r_timeout boolean;
  r_err     text;
  r_found   boolean := false;
  ok        boolean;
  n_fail    int := public.monitor_cfg('service_fail_count', '3')::int;
  n_ok      int := public.monitor_cfg('service_ok_count', '2')::int;
  remind    interval := (public.monitor_cfg('reminder_min', '180') || ' minutes')::interval;
  v_req     bigint;
begin
  insert into public.monitor_state (key) values (p_key) on conflict (key) do nothing;
  select * into st from public.monitor_state where key = p_key for update;

  if st.last_request is not null then
    select status_code, timed_out, error_msg, true
      into r_status, r_timeout, r_err, r_found
      from net._http_response where id = st.last_request;
    ok := coalesce(r_found, false) and coalesce(r_status, 0) between 200 and 299 and not coalesce(r_timeout, false);

    if ok then
      st.ok_count := st.ok_count + 1; st.fail_count := 0;
      if st.status = 'down' and st.ok_count >= n_ok then
        p_msgs := p_msgs || format('✅ %s volvió (estuvo caído %s).', p_name, public.monitor_fmt_dur(now() - st.down_since));
        st.status := 'up'; st.down_since := null; st.last_alert_at := now();
      end if;
    else
      st.fail_count := st.fail_count + 1; st.ok_count := 0;
      st.last_detail := case when not coalesce(r_found, false) then 'sin respuesta'
                             when r_timeout then 'timeout'
                             when r_status is null then coalesce(r_err, 'error de red')
                             else 'HTTP ' || r_status end;
      if st.status = 'up' and st.fail_count >= n_fail then
        st.status := 'down'; st.down_since := now() - make_interval(mins => n_fail); st.last_alert_at := now();
        p_msgs := p_msgs || format('🔴 %s NO responde (%s, %s min seguidos).', p_name, st.last_detail, n_fail);
      elsif st.status = 'down' and now() - st.last_alert_at >= remind then
        st.last_alert_at := now();
        p_msgs := p_msgs || format('🔴 %s sigue caído desde hace %s (%s).', p_name, public.monitor_fmt_dur(now() - st.down_since), st.last_detail);
      end if;
    end if;
  end if;

  select net.http_get(url := p_url, timeout_milliseconds := 20000) into v_req;
  update public.monitor_state
     set status = st.status, fail_count = st.fail_count, ok_count = st.ok_count, down_since = st.down_since,
         last_alert_at = st.last_alert_at, last_detail = st.last_detail, last_request = v_req, updated_at = now()
   where key = p_key;
end;
$$;

-- ─── Tick principal (cada minuto) ───────────────────────────────────────────
create or replace function public.monitor_tick()
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  msgs       text[] := '{}';
  csms_down  boolean;
  csms_grace boolean;
  off_after  interval := (public.monitor_cfg('charger_offline_min', '10') || ' minutes')::interval;
  flt_after  interval := (public.monitor_cfg('charger_faulted_min', '2') || ' minutes')::interval;
  remind     interval := (public.monitor_cfg('reminder_min', '180') || ' minutes')::interval;
  c          record;
  st         public.monitor_state;
  last_seen  timestamptz;
  is_off     boolean;
  is_flt     boolean;
begin
  -- Evita dos ticks a la vez (si uno se atrasa).
  if not pg_try_advisory_xact_lock(hashtext('monitor_tick')) then return; end if;

  select public.monitor_check_service('svc:app',  'recargat.app', public.monitor_cfg('url_app',  'https://recargat.app/api/health'), msgs) into msgs;
  select public.monitor_check_service('svc:csms', 'Servidor de cargadores (CSMS)', public.monitor_cfg('url_csms', 'https://ev-charging-csms-production.up.railway.app/health'), msgs) into msgs;
  -- Con el CSMS caído (o recién vuelto) todos los cargadores parecen desconectados: no se evalúan
  -- hasta pasado el umbral desde su vuelta, para no mandar un aviso por cargador.
  select status = 'down', status = 'down' or coalesce(last_alert_at > now() - off_after, false)
    into csms_down, csms_grace from public.monitor_state where key = 'svc:csms';

  for c in select id, status, last_heartbeat, updated_at from public.chargers loop
    last_seen := greatest(c.last_heartbeat, c.updated_at);
    is_off := last_seen is null or last_seen < now() - off_after;
    is_flt := not is_off and c.status = 'Faulted';

    -- Sin comunicación
    insert into public.monitor_state (key, status) values ('chg:' || c.id, case when is_off then 'down' else 'up' end)
      on conflict (key) do nothing;  -- un cargador que ya estaba apagado al instalar esto no genera aviso
    select * into st from public.monitor_state where key = 'chg:' || c.id for update;
    if coalesce(csms_grace, false) then
      null;  -- en gracia: no se cambia el estado de conexión de los cargadores
    elsif is_off and st.status = 'up' then
      update public.monitor_state set status = 'down', down_since = last_seen, last_alert_at = now(), updated_at = now() where key = st.key;
      msgs := msgs || format('🔌 %s sin conexión desde hace %s (último contacto %s).', c.id,
          public.monitor_fmt_dur(now() - last_seen), to_char(last_seen at time zone 'America/Guayaquil', 'DD/MM HH24:MI'));
    elsif is_off and st.status = 'down' and now() - st.last_alert_at >= remind then
      update public.monitor_state set last_alert_at = now(), updated_at = now() where key = st.key;
      msgs := msgs || format('🔌 %s sigue sin conexión (%s).', c.id, public.monitor_fmt_dur(now() - coalesce(st.down_since, last_seen)));
    elsif not is_off and st.status = 'down' then
      update public.monitor_state set status = 'up', last_alert_at = now(), updated_at = now() where key = st.key;
      if st.down_since is not null then
        msgs := msgs || format('✅ %s volvió a conectarse (estuvo fuera %s).', c.id, public.monitor_fmt_dur(now() - st.down_since));
      end if;
      update public.monitor_state set down_since = null where key = st.key;
    end if;

    -- Faulted (se mide desde que lo vemos en Faulted)
    insert into public.monitor_state (key) values ('flt:' || c.id) on conflict (key) do nothing;
    select * into st from public.monitor_state where key = 'flt:' || c.id for update;
    if is_flt then
      if st.down_since is null then
        update public.monitor_state set down_since = now(), updated_at = now() where key = st.key;
      elsif st.status = 'up' and now() - st.down_since >= flt_after then
        update public.monitor_state set status = 'down', last_alert_at = now(), updated_at = now() where key = st.key;
        msgs := msgs || format('⚠️ %s en FALLA (Faulted) desde hace %s. Revisa el panel o reinícialo.', c.id, public.monitor_fmt_dur(now() - st.down_since));
      elsif st.status = 'down' and now() - st.last_alert_at >= remind then
        update public.monitor_state set last_alert_at = now(), updated_at = now() where key = st.key;
        msgs := msgs || format('⚠️ %s sigue en falla (%s).', c.id, public.monitor_fmt_dur(now() - st.down_since));
      end if;
    elsif st.down_since is not null then
      if st.status = 'down' then
        msgs := msgs || format('✅ %s salió de la falla (duró %s).', c.id, public.monitor_fmt_dur(now() - st.down_since));
      end if;
      update public.monitor_state set status = 'up', down_since = null, updated_at = now() where key = st.key;
    end if;
  end loop;

  if array_length(msgs, 1) > 0 then
    perform public.alert_send('recargat ' || to_char(now() at time zone 'America/Guayaquil', 'DD/MM HH24:MI') || E'\n' || array_to_string(msgs, E'\n'));
  end if;

  -- Limpieza
  delete from public.alert_log where created_at < now() - interval '90 days';
end;
$$;
revoke all on function public.monitor_tick() from public, anon, authenticated;
revoke all on function public.monitor_check_service(text, text, text, text[]) from public, anon, authenticated;

-- Programar cada minuto (idempotente: reprograma si ya existía).
select cron.unschedule(jobid) from cron.job where jobname = 'monitor-alertas';
select cron.schedule('monitor-alertas', '* * * * *', $$select public.monitor_tick()$$);
