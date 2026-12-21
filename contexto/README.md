# Contexto del proyecto (recargat)

Punto de entrada para personas y agentes de IA. Lee solo lo que la tarea necesite.

| Archivo | Cuándo leerlo |
|---|---|
| [producto.md](producto.md) | Para entender qué se construye y para quién |
| [arquitectura.md](arquitectura.md) | Antes de tocar código |
| [diagramas/](diagramas/README.md) | Para ver cómo se conectan las piezas (C1, C2 y secuencias) |
| [csms.md](csms.md) | Para entender el servidor de cargadores (repo aparte) |
| [cargador-vestel.md](cargador-vestel.md) | Para saber qué hace y qué no hace el cargador |
| [reglas.md](reglas.md) | Siempre, antes de cambiar algo |
| [decisiones.md](decisiones.md) | Antes de cambiar cómo funciona algo |
| [pendientes.md](pendientes.md) | Para saber qué está roto o sin confirmar |
| [mejoras.md](mejoras.md) | Para ver qué se quiere mejorar y en qué orden |
| [adr/](adr/README.md) | Antes de decidir algo de arquitectura, y para ver por qué se decidió |
| [../specs/](../specs/) | Para pedir o implementar un cambio (Spec Kit) |

## Flujo de trabajo
Se usa Spec Kit. Los principios están en `.specify/memory/constitution.md`.
1. `/speckit-specify`, luego `/speckit-clarify`.
2. `/speckit-plan` y `/speckit-tasks`; se aprueba el plan.
3. `/speckit-implement` en una rama.
4. Probar y abrir un PR.
5. En el mismo PR, actualizar los documentos de esta carpeta que hayan cambiado.

No escribir aquí claves, secretos, datos de usuarios ni detalles de fallas de seguridad.
