# Pendientes

Actualizado el 13 de diciembre de 2026 (commit `9d7aabd`). Nada se probó en ejecución.

## Puntos a validar
| Prioridad | Hallazgo | Detalle |
|---|---|---|
| Alta | Dos servidores OCPP con modelos de cobro distintos | `ocpp-server/index.js` cobra cada 60 s restando de `user_balances.balance` (USD heredada) con 7,2 kW y 0,15 USD fijos, crea su propia fila de sesión y al terminar cierra la sesión sin descontar kWh ni llamar a `/api/charging/stop`. Si fuera el servidor desplegado, cortaría la carga a quien solo tenga `kwh_balance` y no le descontaría energía. El `ev-charging-csms` sí usa el modelo nuevo. |
| Alta | El panel de cargadores probablemente no guarda cambios | `src/app/chargers/page.tsx` agrega, edita y borra con la clave anon desde el navegador y muestra éxito sin revisar el error. La migración `20261210_multiconector`, ya aplicada, quitó esos permisos; el código que pasaba por `/api/admin/chargers` se revirtió. |
| Baja | Corte por vencimiento con retraso posible | El workflow llama a `stop-expired` cada 5 minutos (el comentario del código habla de Railway Cron cada minuto); una carga podría pasarse hasta unos 0,6 kWh. |
| Baja | Compilación sin red de seguridad | `next.config.ts` activa `ignoreBuildErrors` y `ignoreDuringBuilds`, y `package.json` no tiene script de pruebas. |

## Preguntas abiertas
- [ ] ¿Qué servidor recibe hoy al cargador: `ev-charging-csms` (modelo de kWh) o `ocpp-server/` (cobro por minuto en USD)?
- [ ] ¿Hay usuarios reales cargando en producción o solo pruebas? Fija la urgencia de los pendientes.
- [ ] ¿Ya se ejecutaron la conversión de saldos a kWh y las migraciones `20261208_seguridad.sql` y `20261210_meter_live.sql` en Supabase?
- [ ] ¿Por qué se revirtió el multiconector (las sesiones se cerraban al iniciar) y qué versión del CSMS quedó desplegada?
- [ ] ¿Quién más toca el código (el socio, con Claude) y desde qué rama trabaja?
