# Diagramas

Los diagramas están escritos en Mermaid, dentro de archivos `.md`. GitHub los dibuja al abrir el archivo; en un editor hace falta una extensión de Mermaid.

| Diagrama | Para qué sirve |
|---|---|
| [01 C1 Contexto](01-c1-contexto.md) | Quién usa RecargaT y con qué sistemas de afuera se conecta |
| [02 C2 Contenedores](02-c2-contenedores.md) | Las piezas que corren y cómo se hablan; apoya los ADR 0001, 0002 y 0004 |
| [03 Una carga](03-secuencia-carga.md) | De la orden en la app al cobro de los kWh |
| [04 Pérdida de red](04-secuencia-perdida-red.md) | Qué pasa si se cae la red en plena carga; apoya el ADR 0003 |
| [05 Corte de luz](05-secuencia-corte-luz.md) | Reanudación automática después de un corte de luz |

## Página para verlos todos juntos
`index.html` es una página con pestañas, hecha solo para RecargaT. **Se genera a partir de los `.md`**; no se edita a mano:

```
node contexto/diagramas/generar.mjs
```

Luego se abre `contexto/diagramas/index.html` en el navegador (necesita internet para dibujar). Si un diagrama cambia, se corrige en su `.md` y se vuelve a generar la página.

## Cómo está escrito cada `.md`
Un título, un párrafo que dice qué muestra, el bloque `mermaid`, y las secciones "Por confirmar" y "Relacionado". Todo lo que no esté comprobado va en "Por confirmar".

## Reglas
- Sin claves, secretos, datos de usuarios ni detalles de fallas de seguridad (el repo es público).
- Línea punteada en un diagrama de cajas: relación por confirmar.
- Si cambia el sistema, el mismo PR actualiza el diagrama afectado.
