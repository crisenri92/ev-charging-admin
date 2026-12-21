# 0002. Qué servidor OCPP es el oficial

- **Estado**: Propuesta
- **Fecha**: 2026-12-18
- **Mejora relacionada**: M-03

## Contexto
Existen dos servidores que hablan con el cargador:
- `ev-charging-csms`: servicio aparte en Railway, fuera de este repo. Usa el modelo actual: saldo en kWh y cobro por la energía medida.
- `ocpp-server/`: dentro de este repo, con el último commit del 3 de diciembre. Cobra por minuto sobre el saldo en USD, que es el modelo anterior.

El código de la app habla con `ev-charging-csms` (variable `OCPP_SERVER_URL`).

Comprobado el 18 de diciembre de 2026 leyendo el repo y el historial de Git:
- La app le pide al servidor las rutas `/api/chargers`, `/api/admin/chargers/{id}/remote-start` y `/remote-stop`. `ocpp-server/` ofrece `/chargers`, `/remote-start` y `/remote-stop`, y solo redirige `/api/chargers`: no tiene las rutas `/api/admin/...`. Con este código la app no podría arrancar ni detener una carga.
- Los comentarios de la app citan `handlers/stop-transaction.js`, `handlers/pending-start.js` y `handlers/power-resume.js`. Esos archivos no existen ni han existido en ninguna rama de este repo.
- `ocpp-server/` ignora los MeterValues, así que no puede cortar por kWh medidos ni guardar `meter_last`.
- La cuenta dueña de este repo no tiene otro repositorio público.

Confirmado el 20 de diciembre de 2026 en Railway (por el socio, ambiente de producción): el servicio `ev-charging-csms` se despliega desde el repositorio **`crisenri92/ev-charging-csms`**, rama `main`, con despliegue automático en cada push. No es una subida directa. Ese repositorio es privado. Se leyó el 20 de diciembre de 2026 (resumen en [../csms.md](../csms.md)) y confirma lo anterior:
- Tiene las rutas `/api/admin/chargers/{id}/remote-start`, `remote-stop` y las demás que pide la app.
- Tiene los archivos `handlers/stop-transaction.js`, `pending-start.js` y `power-resume.js` que citan los comentarios de la app.
- Procesa MeterValues: guarda `meter_last` y envía RemoteStop cuando se acaba el saldo en kWh.
- Tiene unas 860 líneas en `server.js`, frente a las 364 de `ocpp-server/index.js`, y sus últimos cambios son del 17 de diciembre.

Conclusión: el servidor en uso es `ev-charging-csms`; `ocpp-server/` es una versión anterior. Falta comprobar a cuál servidor apunta físicamente el cargador (se ve en la configuración del cargador o en los registros de conexión de Railway).

Diagrama: [C2 Contenedores](../diagramas/02-c2-contenedores.md).

## Opciones
### A. `ev-charging-csms` es el oficial; se borra `ocpp-server/`
- A favor: una sola forma de cobrar; el repo deja de tener código que confunde.
- En contra: hay que confirmar antes que el cargador no apunta a `ocpp-server/` y que nada depende de él. El historial de Git conserva el código borrado.

### B. `ev-charging-csms` es el oficial; `ocpp-server/` queda archivado
- A favor: no se pierde a la vista.
- En contra: sigue confundiendo a quien lea el repo y a los agentes de IA.

### C. Traer `ev-charging-csms` a este repo
- A favor: un solo lugar para cambiar el corte, el cobro y el cierre; los agentes verían todo el sistema.
- En contra: hay que mover o enlazar un repositorio que hoy despliega solo y es privado; cambia el flujo de despliegue de Railway.

## Decisión
Por decidir. Inclinación: **A** (el CSMS es el oficial y `ocpp-server/` se retira), cuando se compruebe que el cargador conectado apunta al CSMS. Mientras tanto no se borra `ocpp-server/`. Aparte queda abierto C (traer el CSMS a este repo), que se evaluará junto con el ambiente de test (ADR 0004).

## Consecuencias
Al decidir, actualizar `arquitectura.md` y `pendientes.md`, y avisar en la spec de cualquier cambio de cobro que corresponda.
