# 0005. Cómo llegan los cambios a producción

- **Estado**: Propuesta
- **Fecha**: 2026-12-20
- **Mejora relacionada**: M-14

## Contexto
Hoy el socio programa con Claude y sube el código **directo a `main`** (dicho por Leandro, 20 de diciembre de 2026). Los dos repos despliegan solos desde `main`: el del CSMS seguro (confirmado en Railway) y el de la web por confirmar. No hay pruebas automáticas que frenen un cambio: el CI del CSMS solo revisa que el archivo principal no tenga errores de sintaxis.

El riesgo es mayor en el CSMS: cada despliegue desconecta el cargador unos segundos, y si hay una carga en curso puede dejar sesiones raras. Entre el momento en que Claude escribe un cambio y el momento en que llega a los clientes no hay ningún filtro.

Relación con otros ADR: el [0004](0004-ambientes-test-produccion.md) define los ambientes de prueba; este define cómo se pasa de uno a otro.

## Requisitos
- El socio no es técnico y trabaja con Claude: el flujo debe costarle un paso, no cinco.
- Nada llega a producción sin haberse probado antes en `staging`.
- Costo adicional: ninguno o mínimo (presupuesto del ADR 0004: hasta 10 USD al mes).

## Opciones
### A. Solo una regla escrita
Un `AGENTS.md` en cada repo que diga: nunca subas a `main`, siempre rama y PR.
- A favor: gratis y casi no cambia el trabajo de nadie.
- En contra: no lo impide, solo lo hace menos probable. Un Claude sin ese archivo cargado, o una instrucción apurada, lo salta.

### B. Proteger `main` en GitHub
Nadie puede subir directo; todo entra por PR aprobado.
- A favor: lo impide de verdad.
- En contra: en el repo privado del CSMS puede no estar disponible con el plan gratuito de GitHub (por confirmar en la cuenta del socio). El repo web es público y debería poder.

### C. Ramas por ambiente
`staging` despliega desde una rama `staging` y producción desde `main`. El cambio sube a una rama, se prueba en `staging` y solo entonces pasa a `main`.
- A favor: evita el susto con clientes cargando; es lo que ya plantea el ADR 0004.
- En contra: depende de tener `staging` armado (hoy está vacío en Railway).

### D. Combinación (inclinación)
A desde ya, C cuando exista `staging`, y B donde el plan de GitHub lo permita. El socio solo aprueba el PR, cuando la prueba en `staging` salió bien.

## Modelos de ramas
Es otro eje de la decisión: cómo se organizan las ramas. Ninguno está descartado.

| Modelo | Cómo es | Encaja cuando | Contra hoy |
|---|---|---|---|
| M1. GitHub Flow | Solo `main`; ramas cortas y PR hacia `main` | Equipo chico y un solo ambiente | No deja dónde probar con el cargador antes de producción; un ambiente por PR cuesta más |
| **M2. Dos ramas fijas (inclinación)** | `staging` y `main`; ramas cortas; PR hacia `staging` y luego `staging` hacia `main` | Equipo de dos, con ambiente de prueba y producción | Hay que promover seguido para que `staging` no acumule |
| M3. GitFlow | `main`, `develop`, `release/*`, `hotfix/*` | Varias versiones a la vez, equipo grande, entregas con fecha | Demasiado pesado para dos personas, una de ellas no técnica |
| M4. Trunk-based | Todos a `main` en cambios pequeños, con funciones apagadas por bandera | Equipo con pruebas automáticas sólidas | Hoy no hay pruebas automáticas |

**Cuándo reconsiderar** (pasar de M2 a M3 o a algo con versiones):
- Si se construye un controlador local en cada conjunto (opción C del [ADR 0003](0003-conexion-cargador.md)), habría software instalado en más de 10 sitios, con versiones distintas. Ahí cobran sentido las ramas de versión y las etiquetas.
- Si se suman más de 2 o 3 personas programando a la vez.
- Si aparece la necesidad de mantener corrigiendo una versión vieja mientras se desarrolla la siguiente.

## El ambiente staging
El modelo vale solo si `staging` existe y se usa. Es la pieza que da sentido a todo lo demás.

**Qué es** (detalle en el [ADR 0004](0004-ambientes-test-produccion.md)):
- El ambiente `staging` que Railway ya tiene en cada proyecto, hoy vacío y sin desplegar, desplegando desde la rama `staging`.
- Su propia base de datos en Supabase, con el esquema y datos de prueba, sin clientes reales.
- Un servicio de CSMS propio, con el simulador como cargador de mentira y, cuando se pueda, un cargador de prueba real.
- Más adelante, llaves de pago de prueba.

**Regla:** nada llega a `main` sin haber pasado por `staging`. Si algo no se puede probar ahí, se anota en el PR por qué.

**Puerta de salida mínima** (lista de revisión del PR de `staging` a `main`, por afinar):
- La web compila y carga en `staging`.
- Una carga completa con el simulador: arranque, lecturas, parada y cobro correcto.
- Si el cambio toca el CSMS: además una desconexión y reconexión del simulador.
- Si toca el cobro: kWh medidos igual a kWh cobrados.
- Si hay migración SQL: aplicada antes en la base de pruebas, y el PR dice cuál toca.

**Mientras `staging` no exista:** se aplica la regla simple de rama y PR hacia `main`, sin la parte de prueba. Crear `staging` es el primer paso del ADR 0004 y lo que más valor da a este ADR.

## Flujo propuesto
Sigue el modelo M2.
1. El socio pide el cambio a su Claude.
2. Claude crea una rama y abre un PR; no sube a `main`.
3. El cambio se prueba en `staging` (cuando exista).
4. El socio aprueba el PR y el cambio pasa a `main`.
5. En el CSMS, desplegar a producción cuando no haya una carga en curso, porque el cargador se desconecta unos segundos.

## Por confirmar
- Plan de GitHub de la cuenta del socio y si permite proteger ramas en el repo privado.
- Si el repo web también despliega solo desde `main`.
- Si Railway permite elegir la rama por ambiente en los dos servicios.
- Si Leandro tiene permisos de administrador en los dos repos para activar protecciones.
- Cómo se puede saber si hay una carga en curso antes de desplegar el CSMS.

## Decisión
Por decidir. Leandro (20 de diciembre de 2026): le gusta el paso de aprobación y el modelo M2, sin descartar GitFlow u otro método, y pide darle énfasis al ambiente `staging`. Falta confirmarlo con el socio.

## Consecuencias
Al decidir: crear `AGENTS.md` en el repo del CSMS (hoy no tiene), añadir la regla de rama y PR al de la web, y actualizar `arquitectura.md` y `mejoras.md`.
