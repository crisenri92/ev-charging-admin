@AGENTS.md

## Reglas de trabajo y despliegue (obligatorias)

Este repo atiende a clientes reales (cargas y cobros en producción). Cualquier agente (Claude u otro) y cualquier persona deben seguir este flujo:

1. **Nunca hacer push directo a `main`** ni force push a `main` o `staging`.
2. Todo cambio va en una rama nueva: `feature/...`, `fix/...` o `chore/...`, creada desde `staging`.
3. Abrir PR **hacia `staging`** (no hacia `main`). Railway despliega `staging` en el ambiente de pruebas.
4. Probar en el ambiente de pruebas (staging). El CI debe estar en verde.
5. Solo después se abre el PR `staging` → `main`. **Fusionar a `main` = desplegar a producción**, porque Railway despliega `main` automáticamente.
6. **Nunca fusionar a `main`, ni desplegar o reiniciar servicios de producción en Railway, ni cambiar variables de producción, sin la aprobación explícita de Christian en ese momento.** Una aprobación anterior o de otro PR no cuenta.
7. Si el ambiente de pruebas no está disponible, dejar el PR abierto y pedir aprobación; no saltarse el paso.
8. Migraciones de base de datos: aplicar primero en Supabase staging; en producción solo con aprobación explícita.

Excepción (incidente en producción): se puede abrir un PR `hotfix/...` directo a `main`, pero igual requiere la aprobación explícita de Christian antes de fusionar, y luego se sincroniza `main` → `staging`.


## Problema conocido: CHARGER_001 duplicado (OCPP)

**Síntoma:** El servidor OCPP crea `CHARGER_001` y `CHARGER001` como dos registros distintos en Supabase.

**Causa:** El servidor OCPP externo usa `chargePointId = "CHARGER_001"` (con guión bajo), pero los registros existentes en Supabase usan `"CHARGER001"` (sin guión bajo).

**No hay API route en este proyecto** que maneje eventos OCPP (boot/heartbeat). El servidor OCPP conecta directamente a Supabase.

**Solución pendiente:** En el servidor OCPP (código externo), normalizar el `chargePointId` antes del upsert:

```ts
const normalizedId = chargePointId.replace(/_/g, '').toUpperCase()
// "CHARGER_001" → "CHARGER001"
```

Si se agrega un endpoint `/api/ocpp/route.ts` en el futuro, aplicar la normalización ahí antes de cualquier operación Supabase.

## Fix aplicado (2026-08-17)

- Eliminado duplicado CHARGER_001, sesiones migradas a CHARGER001
- Creado trigger `normalize_charger_id_trigger` en Supabase: normaliza IDs en INSERT/UPDATE (UPPER + quita guiones bajos)
