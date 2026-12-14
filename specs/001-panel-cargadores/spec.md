# Feature Specification: Guardar cambios en el panel de cargadores

**Feature Branch**: `001-panel-cargadores`

**Created**: 2026-12-13

**Status**: Draft

**Input**: El panel de cargadores muestra que guardó, pero probablemente no guarda nada.

## User Scenarios & Testing

### User Story 1 - Editar un cargador (Priority: P1)
El administrador cambia el nombre de un cargador y el cambio se mantiene.

**Independent Test**: editar el nombre, recargar la página y verlo cambiado.

**Acceptance Scenarios**:
1. **Given** un administrador en el panel, **When** edita el nombre y guarda, **Then** tras recargar se ve el nombre nuevo.
2. **Given** que el guardado falla, **When** guarda, **Then** ve un mensaje de error y no uno de éxito.

### User Story 2 - Agregar un cargador (Priority: P2)
**Independent Test**: agregar un cargador de prueba, recargar y verlo en la lista.

**Acceptance Scenarios**:
1. **Given** un id nuevo, **When** lo agrega, **Then** aparece en la lista con estado Offline.
2. **Given** un id que ya existe, **When** lo agrega, **Then** ve un error.

### User Story 3 - Eliminar un cargador (Priority: P3)
**Independent Test**: eliminar el cargador de prueba, recargar y no verlo.

**Acceptance Scenarios**:
1. **Given** un cargador de prueba, **When** confirma la eliminación, **Then** desaparece de la lista.
2. **Given** que no se puede eliminar, **When** confirma, **Then** ve un error y el cargador sigue ahí.

### Edge Cases
- La sesión de administrador venció.
- No hay conexión al guardar.

## Requirements
- **FR-001**: Solo un administrador puede agregar, editar o eliminar cargadores.
- **FR-002**: El panel MUST mostrar éxito únicamente si el cambio quedó guardado.
- **FR-003**: Los ids se guardan normalizados como `CHARGER001`.
- **FR-004**: [NEEDS CLARIFICATION: el panel permite editar un precio por cargador, pero la app usa una tarifa única. ¿Se quita ese campo?]

## Success Criteria
- **SC-001**: Las tres acciones se mantienen después de recargar la página.
- **SC-002**: Ningún fallo muestra un mensaje de éxito.

## Assumptions
- No cambian los permisos de la base de datos: el panel debe guardar a través del servidor.
- El fallo se dedujo leyendo el código; hay que reproducirlo antes de corregirlo.
- Fuera de alcance: varios conectores y cambios en el CSMS.
