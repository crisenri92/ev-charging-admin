# 0003. Qué hacer cuando el cargador pierde la conexión

- **Estado**: Propuesta
- **Fecha**: 2026-12-18
- **Mejora relacionada**: M-12

## Contexto
El cargador se conecta por el Wi-Fi del conjunto al servidor en la nube. Caso real contado por Leandro: se fue el internet y la carga continuó.

Mientras el cargador no está conectado, la nube no puede mandarle la orden de parar (`RemoteStop` pasa por el servidor OCPP). Por eso, sin conexión no se corta al agotarse el saldo ni al llegar a `expires_at`. A 7,2 kW la carga consume 0,12 kWh por minuto, unos 0,018 USD con la tarifa de 0,15 USD/kWh: una hora sin control son 7,2 kWh, alrededor de 1,08 USD.

Lo que ya existe en la app: si el cierre de la carga llega tarde (hasta 48 horas después), `reconcileLateStop` ajusta el saldo con lo medido.

Lo que dice el certificado de OCA del EVC04 (software v7.0.46; por confirmar la versión del cargador real):
- Autoriza sin conexión y tiene caché de autorizaciones.
- Reporta el `StopTransaction` después de una pérdida de energía y reconexión.
- Trae Smart Charging (limita en amperios), lista local de autorización y reserva.
- Conectividad: Ethernet, Wi-Fi y LTE, según la variante.

Que un cargador de otra marca guarde los mensajes sin conexión no garantiza que este lo haga: hay que probarlo.

## Datos reales del cargador (registros del 17 de diciembre de 2026)
- Firmware **v3.187.3**. La numeración no coincide con la del certificado (v7.0.46), así que el certificado puede no aplicar tal cual a esta unidad.
- Configuración leída: `LocalAuthorizeOffline` en TRUE, `LocalPreAuthorize` en FALSE, `StopTransactionOnEVSideDisconnect` en TRUE. Los mensajes de las transacciones se reintentan 3 veces cada 20 segundos. `MessageTimeout` no existe en este cargador.
- En una carga de 13,978 kWh el cargador se desconectó del internet 4 veces, de 30 a 40 segundos cada una, y siguió cargando. El medidor marcó 13,978 kWh y se cobraron 13,978 kWh: no se perdió nada.
- Tras un corte de luz, al reconectarse el cargador entregó el `StopTransaction` con motivo PowerLoss que tenía guardado en cola (la reanudación está en el [diagrama 05](../diagramas/05-secuencia-corte-luz.md)).
- **Riesgo real:** si el internet se cae por más tiempo y se agota el saldo, nadie puede cortar la carga y la energía que pase del saldo no se cobra. El servidor reintenta el corte cada minuto, pero el cargador no lo recibe sin conexión. Peor caso: unos 1,1 USD por hora de caída, una vez agotado el saldo (7,2 a 7,4 kW por 0,15 USD/kWh).
- **Sin confirmar:** cuánto tiempo conserva el cargador sus mensajes en cola en una caída larga (con 3 reintentos cada 20 s podría descartarlos); y si este firmware acepta un perfil de carga con fin programado (Smart Charging), que serviría para limitar el daño sin hardware.

Más sobre el equipo: [../cargador-vestel.md](../cargador-vestel.md).

## Requisitos (Leandro, 18 de diciembre de 2026)
- Caídas que preocupan: Wi-Fi del conjunto, Wi-Fi sin internet, corte de luz o reinicio del cargador.
- Una carga en curso debe seguir y cobrarse al volver la conexión.
- Sin conexión no se permite iniciar una carga. Así el equipo local no tendría que recordar saldos.
- Hoy el cargador depende solo del Wi-Fi del conjunto.
- Escala: más de 10 conjuntos en 12 meses.
- Presupuesto: de 50 a 150 USD de hardware de conectividad por conjunto.
- Nadie en sitio: todo debe poder arreglarse a distancia.

Un servidor local conectado al mismo Wi-Fi no protege contra la caída de ese Wi-Fi. Para servir, el cargador debe hablar con el equipo local por cable o por un Wi-Fi propio de ese equipo.

Diagrama: [Qué pasa si se cae la red](../diagramas/04-secuencia-perdida-red.md).

## Opciones
### A. Solo software y configuración
Probar y configurar el EVC04 para que guarde y reenvíe los mensajes de las transacciones. Investigar si, al iniciar, se le puede acotar la carga desde el propio cargador (un perfil de Smart Charging con fin programado).
- A favor: costo casi cero y nada que instalar en cada conjunto. Con los datos del 17 de diciembre, el cargador ya guarda y reenvía el StopTransaction tras un corte; falta probarlo en caídas largas.
- En contra: no evita la desconexión; solo limita el daño. Sin conexión no se corta por saldo. La idea de un perfil con fin programado hay que probarla en este firmware.

### B. Salida a internet propia para el cargador (4G)
LTE del propio cargador, si la variante lo trae, o un router 4G con SIM de datos.
- A favor: no depende del Wi-Fi del conjunto; casi todo se hace con configuración.
- En contra: plan de datos mensual (costo por confirmar); no cubre una caída del proveedor 4G; el cargador sigue dependiendo de la nube. El hardware cabe en el presupuesto, por confirmar.

### C. Controlador local (Raspberry Pi) entre el cargador y la nube
El cargador se conecta a la Raspberry por cable o por su Wi-Fi propio; la Raspberry sale a internet por 4G o por el Wi-Fi del conjunto. Hace de proxy OCPP, guarda los mensajes y puede cortar la carga cuando se cumple la energía autorizada al iniciar.
- A favor: es la solución más completa; sigue funcionando aunque falle la nube.
- En contra: hay que desarrollar y mantener un servidor OCPP local. Los cortes de luz dañan las tarjetas SD, así que necesita almacenamiento fiable y quizá un UPS. Sin nadie en sitio, una falla del equipo deja el cargador fuera. Con más de 10 conjuntos, hace falta una imagen clonable, monitoreo y actualización remota. Con 4G y caja, el costo probablemente supera los 150 USD (por confirmar).

### D. ESP32
Descartada por criterio de Leandro y Claude, sin probarla: tendría que correr un servidor OCPP y guardar datos sin perderlos ante un corte.

### E. Por etapas
Hacer A primero y decidir entre B y C con lo que muestre la prueba.

## Prueba propuesta (no ejecutada)
Ya hay evidencia de caídas cortas (17 de diciembre). Falta una caída larga, de varios minutos a una hora, con el saldo agotado.

Con el cargador de prueba, sin clientes reales:
1. Iniciar una carga desde la app.
2. Quitar el internet al cargador sin quitarle la luz.
3. Observar: ¿sigue cargando?, ¿el medidor sigue avanzando?, ¿qué muestra la web?
4. Detener la carga con el internet caído (con el botón físico o desenchufando) y restablecer la red.
5. Revisar si el cierre llega, si el cobro queda correcto y cuánto tarda.
6. Repetir con un reinicio del cargador a mitad de carga.

## Decisión
Por decidir.

## Preguntas abiertas
- ¿Qué variante de conectividad tiene el cargador (el código del modelo está en la etiqueta)? El firmware es v3.187.3.
- ¿Quién administra el Wi-Fi de cada conjunto y se puede dejar un cable de red?
- ¿Cuánto dura una caída típica y cada cuánto ocurre?
- ¿Costo mensual de datos 4G en Ecuador y cobertura en los conjuntos?
- ¿Qué tope de energía sin control se acepta perder si falla todo?

## Consecuencias
Al decidir, actualizar `arquitectura.md`, `mejoras.md` y, si se elige A, la spec de la configuración.

## Anexo: lo que hace hoy el CSMS (leído del código, 20 de diciembre de 2026)
- Si el cargador pierde la red, el CSMS **conserva la sesión** y espera el StopTransaction al reconectar.
- El corte por saldo sale por MeterValues (RemoteStopTransaction). Con el cargador desconectado, ese mensaje no se puede enviar: confirma el caso real de Leandro (se fue el internet y la carga siguió).
- El único respaldo es `expires_at`, que la tarea programada de la app usa para cerrar la sesión en cobro. Cerrar la sesión en cobro no detiene físicamente al cargador: eso solo lo hace el cargador mismo.
- Que el cargador **guarde** transacciones y lecturas sin red y las envíe al volver sigue siendo cosa del firmware; es lo que hay que comprobar en la prueba de campo.
- Detalle en [../csms.md](../csms.md).

