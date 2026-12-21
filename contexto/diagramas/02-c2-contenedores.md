# C2. Contenedores: las piezas que corren y cómo se hablan

Son dos aplicaciones en Railway que se despliegan por separado: la web (`ev-charging-admin`) y el servidor de cargadores (`ev-charging-csms`). Comparten la base de datos en Supabase. Las tareas programadas viven en GitHub Actions. Este es el mapa que apoya las decisiones de los ADR.

```mermaid
flowchart TB
  cliente["Cliente"]
  admin["Administrador"]
  cargador["Cargador Vestel"]

  subgraph railway["Railway"]
    web["Web RecargaT<br/>Next.js 16<br/>app de clientes, panel y API<br/>repo ev-charging-admin"]
    csms["CSMS<br/>Node, Express y ws<br/>servidor OCPP 1.6<br/>repo ev-charging-csms"]
  end

  db[("Supabase<br/>Postgres y Auth")]

  subgraph gh["GitHub Actions"]
    cron["stop-expired<br/>cada 5 minutos"]
    mon["monitor<br/>cada 30 minutos"]
    bak["respaldo diario<br/>cifrado"]
  end

  ia["IA de comprobantes"]
  avisos["Correo y<br/>notificaciones web"]
  viejo["ocpp-server<br/>versión anterior,<br/>dentro del repo web"]

  cliente -->|"HTTPS"| web
  admin -->|"HTTPS"| web
  web -->|"remote-start y remote-stop, con secreto compartido"| csms
  csms -->|"fin de sesión y reanudación"| web
  cargador <-->|"WebSocket OCPP 1.6"| csms
  web --> db
  csms --> db
  cron -->|"cierra sesiones vencidas"| web
  mon -->|"revisa que responda"| web
  bak -->|"copia la base"| db
  web --> ia
  web --> avisos
  cargador -.->|"por confirmar"| viejo
```

## Por confirmar
- A qué servidor apunta físicamente el cargador: al CSMS o al `ocpp-server` viejo. Se ve en la configuración del cargador o en los registros de conexión de Railway.
- Dónde deberían correr las tareas programadas (hoy GitHub Actions).
- Que el `ocpp-server` ya no recibe ningún cargador, para poder retirarlo.

## Relacionado
- [ADR 0001: dónde corren las tareas programadas](../adr/0001-tareas-programadas.md)
- [ADR 0002: qué servidor OCPP es el oficial](../adr/0002-servidor-ocpp.md)
- [ADR 0004: ambiente de test](../adr/0004-ambientes-test-produccion.md)
- [El CSMS](../csms.md)
