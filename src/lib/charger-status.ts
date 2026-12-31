/** Cargador tal como lo informa el CSMS en GET /api/chargers. */
export type CsmsCharger = {
  status?: string | null
  activeSession?: unknown
  lastHeartbeat?: string | null
  connectedAt?: string | null
}

const ONLINE_WINDOW_MS = 300_000

/** Última señal del cargador. Recién conectado aún no hay Heartbeat: vale la hora de conexión. */
export function lastSeen(c: CsmsCharger): string | null {
  return c.lastHeartbeat || c.connectedAt || null
}

/**
 * Estado que debe mostrar el panel. Antes se guardaba "Available" para todo cargador en línea,
 * aunque estuviera cargando, y "Offline" para uno recién reconectado sin Heartbeat.
 */
export function chargerStatusFromCsms(c: CsmsCharger, now = Date.now()): string {
  const status = c.status || 'Unknown'
  if (status === 'Offline') return 'Offline'
  // Con una transacción abierta estos tres son datos viejos o incompletos: está cargando
  if (c.activeSession && ['Available', 'Preparing', 'Unknown'].includes(status)) return 'Charging'
  if (status !== 'Unknown') return status
  const seen = lastSeen(c)
  return seen && now - new Date(seen).getTime() < ONLINE_WINDOW_MS ? 'Available' : 'Offline'
}
