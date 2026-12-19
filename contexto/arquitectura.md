# Arquitectura de ev-charging-admin

Mapa base del 10 de diciembre de 2026 (commit `3a2b6ae`). Actualizado el 18 de diciembre con los cambios de `main` hasta `7f1c5d5` (PR #30); se releyeron los archivos que cambiaron. Solo lectura: nada se ejecutó. 

## Resumen
App Next.js 16 sobre Supabase que administra cargadores OCPP 1.6 y cobra cada carga con saldo prepagado en kWh. Desplegada en Railway (recargat.app).

## Piezas
| Pieza | Qué hace | Dónde está |
|---|---|---|
| Panel admin web | Usuarios, cargadores, sesiones, tarifas, vouchers, transferencias y auditoría. El middleware exige la cookie `admin_token` en `dashboard`, `users`, `chargers`, `transfers`, `audit`, `sessions`, `vouchers`, `pricing` y `admin`. | `src/app/`, `src/middleware.ts` |
| App móvil / PWA | Login, registro, historial, perfil, botón Detener carga, resumen al terminar y saldo en kWh. Hay configuración de Capacitor hacia `/mobile`. | `src/app/mobile/`, `capacitor.config.ts` |
| Rutas API | Carga (`initiate`, `start`, `stop`, `user-stop`), billetera, pagos, vouchers, transferencias con OCR de comprobantes, push y administración. El middleware no cubre `/api`. | `src/app/api/`, `src/lib/admin-auth.ts` |
| Cobro | `closeAndBillSession` descuenta los kWh medidos y cierra la sesión solo si sigue `active`. Lo usan `/api/charging/stop`, `remote-stop.ts` y el cron `stop-expired`. | `src/lib/charging/`, `src/lib/billing.ts` |
| Pagos | Patrón Strategy: Deuna, Stripe y wallet detrás de un `PaymentGateway`. Cada pago en USD se convierte a kWh con la tarifa vigente. Deuna está en pausa: solo se habilita con `DEUNA_ENABLED`, `DEUNA_WEBHOOK_SECRET` y `NEXT_PUBLIC_DEUNA_ENABLED`. Las devoluciones por usuario están deshabilitadas. | `src/lib/payments/`, `src/lib/use-cases/` |
| CSMS `ev-charging-csms` | Servicio aparte en Railway, fuera del repositorio. Recibe el WebSocket del cargador; Next.js le manda remote-start y remote-stop por HTTP (`OCPP_SERVER_URL`) y él llama a `/api/charging/stop` con un secreto compartido. | `src/lib/charging/remote-stop.ts`, `src/app/api/charging/start/route.ts` |
| `ocpp-server/` | Otro servidor OCPP (Node, Express, ws) con commits hasta el 3 de diciembre y cobro propio. Por confirmar si está desplegado. | `ocpp-server/index.js` |
| Base de datos | Supabase con Auth, roles en `profiles`, migraciones SQL y saldo en `user_balances.kwh_balance`. | `supabase/` |
| Avisos | `POST /api/charging/notify` (solo el CSMS, con su secreto) avisa por notificación web y por correo si una carga se reanudó o no tras un corte de luz. El correo solo sale si existe `RESEND_API_KEY`. | `src/app/api/charging/notify/route.ts`, `src/lib/push.ts`, `src/lib/email.ts` |
| Operación | Sentry (recargat-app), monitoreo cada 30 minutos, respaldo diario cifrado (requiere el secreto `BACKUP_PASSPHRASE`) y workflow que llama a `stop-expired` cada 5 minutos. | `.github/workflows/` |

Tarifa única: 0,15 USD por kWh (`PRICE_PER_KWH`, ajustable con la variable `BILLING_PRICE_PER_KWH`). Potencia nominal para estimar minutos: 7,2 kW (`CHARGER_POWER_KW`, variable `BILLING_CHARGER_POWER_KW`).

## Una carga de principio a fin
1. `POST /api/charging/initiate` valida que el cargador esté `Available`, estima el monto y crea el pago.
2. Con wallet el pago queda aprobado y se crea una autorización de carga. Con Deuna la respuesta trae QR, deeplink y código, y el webhook aprueba el pago.
3. `POST /api/charging/start` responde 409 si el usuario ya tiene una sesión activa. Usa la autorización si existe; si no, exige `kwh_balance` mayor a cero (402 `insufficient_balance`). Calcula `expires_at` con los minutos que alcanza el saldo a la potencia máxima del cargador (`chargers.max_power_kw`) o la duración pedida (`limit_at`), y crea la fila en `charging_sessions` con estado `active`.
4. Envía RemoteStartTransaction al CSMS de `OCPP_SERVER_URL`; si el cargador no está conectado o rechaza, el código lanza `charger_not_connected` o `charger_rejected`.
5. El cargador confirma con StartTransaction (según comentarios del código, la sesión guarda `charging_started_at` y `meter_start`).

Según comentarios del código, el corte principal lo hace el CSMS cuando los kWh medidos (MeterValues) alcanzan el saldo; el cron es el respaldo. Por confirmar en el repositorio del CSMS.

Sin StopTransaction se cobra con la última lectura (`meter_last`) antes de estimar por tiempo. Si el StopTransaction llega tarde (hasta 48 h), `reconcileLateStop` ajusta el saldo. Un aviso por reinicio del cargador (`Reboot`) cierra sin cobrar.

Cierres posibles, los tres terminan en `closeAndBillSession`:
- Normal: StopTransaction al CSMS, que llama a `POST /api/charging/stop` con secreto compartido; se descuentan los kWh medidos.
- Usuario: `POST /api/charging/user-stop` manda RemoteStop y espera el StopTransaction; si el cargador no responde, estima la energía por tiempo (solo si el cargador confirmó el inicio).
- Vencimiento: el cron `stop-expired` cierra sesiones vencidas sin StopTransaction, estimando la energía por tiempo.

Otros casos:
- Inicio que no arranca: el mismo cron marca `failed`, sin cobro, las sesiones sin StartTransaction ni lecturas tras 5 minutos (`PENDING_START_TIMEOUT_MIN`).
- Corte de luz: el CSMS intenta reanudar la carga; la nueva sesión guarda la anterior en `resumed_from`. Con motivo `PowerLoss` o `Reboot`, `/api/charging/stop` no envía "Carga completada".
- App: cada 15 s vuelve a leer la carga activa del usuario. Muestra "Esperando conexión" hasta el StartTransaction, "Carga interrumpida" tras un corte y "Sesión cancelada" con 0 kWh; esas sesiones no cuentan como cargas completadas. Los cargadores con `chargers.is_test` se ocultan a los clientes.

## Datos
- Saldo: `user_balances` (`kwh_balance`), `balance_transactions` (`kwh_amount`, `kwh_before`, `kwh_after`), `minute_packages`.
- Pagos: `payments`, `deuna_transactions`, `charging_authorizations` (`004_payments_system.sql`).
- Usuarios y control: `profiles` (`role`, `is_test`), `audit_logs`, `push_subscriptions`.
- Extras: `vouchers`, `voucher_redemptions`, `transfer_requests`.
- Del CSMS externo: `sessions` (la lee `remote-stop.ts`).
- Migración `20261210_meter_live`: `meter_last`, `meter_last_at`, `limit_at`, `source` y `chargers.max_power_kw`. Por confirmar si está aplicada.
- Migración `20261210_multiconector`: `transaction_id`, `connector_count`, índice de una sesión abierta por conector y sin escritura en `chargers` desde el navegador. Según el commit `9d7aabd` ya está aplicada, aunque el código multiconector se revirtió (PR #22).
- Migración `20261217_reanudar`: `charging_sessions.resumed_from`. Por confirmar si está aplicada.
- Migración `20261217_chargers_is_test`: `chargers.is_test`; marca `IOCHARGER-TEST` y `TESTBROWSER001`. Por confirmar si está aplicada; el código funciona con o sin ella.
- Sin migración en el repositorio: `chargers`, `charging_sessions`, `pricing_rules`, `charger_reservations`.
- Función atómica `adjust_kwh` (en `20261208_seguridad.sql`); si no existe, el código usa un respaldo no atómico.
