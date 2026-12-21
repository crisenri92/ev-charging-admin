# Pendientes

Actualizado el 18 de diciembre de 2026 (`main` en `7f1c5d5`). Nada se probó en ejecución.

## Puntos a validar
| Prioridad | Hallazgo | Detalle |
|---|---|---|
| Alta | Dos servidores OCPP con modelos de cobro distintos | `ocpp-server/index.js` cobra cada 60 s restando de `user_balances.balance` (USD heredada) con 7,2 kW y 0,15 USD fijos, crea su propia fila de sesión y al terminar cierra la sesión sin descontar kWh ni llamar a `/api/charging/stop`. Si fuera el servidor desplegado, cortaría la carga a quien solo tenga `kwh_balance` y no le descontaría energía. El `ev-charging-csms` sí usa el modelo nuevo. |
| Alta | El panel de cargadores probablemente no guarda cambios | `src/app/chargers/page.tsx` agrega, edita y borra con la clave anon desde el navegador y muestra éxito sin revisar el error. La migración `20261210_multiconector`, ya aplicada, quitó esos permisos; el código que pasaba por `/api/admin/chargers` se revirtió. |
| Baja | Corte por vencimiento con retraso posible | El workflow de GitHub llama a `stop-expired` cada 5 minutos, pero un comentario del código dice que corre cada minuto; por confirmar qué programador corre de verdad. Con 5 minutos, una carga podría pasarse hasta unos 0,6 kWh. |
| Baja | Compilación sin red de seguridad | `next.config.ts` activa `ignoreBuildErrors` y `ignoreDuringBuilds`, y `package.json` no tiene script de pruebas. |

## Preguntas abiertas
- [ ] El CSMS en uso es `ev-charging-csms` (confirmado en Railway y leyendo su código). Falta comprobar a cuál servidor apunta físicamente el cargador, antes de retirar `ocpp-server/`.
- [ ] ¿Hay usuarios reales cargando en producción o solo pruebas? Fija la urgencia de los pendientes.
- [ ] ¿Ya se ejecutaron la conversión de saldos a kWh y las migraciones `20261208_seguridad.sql` y `20261210_meter_live.sql` en Supabase?
- [ ] ¿Por qué se revirtió el multiconector (las sesiones se cerraban al iniciar) y qué versión del CSMS quedó desplegada?
- [ ] ¿Ya se aplicaron `20261217_reanudar.sql` y `20261217_chargers_is_test.sql` en Supabase?
- [ ] ¿La web se actualiza sola al desconectar el cable? Es el tema de `specs/002-desconexion-cargador` (borrador).
- [ ] ¿Quién más toca el código (el socio, con Claude) y desde qué rama trabaja?
- [ ] El correo de aviso no se envía: el 17 de diciembre la variable `RESEND_API_KEY` no estaba cargada en Railway. Solo llega la notificación web. Configurarla o decidir que no se use correo.
