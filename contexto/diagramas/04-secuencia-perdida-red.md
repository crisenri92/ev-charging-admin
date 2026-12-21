# Qué pasa si se cae la red durante una carga

Es el caso real que motivó el ADR 0003: se fue el internet y la carga siguió. Muestra lo que el CSMS hace hoy (leído del código) y marca en las notas lo que solo se sabe probando el cargador real.

```mermaid
sequenceDiagram
  autonumber
  participant V as Cargador Vestel
  participant S as CSMS
  participant D as Supabase
  participant K as Tarea stop-expired
  participant W as Web RecargaT

  V->>S: MeterValues cada 60 segundos
  S->>D: Guarda la lectura y mueve el corte de respaldo
  Note over V,S: Se cae el Wi-Fi del conjunto o se queda sin internet
  S-xV: El WebSocket se cierra
  Note over S: Conserva la sesión como activa y marca el cargador sin conexión
  Note over V: Sigue cargando. Si guarda las lecturas sin red, por confirmar con el firmware
  Note over S,V: El saldo se agota, pero el corte por saldo no puede enviarse
  K->>W: Cada 5 minutos busca sesiones vencidas
  W->>D: Cierra la sesión y cobra hasta la última lectura recibida
  Note over W,V: Por confirmar: qué pasa con la carga física y cuántos kWh se pierden
  V->>S: Vuelve la red. BootNotification y estado
  V->>S: StopTransaction con la lectura final, si el cargador la guardó
  S->>W: Avisa el fin de la sesión
  W->>D: Ajusta el cobro, hasta 48 horas después
```

## Por confirmar
- Si el Vestel guarda transacciones y lecturas sin red y las envía al volver (depende del firmware de la unidad).
- Si la tarea `stop-expired` intenta detener el cargador o solo cierra la sesión en el cobro, y qué pasa si el cargador no responde.
- Cuántos kWh se entregan sin cobrar en el peor caso. Se mide con la prueba de campo.

## Relacionado
- [ADR 0003: qué hacer cuando el cargador pierde la conexión](../adr/0003-conexion-cargador.md)
- [El CSMS](../csms.md)
