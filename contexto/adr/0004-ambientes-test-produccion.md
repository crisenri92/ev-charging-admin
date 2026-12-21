# 0004. Ambiente de pruebas (test) separado de producción

- **Estado**: Propuesta
- **Fecha**: 2026-12-18
- **Mejora relacionada**: M-13

## Contexto
Hoy hay **un solo ambiente: producción** (rama `main`). Las pruebas se hacen dentro de producción, con cuentas y cargadores marcados `is_test`, sobre la misma base de datos y el mismo servidor de cargadores.

Lo que Leandro quiere del ambiente de test (respuestas de la entrevista):
- Probar cambios de la app antes de pasarlos a producción.
- Probar migraciones de la base de datos antes de aplicarlas a mano en producción.
- Probar el cargador físico sin afectar a clientes.
- Dejarlo disponible para probar cargadores de otras marcas, porque se están buscando otras opciones de cargador.
- Base de test **nueva**, con el esquema y datos de prueba (nada de usuarios reales).
- Cargadores en test: un **simulador (mock)** y **cargadores de prueba de distintas marcas**.
- Presupuesto: hasta unos 10 dólares al mes.

Hechos del repo que condicionan el diseño:
- El código lee unas 40 variables de entorno; `.env.example` lista solo 11.
- La dirección de producción está escrita en el código en unos 20 lugares (`recargat.app`, la dirección de Railway de la app, la del servidor de cargadores), y en los workflows y `capacitor.config.ts`. Un test que las herede mandaría llamadas y enlaces a producción.
- Si falta `OCPP_SERVER_URL`, el código usa la dirección del servidor de producción: un test mal configurado hablaría con cargadores reales.
- `chargers` y `charging_sessions` no tienen migración en el repo (M-06): una base nueva no se puede crear solo con las migraciones.
- El servidor de cargadores vive en otro repositorio (`ev-charging-csms`, ver [../csms.md](../csms.md)) y se despliega solo con cada push a `main`. Un test completo necesita su propio CSMS: se configura con variables (unas 28, su `.env.example` lista solo 7). Para que apunte a test hay que definir al menos su base de datos y la dirección de la app a la que avisa; no tiene pruebas automáticas, solo una revisión de sintaxis.
- El CSMS solo acepta cargadores dados de alta en la tabla `chargers` de su base de datos: en test hay que registrar cada cargador de prueba (cualquier marca) en la base de test.
- El CSMS trae un **simulador de cargador** (`ocpp-simulator.js`) que hace Boot, Status, Heartbeat, Authorize, Start, MeterValues y Stop: sirve de mock sin escribir uno nuevo. No simula una caída de red; habría que ampliarlo.
- En Railway cada proyecto ya tiene un ambiente `staging` creado, pero sin nada desplegado (confirmado por el socio el 20 de diciembre de 2026). El plan es de bajo costo y el consumo está dentro del presupuesto de Leandro.
- Los pagos (Deuna pausado, Stripe), correo, notificaciones y Sentry necesitan claves de prueba o apagarse en test.
- No hay rama `staging`, ni pruebas automáticas.
- Un cargador solo se conecta a un servidor a la vez: para probar uno físico en test hay que cambiarle la dirección del servidor.

Lo que dicen las plataformas (por confirmar contra los planes y precios reales de Leandro):
- Railway permite duplicar un ambiente con sus servicios y variables; cada ambiente puede tener otro valor para la misma variable y desplegar desde otra rama. Las variables selladas no se copian al duplicar.
- Supabase recomienda como mínimo dos proyectos (uno para romper cosas, otro para usuarios). Las ramas de Supabase son del plan Pro y temporales.

Diagrama: [C2 Contenedores](../diagramas/02-c2-contenedores.md) (el C2 de test se dibuja cuando se decida).

## Opciones
### A. Seguir con un solo ambiente y aislar con marcas (`is_test`)
- A favor: cero costo y cero trabajo.
- En contra: no protege las migraciones ni los cambios de código; es lo que hay hoy.

### B. Segundo ambiente en Railway (rama `staging`) + segundo proyecto de Supabase
- A favor: aislamiento real de datos, claves y migraciones; permite el simulador y cargadores de otras marcas sin tocar clientes; Railway y Supabase ya se usan.
- En contra: hay que mover las direcciones escritas en el código a variables; hay que crear el esquema de la base de test (depende de M-06); costo mensual por confirmar (el segundo proyecto de Supabase puede entrar en el plan gratis, pero tiene límites); necesita su propio servidor de cargadores.

### C. B más ambientes temporales por cada Pull Request
- A favor: cada cambio se prueba aislado.
- En contra: más costo y más piezas; no tiene sentido hasta que B funcione.

### D. Probar solo en local (computador de Leandro)
- A favor: gratis.
- En contra: el cargador físico no llega a un servidor local fuera de la misma red; el socio no puede probar.

## Decisión
Por decidir. Inclinación para revisar: **B**, hecha en pasos pequeños y sin tocar producción, en este orden:
1. Sacar a variables las direcciones de producción escritas en el código y completar `.env.example` (sin valores).
2. Quitar el valor por defecto que apunta a producción en el servidor de cargadores; que falle si falta.
3. Resolver M-06 (migraciones de `chargers` y `charging_sessions`) para poder crear la base de test.
4. Crear el proyecto de Supabase de test con datos de prueba y el ambiente `staging` en Railway con su rama.
5. Servidor de cargadores de test: un servicio `ev-charging-csms` en el ambiente `staging` de Railway, desplegado desde una rama `staging` de su repo, con su base de test; usar el simulador como mock y ampliarlo para simular cortes de red.
6. Después, claves de prueba de pagos y avisos, y la rama `staging` como paso previo a `main`.

## Consecuencias
- Hay que decidir cuándo pasa un cambio de `staging` a `main` (por ejemplo, Leandro y su socio lo revisan en test).
- Las migraciones se aplicarían primero en test y después, a mano y con aprobación de Leandro, en producción.
- Las tareas programadas (GitHub Actions) siguen apuntando a producción; las de test serían aparte.
- Riesgo: hoy un push a `main` en el repo del CSMS reinicia el servidor de producción y desconecta los cargadores unos segundos, aunque haya una carga en curso. Con `staging` esto se prueba antes.
- Railway ya no es un obstáculo de costo: `staging` existe. Lo que falta son las variables, las direcciones escritas en el código y la base de datos de test.
- Costo y límites por confirmar antes de decidir.
- Nada de esto se implementa hasta que Leandro cambie el estado a Aceptada.

## Anexo: qué falta para armar staging (leído del código de la web, 20 de diciembre de 2026)
Revisión de solo lectura del repo `ev-charging-admin`. No se cambió nada.

**1. Direcciones de producción escritas en el código (lo más serio)**
- `sync-chargers` usa la URL del CSMS de producción si falta `OCPP_SERVER_URL`. Un `staging` de la web con esa variable sin cargar le hablaría al CSMS real.
- Otros 8 archivos caen a `recargat.app` o a la URL de Railway de producción cuando falta `NEXT_PUBLIC_APP_URL`: registro, pagos, avisos, parada y reinicio de contraseña, entre otros.
- `ChargerQRModal.tsx` tiene la URL de producción fija, sin variable.
- Arreglo propuesto: que esas direcciones salgan solo de variables y que falle con un error claro si faltan, sin respaldo a producción.

**2. Base de datos**
- Las migraciones no incluyen las tablas `chargers` ni `charging_sessions` (M-06), así que no se puede crear una base nueva solo con ellas.
- Hace falta volcar el esquema (solo estructura, sin datos) desde producción y guardarlo como migración base.

**3. Tareas programadas**
- `stop-expired.yml` y `supabase-backup.yml` apuntan a producción. En `staging` no habría corte por vencimiento salvo que se cree una versión propia o se llame a mano cuando se necesite probarlo.
- `scripts/monitor.js` puede redesplegar un servicio de Railway usando sus identificadores; en `staging` no activarlo, o usar los identificadores de `staging`.

**4. Variables**
- La web usa unas 40 variables. Railway no copia las selladas al duplicar el ambiente, así que `staging` necesita valores propios.
- Nuevos para `staging`: `ADMIN_SECRET`, `OCPP_API_SECRET`, `CRON_SECRET`, llaves VAPID, y las de un Supabase aparte.
- Apagadas o en modo prueba: pagos (`DEUNA_ENABLED`, Stripe) y correo (`RESEND_API_KEY`).
- Por decidir: si se comparte la llave de Anthropic para leer comprobantes (tiene costo por uso).

**Orden sugerido para un `staging` mínimo (propuesta, sin hacer)**
1. Quitar los respaldos a producción del código, en un PR chico.
2. Volcar el esquema de producción como migración base (cierra M-06).
3. Crear el proyecto de Supabase de pruebas y cargar el esquema.
4. Desplegar la web en `staging` con variables propias.
5. Desplegar el CSMS en `staging`, con el simulador como cargador de mentira.
6. Crear la rama `staging` y apuntar Railway a ella.
