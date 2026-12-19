# Decisiones y su porqué

Registro de decisiones tomadas hasta el 18 de diciembre de 2026. Las nuevas se escriben como ADR en `adr/`.

Cada decisión indica su fuente. Si el porqué no consta en el código, se dice "por confirmar con Leandro".

## Saldo en kWh prepagado (7 dic 2026)
- Decisión: el usuario compra energía; el saldo vive en `user_balances.kwh_balance` y no se muestra dinero. Los minutos son solo un estimado (kWh ÷ 7,2 kW). `balance` y `minutes_balance` quedan como columnas heredadas.
- Porqué: por confirmar con Leandro.
- Fuente: comentario de `src/lib/billing.ts` y migración `20261207_kwh_balance.sql`. La conversión de saldos antiguos (paso 2) está comentada y pide aprobación explícita.

## Tarifa única de 0,15 USD/kWh (7 dic 2026)
- Decisión: una sola tarifa para toda la app; `pricing_rules` por franja horaria no se aplica.
- Porqué: mostrar franjas haría que el usuario vea un precio distinto del que realmente se le cobra, y los pagos se convierten a kWh con esta misma tarifa.
- Fuente: comentario de `src/lib/pricing.ts`.

## Un solo lugar de cobro, idempotente (7 dic 2026)
- Decisión: `closeAndBillSession` es el único camino que descuenta una carga; solo cobra quien pasa la sesión de `active` a `completed`.
- Porqué: evitar el doble cobro entre el CSMS y el cron.
- Fuente: comentario de `src/lib/charging/close-session.ts`.

## Cobrar solo energía medida (7 dic 2026)
- Decisión: se cobran los kWh medidos por el cargador. La estimación por tiempo se usa solo si el cargador confirmó el inicio; si nunca arrancó, no se cobra nada. Un `meterStart` en cero se considera dato faltante.
- Porqué: el acumulado del medidor del cargador hace que un `meterStart` de 0 no represente energía real.
- Fuente: `src/lib/charging/close-session.ts` y `remote-stop.ts`.

## Endurecimiento de seguridad (auditoría del 7 dic 2026)
- Decisión: cada ruta admin verifica el token por su cuenta (el middleware no cubre `/api`); un usuario no puede cambiar su `role` ni `is_test`; el bucket `transfer-receipts` es privado; el saldo se ajusta con una función atómica.
- Porqué: resultado de la auditoría del 7 de diciembre.
- Fuente: `src/lib/admin-auth.ts` y `supabase/migrations/20261208_seguridad.sql`.

## Deuna en pausa (10 dic 2026)
- Decisión: no se crean pagos ni se aceptan webhooks de Deuna hasta habilitarlo por variables de entorno.
- Porqué: falta la cuenta de producción y la verificación de firma del webhook.
- Fuente: `src/lib/deuna-availability.ts`.

## Sin devoluciones por el usuario (10 dic 2026)
- Decisión: `/api/payments/refund` responde 403; las devoluciones se hacen a mano.
- Porqué: el flujo anterior no era seguro para el saldo.
- Fuente: comentario de `src/app/api/payments/refund/route.ts`.

## Cancelar sin cobro los inicios que no arrancan (17 dic 2026)
- Decisión: una sesión de la app sin StartTransaction ni lecturas a los 5 minutos pasa a `failed` y no se cobra.
- Porqué: antes quedaba activa horas, con el cargador ocupado y el usuario "cargando".
- Fuente: comentario de `src/app/api/admin/cron/stop-expired/route.ts`.

## Reanudar la carga tras un corte de luz (17 dic 2026)
- Decisión: el CSMS reanuda la carga sola y `/api/charging/notify` avisa al usuario del resultado.
- Porqué: por confirmar con Leandro; el código no lo explica más allá del caso de uso.
- Fuente: `src/app/api/charging/notify/route.ts` y migración `20261217_reanudar.sql`.

## CSMS como servicio aparte
- Decisión: el cargador se conecta a `ev-charging-csms` (Railway), que llama a `/api/charging/stop` con un secreto compartido.
- Porqué: por confirmar con Leandro; no se ha confirmado qué hace `ocpp-server/` del repositorio.
- Fuente: comentarios de `src/app/api/charging/stop/route.ts` y fallback de URL en `src/app/api/admin/sync-chargers/route.ts`.

## Ids de cargador normalizados (17 ago 2026)
- Decisión: los ids se normalizan a `CHARGER001`.
- Porqué: el CSMS usaba `CHARGER_001` y Supabase `CHARGER001`, y se creaban dos registros por cargador.
- Fuente: `CLAUDE.md` en la raíz. El trigger `normalize_charger_id_trigger` vive en Supabase y su definición no está en el repositorio.
