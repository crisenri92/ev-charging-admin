# Mejoras

Lista de lo que queremos mejorar, ordenada por prioridad. Una mejora que se va a hacer pasa a una spec en `specs/`; si implica elegir entre varias formas de hacerla, primero se escribe un ADR en `adr/`.

Estados: `idea` · `spec` (hay spec) · `en curso` · `hecha`. Prioridad: Alta, Media, Baja. Este archivo no incluye fallas de seguridad.

| ID | Mejora | Prioridad | Estado | Dónde |
|---|---|---|---|---|
| M-01 | El panel de cargadores debe guardar de verdad los cambios y avisar si falla | Alta | spec | `specs/001-panel-cargadores` |
| M-02 | La web debe actualizarse sola cuando se desconecta el cable del auto | Alta | spec | `specs/002-desconexion-cargador` |
| M-03 | Saber qué servidor OCPP recibe hoy al cargador y retirar o documentar el otro | Alta | idea | `adr/0002-servidor-ocpp.md` |
| M-04 | Mover las tareas programadas a un lugar que no dependa de GitHub Actions | Media | idea | `adr/0001-tareas-programadas.md` |
| M-05 | Pruebas automáticas del cobro y activar de nuevo los errores de compilación | Media | idea | |
| M-06 | Guardar el esquema completo de la base: hoy `chargers`, `charging_sessions` y `pricing_rules` no tienen migración en el repo | Media | idea | |
| M-07 | Decidir si cada cargador tiene precio propio o hay una tarifa única | Media | idea | `specs/001-panel-cargadores` (FR-004) |
| M-08 | Volver a intentar varios conectores por cargador, entendiendo antes por qué las sesiones se cerraban al iniciar | Media | idea | PR #21 revertido en #22 |
| M-09 | Leer y documentar el CSMS (repo privado `crisenri92/ev-charging-csms`, despliegue automático desde `main`) | Alta | hecha 2026-12-20 | `csms.md` |
| M-10 | Reactivar pagos con Deuna cuando haya cuenta de producción y firma de webhook | Baja | idea | `src/lib/deuna-availability.ts` |
| M-12 | Saber qué pasa y qué hacer cuando el cargador pierde la conexión (probar, 4G o controlador local) | Alta | idea | `adr/0003-conexion-cargador.md` |
| M-11 | Agente Hermes por Telegram para que el socio pida cambios sin jerga | Baja | idea | |
| M-14 | Que ningún cambio llegue a producción sin pasar por rama, PR y prueba (hoy el socio sube directo a `main`) | Alta | idea | `adr/0005-flujo-de-cambios.md` |
| M-13 | Ambiente de test separado de producción (rama, base de datos, servidor de cargadores y simulador) | Media | idea | `adr/0004-ambientes-test-produccion.md` |

## Cómo agregar una mejora
1. Añade una fila con el siguiente ID, un estado `idea` y una frase que diga el problema, no la solución.
2. Si queda clara y se va a hacer, crea la spec con `/speckit-specify` y pon su carpeta en "Dónde".
3. Al terminarla, cambia el estado a `hecha`, la fecha, y actualiza `arquitectura.md` si cambió algo.
