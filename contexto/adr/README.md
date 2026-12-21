# Decisiones de arquitectura (ADR)

Un ADR es un archivo corto que deja escrito **qué se decidió, entre qué opciones y por qué**, para no tener que adivinarlo después.

## Cuándo escribir uno
- Hay varias formas razonables de hacer algo y cuesta cambiar de idea después (dónde corre una tarea, qué servidor se usa, cómo se guarda un dato).
- Una spec necesita una decisión técnica que no está clara.

Los ajustes pequeños no necesitan ADR.

## Cómo se usa
1. Copia `0000-plantilla.md` con el siguiente número y un nombre corto.
2. Escríbelo en estado `Propuesta`, con las opciones y sus pros y contras.
3. Leandro lo revisa y lo pasa a `Aceptada` o `Descartada`, con la fecha.
4. Un ADR aceptado no se edita: si cambia la decisión, se crea otro que diga `Reemplaza a NNNN`.

Las decisiones anteriores al 18 de diciembre de 2026 están en `../decisiones.md`.

| Nº | Título | Estado |
|---|---|---|
| 0001 | [Dónde corren las tareas programadas](0001-tareas-programadas.md) | Propuesta |
| 0002 | [Qué servidor OCPP es el oficial](0002-servidor-ocpp.md) | Propuesta |
| 0003 | [Qué hacer cuando el cargador pierde la conexión](0003-conexion-cargador.md) | Propuesta |
| 0004 | [Ambiente de pruebas separado de producción](0004-ambientes-test-produccion.md) | Propuesta |
| 0005 | [Cómo llegan los cambios a producción](0005-flujo-de-cambios.md) | Propuesta |
