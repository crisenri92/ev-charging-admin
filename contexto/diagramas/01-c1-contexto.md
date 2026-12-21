# C1. Contexto: quién usa RecargaT y con qué se conecta

RecargaT es la plataforma que deja a los clientes de un conjunto residencial cargar su auto con saldo prepagado en kWh. Este diagrama la muestra como una sola caja: quién la usa y qué sistemas de afuera toca. Por dentro son dos aplicaciones (la web y el servidor de cargadores); eso se ve en el C2.

```mermaid
flowchart LR
  cliente["Cliente<br/>conductor del conjunto"]
  admin["Administrador<br/>dueños del negocio"]
  recargat["RecargaT<br/>web de clientes, panel<br/>y servidor de cargadores"]
  cargador["Cargador Vestel<br/>en el conjunto"]
  ia["Lectura de comprobantes<br/>con IA"]
  avisos["Avisos<br/>correo y notificaciones web"]
  pagos["Pasarelas de pago<br/>Deuna en pausa, Stripe"]
  sentry["Sentry<br/>registro de errores"]

  cliente -->|"recarga saldo, inicia y detiene cargas"| recargat
  admin -->|"aprueba transferencias, revisa sesiones"| recargat
  recargat <-->|"OCPP 1.6 por WebSocket"| cargador
  recargat -->|"lee el comprobante de la transferencia"| ia
  recargat -->|"avisa de cargas y cortes"| avisos
  recargat -.->|"cobros con tarjeta"| pagos
  recargat -->|"reporta fallas"| sentry
  cliente -.->|"conecta el auto"| cargador
```

## Por confirmar
- Si Stripe se usa de verdad o solo está en el código; Deuna está en pausa.
- Cuántos cargadores y cuántos conjuntos hay hoy; el diagrama muestra uno.

## Relacionado
- [Arquitectura](../arquitectura.md)
- [Producto](../producto.md)
