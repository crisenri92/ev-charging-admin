# Qué pasa si se va la luz y vuelve

Después de un corte de luz, el CSMS intenta reanudar la carga solo y avisa al cliente. La regla se acordó con el negocio el 17 de diciembre de 2026. Las condiciones salen del código del CSMS; los tiempos, de los registros de las pruebas del 17 de diciembre de 2026.

```mermaid
sequenceDiagram
  autonumber
  actor C as Cliente
  participant V as Cargador Vestel
  participant S as CSMS
  participant D as Supabase
  participant W as Web RecargaT

  Note over V: Se va la luz. El cargador se apaga y la carga se corta
  V--xS: Se corta la conexión
  S->>S: Anota la hora del corte
  Note over V: Vuelve la luz. La carga se reanuda unos 4 minutos después, según los registros
  V->>S: BootNotification
  V->>S: StatusNotification con el conector en Preparing
  V->>S: StopTransaction con motivo PowerLoss
  S->>W: Avisa el fin de la sesión anterior, que se cobra por lo que marcó el medidor
  Note over S: Revisa si la luz volvió en menos de 15 minutos, si el cable nunca se desenchufó y si es el mismo usuario con saldo
  alt Se cumplen las condiciones
    S->>D: Crea una sesión nueva enlazada a la anterior, desde la lectura final
    S->>V: RemoteStartTransaction con el mismo idTag
    V->>S: StartTransaction
    S->>W: Avisa que la carga se reanudó
    W->>C: Notificación web. El correo todavía no se envía
    Note over C,W: La app consulta cada 15 segundos y vuelve a mostrar la carga activa con el botón Detener
  else No se cumplen
    S->>W: Avisa que no se reanudó
    W->>C: Notificación web, y la app muestra Carga interrumpida
    Note over C: El cliente puede reiniciar la carga desde la app
  end
```

## Por confirmar
- El orden exacto de BootNotification frente a StopTransaction. Se sabe que el cargador entrega el StopTransaction PowerLoss que tenía guardado en cola y que el conector queda en Preparing. El resultado no cambia con el orden.
- Que los 15 segundos de la app son el máximo esperado, no un tiempo medido: es cada cuánto consulta si hay una carga activa.
- Que el correo funcione: el 17 de diciembre la clave del servicio de correo no estaba cargada en Railway, así que solo llega la notificación web.

## Pruebas del 17 de diciembre de 2026
- Prueba 1: corte de 19:24:45 a 19:26:28 UTC; la carga se reanudó a las 19:30:27.
- Prueba 2: la luz volvió cerca de las 19:45; la carga se reanudó a las 19:49:18.
- Las dos reanudaron bien.

## Riesgos conocidos
- El estado de la reanudación vive en la memoria del CSMS. Si el CSMS se reinicia durante el corte (por ejemplo, por un despliegue), esa reanudación se pierde. La sesión anterior igual se cobra bien.
- Si el conector pasa a Available después del corte, no se reanuda, porque podría ser otro auto.

## Relacionado
- [El CSMS](../csms.md)
- [Pendientes](../pendientes.md)
