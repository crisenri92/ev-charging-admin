# Feature Specification: Actualizar la web al desconectar el cargador del auto

**Feature Branch**: `002-desconexion-cargador`

**Created**: 2026-12-13

**Status**: Draft

**Input**: User description: "si el cargador se desconecta del auto, no se actualiza en la web"

## User Scenarios & Testing

### User Story 1 - La web deja de mostrar la carga al soltar el cable (Priority: P1)

Un residente está cargando. Desconecta el cable del auto. Quien tenga la web abierta —el residente o un administrador— ve que ese cargador ya no está en uso, sin recargar la página a mano.

**Why this priority**: Hoy la web se queda en "en uso" o "cargando" después de la desconexión. Eso es el error reportado y bloquea saber si el cargador está libre.

**Independent Test**: Con una carga en curso y la página ya abierta, desconectar el cable del auto y ver el cargador pasar a disponible en menos de 15 segundos, sin recargar.

**Acceptance Scenarios**:

1. **Given** un cargador en uso y la página del residente ya abierta, **When** se desconecta el cable del auto, **Then** la página deja de mostrar ese cargador como en uso y lo muestra disponible, sin recargar a mano.
2. **Given** un cargador en uso y el panel de administración ya abierto, **When** se desconecta el cable del auto, **Then** el panel deja de mostrar "Cargando" y lo muestra disponible, sin recargar a mano.
3. **Given** que la desconexión ya ocurrió, **When** alguien abre o recarga la web después, **Then** ve el mismo estado nuevo y no vuelve a aparecer como en uso.

---

### User Story 2 - La carga del residente queda cerrada (Priority: P2)

Al soltar el cable, la carga termina sola. El residente ve el resumen (energía usada y saldo restante) y no tiene que pulsar detener.

**Why this priority**: Si solo cambia la etiqueta y la carga sigue abierta, el cargador sigue ocupado y la energía puede quedar sin cerrar.

**Independent Test**: Desconectar el cable durante una carga con energía ya entregada y ver el resumen de carga terminada, con esa energía cobrada una sola vez.

**Acceptance Scenarios**:

1. **Given** una carga en curso con energía ya entregada, **When** se desconecta el cable del auto, **Then** la carga queda terminada y el residente ve energía usada y saldo restante, sin pulsar detener.
2. **Given** que la carga ya se cerró por la desconexión, **When** se vuelve a consultar, **Then** no se cobra esa energía otra vez.

---

### User Story 3 - El cargador queda libre para otra persona (Priority: P3)

Después de la desconexión, otra persona puede iniciar una carga nueva en ese cargador.

**Why this priority**: El valor del cargador compartido es que, al soltar el cable, el siguiente residente puede usarlo.

**Independent Test**: Tras desconectar el cable de una carga, otro residente inicia una carga nueva en el mismo cargador y esta arranca.

**Acceptance Scenarios**:

1. **Given** que la carga anterior terminó porque se desconectó el cable, **When** otro residente inicia una carga en ese cargador, **Then** el cargador se muestra disponible para ese inicio y la carga nueva puede comenzar.
2. **Given** el panel de administración después de la desconexión, **When** el administrador mira las acciones, **Then** ya no se ofrece detener esa carga terminada.

### Edge Cases

- La página ya estaba abierta en el momento de desconectar el cable.
- Se desconecta el cable antes de que empiece a fluir energía (el residente aún esperaba que el vehículo tomara la carga). La web deja de mostrar la espera o el uso, y no queda una carga abierta.
- Se desconecta el cable y se vuelve a conectar enseguida. La carga anterior sigue terminada. Una carga nueva exige un inicio nuevo.
- El residente y el administrador miran a la vez. Los dos ven el mismo cambio.
- El navegador estaba en segundo plano. Al volver, el estado ya es el nuevo.
- El cargador se queda sin conexión de red. Eso no es soltar el cable del auto: no debe figurar como disponible solo por perder la señal.
- El cargador no avisa la desconexión. La web no inventa que el cable se soltó.

## Requirements

### Functional Requirements

- **FR-001**: Si el cable se desconecta del auto durante una carga, la web deja de mostrar ese cargador como en uso.
- **FR-002**: El cambio se ve en una página que ya estaba abierta, sin recargar a mano, tanto en la vista del residente como en el panel de administración.
- **FR-003**: Abrir o recargar la web después de la desconexión muestra el estado nuevo, no el anterior.
- **FR-004**: La carga queda terminada y se cobra solo la energía medida, una sola vez, igual que cuando una carga termina de forma normal.
- **FR-005**: El residente ve el resumen de esa carga (energía usada y saldo restante) sin pulsar detener.
- **FR-006**: El panel de administración muestra el mismo estado y no ofrece detener una carga que ya terminó.
- **FR-007**: Tras la desconexión, el cargador puede usarse en una carga nueva.
- **FR-008**: Perder la conexión de red del cargador no se trata como desconectar el cable del auto.

### Key Entities

- **Cargador**: Punto de carga compartido. Lo que la persona ve es si está disponible, en uso, sin conexión o en falla.
- **Sesión de carga**: La carga de un residente en un cargador. Está en curso o terminada, y guarda la energía medida.
- **Resumen de carga**: Lo que ve el residente al terminar: energía usada, duración y saldo restante.

## Success Criteria

### Measurable Outcomes

- **SC-001**: En las pruebas de desconectar el cable con la página ya abierta, la web deja de mostrar el cargador en uso en menos de 15 segundos, en la vista del residente y en el panel.
- **SC-002**: Después de recargar, el 100% de esas pruebas sigue mostrando el estado nuevo y no vuelve a "en uso" o "cargando".
- **SC-003**: El residente ve energía usada y saldo restante sin pulsar detener, y esa energía se cobra una sola vez.
- **SC-004**: Otro residente puede iniciar una carga nueva en ese cargador después de la desconexión.

## Assumptions

- "Se desconecta del auto" significa que se retira el cable del vehículo, o que el vehículo deja de estar conectado. No significa que el cargador se apague ni que pierda internet.
- La web incluye la vista del residente y el panel de administración. Las dos deben reflejar la desconexión.
- El cargador avisa al sistema que el vehículo se desconectó. Si el equipo no avisa, esta spec no pide adivinar la desconexión.
- El cobro de la energía medida usa el cierre de sesión que ya existe. No se abre otro camino de cobro ni se cambia la tarifa única.
- Detener la carga desde la web, cuando el cable sigue conectado, sigue funcionando como hasta ahora.
- Fuera de alcance: pérdida de red del cargador, varios conectores, permisos, y el fallo de guardado del panel (spec `001-panel-cargadores`).
- Hay que reproducir la desconexión con el cargador real antes de dar el error por corregido.
