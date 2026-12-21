# Una carga normal, de principio a fin

Desde que el cliente pide cargar hasta que se descuentan los kWh. Muestra quién habla con quién y cuándo se corta una carga porque se acabó el saldo.

```mermaid
sequenceDiagram
  autonumber
  actor C as Cliente
  participant W as Web RecargaT
  participant S as CSMS
  participant V as Cargador Vestel
  participant D as Supabase

  C->>W: Iniciar carga
  W->>D: Revisa el saldo y crea la sesión de cobro
  W->>S: remote-start, con el secreto compartido
  S->>V: RemoteStartTransaction
  V-->>S: Aceptado
  Note over C,V: El cliente conecta el auto. Si no empieza en 5 minutos, se cancela sin cobro
  V->>S: StartTransaction
  S->>D: Guarda la transacción y la sesión activa
  loop cada 60 segundos
    V->>S: MeterValues con los kWh medidos
    S->>D: Guarda la última lectura y mueve el corte de respaldo
  end
  Note over S: Si los kWh usados alcanzan el saldo, el CSMS corta la carga
  S->>V: RemoteStopTransaction
  V->>S: StopTransaction con la lectura final
  S->>W: Avisa el fin de la sesión
  W->>D: Descuenta los kWh medidos y cierra la sesión
```

## Por confirmar
- El detalle exacto de la ruta `initiate` y de cuándo se crea la sesión de cobro.
- Qué pasa si el cliente detiene la carga desde la app a mitad de camino (el diagrama muestra solo el corte por saldo).

## Relacionado
- [El CSMS](../csms.md)
- [Arquitectura: una carga de principio a fin](../arquitectura.md)
