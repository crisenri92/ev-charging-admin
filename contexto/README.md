# Contexto del proyecto (recargat)

Punto de entrada para personas y agentes de IA. Lee solo lo que la tarea necesite.

| Archivo | Cuándo leerlo |
|---|---|
| [producto.md](producto.md) | Para entender qué se construye y para quién |
| [arquitectura.md](arquitectura.md) | Antes de tocar código |
| [reglas.md](reglas.md) | Siempre, antes de cambiar algo |
| [decisiones.md](decisiones.md) | Antes de cambiar cómo funciona algo |
| [pendientes.md](pendientes.md) | Para saber qué está roto o sin confirmar |
| [specs/](specs/README.md) | Para pedir o implementar un cambio |

## Flujo de trabajo
1. Escribir la spec en `specs/` a partir de `specs/_plantilla.md`.
2. Aprobarla.
3. Planear e implementar en una rama, con pasos pequeños.
4. Probar y abrir un PR.
5. En el mismo PR, actualizar los documentos de esta carpeta que hayan cambiado.

No escribir aquí claves, secretos, datos de usuarios ni detalles de fallas de seguridad.
