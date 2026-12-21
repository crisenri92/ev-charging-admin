# Qué pasa si se cae la red durante una carga

Es el caso real que motivó el ADR 0003: se fue el internet y la carga siguió. Muestra lo que el CSMS hace hoy (leído del código) y lo que se vio en las pruebas del 17 de diciembre de 2026: el cargador sigue cargando sin red y no se perdió energía en cuatro caídas cortas. El riesgo está en una caída larga con el saldo agotado.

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
  Note over V: Sigue cargando y guarda en cola los mensajes. Visto el 17 de diciembre
  Note over S,V: El saldo se agota. El CSMS reintenta el corte cada minuto, pero no llega
  K->>W: Cada 5 minutos busca sesiones vencidas
  W->>D: Cierra la sesión y cobra hasta la última lectura recibida
  Note over W,V: La energía que pase del saldo mientras no haya red no se cobra
  V->>S: Vuelve la red. BootNotification y estado
  V->>S: Entrega los mensajes guardados, entre ellos el StopTransaction
  S->>V: Llega el corte pendiente, si la carga sigue
  S->>W: Avisa el fin de la sesión
  W->>D: Ajusta el cobro, hasta 48 horas después
```

## Por confirmar
- Cuánto tiempo conserva el cargador sus mensajes en cola en una caída larga. Con 3 reintentos cada 20 segundos podría descartarlos pasado un rato; hay que probarlo.
- Si la tarea `stop-expired` intenta detener el cargador o solo cierra la sesión en el cobro.
- Peor caso: unos 1,1 USD por hora de caída, una vez agotado el saldo (7,2 a 7,4 kW por 0,15 USD/kWh).

## Relacionado
- [ADR 0003: qué hacer cuando el cargador pierde la conexión](../adr/0003-conexion-cargador.md)
- [El cargador Vestel](../cargador-vestel.md)
- [El CSMS](../csms.md)
