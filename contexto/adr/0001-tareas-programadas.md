# 0001. Dónde corren las tareas programadas

- **Estado**: Propuesta
- **Fecha**: 2026-12-18
- **Mejora relacionada**: M-04

## Contexto
Hoy hay tres tareas en `.github/workflows/`: cierre de cargas vencidas (`stop-expired`, cada 5 minutos), monitoreo (cada 30 minutos) y respaldo diario. Un comentario en `stop-expired/route.ts` dice que corre cada minuto en Railway Cron; el workflow dice cada 5. Por confirmar cuál de los dos está activo.

El cierre de cargas vencidas afecta el cobro: si tarda, una carga se pasa del saldo. Con la tarifa y la potencia actuales, cada minuto de retraso son unos 0,12 kWh.

Mientras el repositorio sea público, Actions no consume minutos. Si pasa a privado, el plan gratuito incluye 2.000 minutos al mes y cada ejecución se redondea a un minuto como mínimo; el cierre cada 5 minutos solo ya los supera.

Diagrama: [C2 Contenedores](../diagramas/02-c2-contenedores.md).

## Opciones
### A. Dejar todo en GitHub Actions
- A favor: ya funciona y no hay nada que mover.
- En contra: se retrasan a veces; no sirve si el repo pasa a privado sin pagar.

### B. Railway Cron para el cierre de cargas
- A favor: ya hay un servicio en Railway y el comentario del código sugiere que existió; permite cada minuto.
- En contra: es otra cosa que configurar y vigilar; por confirmar costo.

### C. Supabase `pg_cron` llamando a la ruta
- A favor: vive junto a los datos. Un commit del 10 de diciembre dice que las alertas por WhatsApp ya lo usan (por confirmar).
- En contra: se configura con SQL, no con código en el repo; hay que guardar el secreto de forma segura.

## Decisión
Por decidir.

## Consecuencias
Sea cual sea, el cierre debería correr cada minuto y dejar una forma de saber que corrió. Hay que documentarlo en `arquitectura.md` al elegir.
