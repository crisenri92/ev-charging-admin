# El CSMS (`ev-charging-csms`)

Servidor que habla OCPP 1.6 con los cargadores. Vive en **otro repositorio** (`crisenri92/ev-charging-csms`, privado), se despliega en Railway como servicio `ev-charging-csms` y **cada push a `main` lo despliega solo**. Leído el 20 de diciembre de 2026 (último commit visto: reanudación sin doble cobro del medidor, PR #12).

La plataforma son **dos repos y dos servicios de Railway**: la web `ev-charging-admin` (clientes, panel, respaldo, corte de respaldo) y este CSMS. El cargador en producción es un Vestel. Cada servicio se despliega por separado: desplegar el CSMS desconecta al cargador unos segundos.

## Qué hay en el repo
| Pieza | Qué hace |
|---|---|
| `server.js` (unas 860 líneas) | Servidor HTTP (Express) y WebSocket (`ws`); rutas, conexión de cargadores, cliente de Supabase |
| `handlers/` | Un archivo por mensaje OCPP: BootNotification, Authorize, StartTransaction, StopTransaction, MeterValues, StatusNotification, Heartbeat y otros |
| `handlers/pending-start.js` | Reintenta el inicio remoto cuando el auto se conecta tarde (ventana de 5 min) |
| `handlers/power-resume.js` | Reanuda la carga tras un corte de luz |
| `handlers/notify-admin.js` | Avisa a la app (admin) para cerrar la sesión y descontar kWh |
| `ocpp-auth.js` | Quién puede conectarse: cargadores dados de alta en `chargers`, y clave Basic opcional por cargador |
| `ocpp-simulator.js` | **Simulador de cargador**: Boot, Status, Heartbeat, Authorize, StartTransaction, MeterValues y StopTransaction. Sirve para pruebas sin cargador físico |
| `public/index.html` | Dashboard sencillo en tiempo real |
| `.github/workflows/ci.yml` | Solo revisa la sintaxis de `server.js`; no hay pruebas |
| `App.js`, `src/screens/`, `app.config.js`, `INSTRUCCIONES.md` | Restos de una app móvil Expo y de la primera instalación; no parecen usarse |

## Rutas (resumen)
- Cargador: `wss://<servidor>/ocpp/<ID>`.
- Para la app: `/api/chargers`, `/api/admin/chargers/{id}/remote-start`, `remote-stop`, `reset`, `get-configuration`, `change-configuration`, altas y bajas de cargadores, estadísticas y usuarios.
- Pagos con Deuna (`/api/payments/...`), apagados mientras Deuna esté pausado.
- `/health` para saber si está vivo.

## Qué hace ante cada situación (leído del código)
- **Corte por saldo:** en cada MeterValues compara los kWh usados con el saldo; si se acaba (con margen), envía RemoteStopTransaction. También mueve `expires_at` para que el corte de respaldo de la app (tarea programada) actúe si dejan de llegar lecturas.
- **Pérdida de red:** no cierra la carga. Conserva la sesión (en memoria y como activa en la base de datos); el cargador sigue cargando y envía StopTransaction al reconectar. Si el cargador está sin conexión, el RemoteStop **no puede enviarse**.
- **Reconexión:** si el socket anterior sigue "abierto", lo reemplaza y conserva la sesión.
- **Corte de luz:** el cargador se apaga y, al volver, entrega el StopTransaction PowerLoss que tenía en cola (la reanudación tardó unos 4 minutos en las pruebas del 17 de diciembre) con el conector en Preparing. Se reanuda solo si la luz volvió en menos de 15 minutos, el cable nunca se desenchufó y es el mismo usuario con saldo. La sesión anterior se cobra por el medidor, la nueva se enlaza (`resumed_from`) y empieza desde la lectura final, sin cobrar dos veces los Wh que el medidor pierde. Si no se cumple, el cliente ve "Carga interrumpida" y puede reiniciar. Limitación: el estado vive en memoria, así que un reinicio del CSMS durante el corte pierde la reanudación.
- **Reinicio del CSMS (por ejemplo, un deploy):** el estado en memoria se pierde; los cargadores se reconectan y la sesión se restaura desde la base de datos al detenerse.
- **Cobro:** el CSMS no cobra; avisa a la app, que cierra y cobra en `closeAndBillSession`.

## Variables de entorno (solo nombres)
Base: `PORT`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` (y `SUPABASE_ANON_KEY` en un punto), `ADMIN_SECRET`, `ADMIN_APP_URL`.
Cargadores: `OCPP_REQUIRE_REGISTERED`, `OCPP_CHARGER_PASSWORDS`, `OCPP_ADMIN_ID_TAGS`, `DEFAULT_CHARGER_POWER_KW`.
Corte y reanudación: `CUTOFF_SAFETY_KWH`, `METER_SAMPLE_INTERVAL_S`, `RESUME_WINDOW_MIN`, `RESUME_MIN_KWH`, `RESUME_AFTER_POWER_LOSS`, `PENDING_START_WINDOW_MIN`, `PENDING_START_RETRY`, `PENDING_START_REARM_S`, `PENDING_START_GUARD_S`, `BOOT_GRACE_MS`, `BOOT_PREPARING_GRACE_MS`.
Pagos: `DEUNA_API_KEY`, `DEUNA_SANDBOX`, `DEUNA_ENABLED`, `DEUNA_WEBHOOK_SECRET`.
Su `.env.example` lista solo 7 de unas 28.

Nota: el secreto que la app llama `OCPP_API_SECRET` es el mismo valor que el CSMS llama `ADMIN_SECRET`; son nombres distintos para lo mismo.

## Qué falta
- Este repo no tiene `contexto/` ni instrucciones para agentes de IA.
- No hay pruebas automáticas ni ambiente de test (ver [ADR 0004](adr/0004-ambientes-test-produccion.md)).
