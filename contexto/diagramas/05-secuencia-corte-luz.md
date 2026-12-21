# Qué pasa si se va la luz y vuelve

Después de un corte de luz, el CSMS intenta reanudar la carga solo y avisa al cliente. La ventana por defecto es de 15 minutos y se cambia con una variable de entorno.

```mermaid
sequenceDiagram
  autonumber
  participant V as Cargador Vestel
  participant S as CSMS
  participant W as Web RecargaT
  actor C as Cliente

  Note over V: Se va la luz en el cargador
  V--xS: Se corta la conexión
  S->>S: Marca una posible interrupción por energía
  Note over V: Vuelve la luz y el cargador se reinicia
  V->>S: BootNotification
  V->>S: StopTransaction con motivo de pérdida de energía o reinicio
  S->>W: Avisa el fin de la sesión y se cobra lo medido
  S->>S: Marca la sesión como interrumpida
  alt El cable sigue puesto y está dentro de la ventana
    S->>V: RemoteStartTransaction para una sesión nueva
    S->>W: Avisa que la carga se reanudó
    W->>C: Notificación web y correo
    Note over S,W: No se cobran dos veces los Wh que el medidor pierde en el corte
  else No se pudo reanudar
    S->>W: Avisa que no se reanudó
    W->>C: Notificación web y correo
  end
```

## Por confirmar
- El orden real de los mensajes (BootNotification y StopTransaction) en el Vestel; el diagrama muestra el orden más común.
- Que el correo de aviso funciona en producción (falta confirmar la variable del servicio de correo).

## Relacionado
- [El CSMS](../csms.md)
- [Pendientes](../pendientes.md)
