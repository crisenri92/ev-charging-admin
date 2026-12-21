# El cargador Vestel

Cargador de producción: Vestel, línea **EVC04** (por confirmar el código exacto de la etiqueta). Resumen de lo que se sabe, con la fuente de cada dato.

## Del equipo real
- Firmware **v3.187.3** (registros del 17 de diciembre de 2026).
- Configuración OCPP leída: `LocalAuthorizeOffline` TRUE, `LocalPreAuthorize` FALSE, `StopTransactionOnEVSideDisconnect` TRUE, mensajes de transacción reintentados 3 veces cada 20 s; `MessageTimeout` no existe.
- Sin red sigue cargando y guarda en cola los mensajes; tras un corte de luz entregó el StopTransaction PowerLoss guardado (pruebas del 17 de diciembre).

## De la documentación de Vestel (línea EVC04)
- **Potencia:** la versión de una fase es de 7,4 kW (230 V, 1 × 32 A); las trifásicas llegan a 11 y 22 kW. La app asume 7,2 kW, lo que apunta a la de una fase (por confirmar).
- **Código del modelo:** una letra S indica placa con Ethernet, W módulo Wi-Fi y L módulo LTE/3G/2G.
- **Conexión:** Ethernet, Wi-Fi (802.11 a/b/g/n/ac) y celular opcional. Si una unidad tiene Wi-Fi y celular, activar uno desactiva el otro: no hay cambio automático entre ellos.
- **OCPP:** solo 1.6. Certificado de la OCA de enero de 2025 para el software v7.0.46: Core, gestión de firmware, lista local de autorización, Smart Charging en amperios, disparo remoto y reservas; autorización sin conexión, caché de autorizaciones, inicio y parada locales.
- **Local:** también ofrece Modbus TCP (el cargador actúa como esclavo en la misma red, con un solo maestro a la vez).
- La guía de instalación revisada no describe el comportamiento al perder la conexión ni los parámetros de reintento.

## Por confirmar
- El código del modelo (etiqueta) y su variante de conectividad.
- Que el certificado de v7.0.46 aplique al firmware v3.187.3, que numera distinto.
- Si el cargador tiene activo `ContinueChargingAfterPowerLoss` (aparece en una guía de la línea, por defecto verdadero) y cómo convive con la reanudación del CSMS. Hoy el cargador corta la carga tras un corte de luz.
- Cuánto tiempo conserva los mensajes en cola en una caída larga.

## Relacionado
- [ADR 0003: qué hacer cuando el cargador pierde la conexión](adr/0003-conexion-cargador.md)
- [Diagrama: pérdida de red](diagramas/04-secuencia-perdida-red.md)
- [Diagrama: corte de luz](diagramas/05-secuencia-corte-luz.md)
