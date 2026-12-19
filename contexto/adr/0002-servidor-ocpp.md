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

Conclusión probable: el servidor que está en uso no sale de este repo. Por confirmar de dónde se despliega (otro repositorio privado o una subida directa a Railway); eso se ve en Railway, en el servicio `ev-charging-csms`, sección de origen del código.

## Opciones
### A. `ev-charging-csms` es el oficial; se borra `ocpp-server/`
- A favor: una sola forma de cobrar; el repo deja de tener código que confunde.
- En contra: hay que confirmar antes que nada depende del otro. El historial de Git conserva el código borrado.

### B. `ev-charging-csms` es el oficial; `ocpp-server/` queda archivado
- A favor: no se pierde a la vista.
- En contra: sigue confundiendo a quien lea el repo y a los agentes de IA.

### C. Traer `ev-charging-csms` a este repo
- A favor: un solo lugar para cambiar el corte, el cobro y el cierre; los agentes verían todo el sistema.
- En contra: primero hay que encontrar el código que está desplegado; si solo vive en Railway, hay que recuperarlo. Es otro despliegue que mover.

## Decisión
Por decidir. Primero hay que confirmar en Railway qué servicios existen y cuál recibe el cargador.

## Consecuencias
Al decidir, actualizar `arquitectura.md` y `pendientes.md`, y avisar en la spec de cualquier cambio de cobro que corresponda.
