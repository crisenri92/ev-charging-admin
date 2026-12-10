/**
 * Cierre y cobro de una sesión de carga. Único lugar donde se descuenta saldo.
 * Se descuentan del saldo de energía (kwh_balance) los kWh medidos por el cargador.
 *
 * Lo usan /api/charging/stop (llamado por el CSMS en StopTransaction) y el cron stop-expired
 * (solo si el cargador nunca reportó el fin de la carga).
 *
 * Idempotente: la sesión solo se cobra si este proceso es el que la pasa de 'active' a 'completed'.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { PRICE_PER_KWH, CHARGER_POWER_KW, round3 } from '@/lib/billing'
import { adjustKwh } from '@/lib/charging/wallet'

export interface ChargingSessionRow {
  id: string
  user_id: string | null
  charger_id: string
  charger_name?: string | null
  started_at: string | null
  charging_started_at?: string | null
  created_at?: string | null
  meter_start?: number | null
  /** Última lectura del medidor (MeterValues) guardada por el CSMS durante la carga. */
  meter_last?: number | null
}

export interface CloseOptions {
  meterStart?: number | null
  meterStop?: number | null
  reason?: string | null
  /** Sin lecturas del medidor: estimar energía por tiempo a potencia nominal (solo cron). */
  estimateIfNoMeter?: boolean
}

export interface CloseResult {
  alreadyClosed: boolean
  sessionId: string
  energyKwh: number
  energyEstimated: boolean
  /** kWh efectivamente descontados (puede ser menor a energyKwh si no alcanzó el saldo). */
  kwhCharged: number
  kwhBalance: number | null
  durationSeconds: number
}

/** kWh a partir de lecturas del medidor (Wh). Devuelve null si no son confiables. */
export function energyFromMeters(meterStart: number | null | undefined, meterStop: number | null | undefined): number | null {
  if (meterStart == null || meterStop == null) return null
  // El medidor del VESTEL es acumulado: un meterStart de 0 con meterStop alto indica dato faltante, no energía real.
  if (meterStart <= 0 || meterStop < meterStart) return null
  return parseFloat(((meterStop - meterStart) / 1000).toFixed(3))
}

export async function closeAndBillSession(
  supabase: SupabaseClient,
  session: ChargingSessionRow,
  opts: CloseOptions = {}
): Promise<CloseResult> {
  const now = new Date()
  const startRef = session.charging_started_at || session.started_at || session.created_at || now.toISOString()
  const durationSeconds = Math.max(0, Math.round((now.getTime() - new Date(startRef).getTime()) / 1000))

  const meterStart = opts.meterStart && opts.meterStart > 0 ? opts.meterStart : session.meter_start ?? null
  let measured = energyFromMeters(meterStart, opts.meterStop)
  // Sin StopTransaction: usar la última lectura del medidor (MeterValues) antes que estimar por tiempo.
  let fromLastReading = false
  if (measured == null && opts.meterStop == null && session.meter_last != null) {
    measured = energyFromMeters(meterStart, Number(session.meter_last))
    fromLastReading = measured != null
  }
  let energyKwh = measured ?? 0
  let energyEstimated = false
  // Solo se estima si el cargador confirmó el inicio (StartTransaction guarda charging_started_at /
  // meter_start). Si nunca arrancó, no se cobra nada.
  const chargerStarted = !!session.charging_started_at || (session.meter_start ?? 0) > 0
  if (measured == null && opts.estimateIfNoMeter && chargerStarted) {
    energyKwh = parseFloat(((durationSeconds / 3600) * CHARGER_POWER_KW).toFixed(3))
    energyEstimated = true
  }
  const cost = parseFloat((energyKwh * PRICE_PER_KWH).toFixed(4))

  // 1. Cerrar la sesión solo si sigue activa (evita doble cobro entre CSMS y cron)
  const { data: closed, error: closeErr } = await supabase
    .from('charging_sessions')
    .update({
      status: 'completed',
      ended_at: now.toISOString(),
      duration_seconds: durationSeconds,
      energy_kwh: energyKwh,
      cost,
      meter_start: meterStart,
      // Con la última lectura parcial se deja meter_stop vacío: si luego llega el StopTransaction, se reconcilia.
      meter_stop: opts.meterStop ?? null,
      stop_reason: (opts.reason || 'Remote') + (energyEstimated ? ' (energía estimada)' : fromLastReading ? ' (última lectura del medidor)' : measured == null ? ' (sin lectura de medidor)' : ''),
    })
    .eq('id', session.id)
    .eq('status', 'active')
    .select('id')

  if (closeErr) throw new Error(`No se pudo cerrar la sesión ${session.id}: ${closeErr.message}`)
  if (!closed || closed.length === 0) {
    return { alreadyClosed: true, sessionId: session.id, energyKwh, energyEstimated, kwhCharged: 0, kwhBalance: null, durationSeconds }
  }

  // Estado del cargador: solo se libera si no le queda otra carga abierta (otro conector). El estado
  // exacto por conector lo manda el CSMS con StatusNotification.
  const { data: stillOpen } = await supabase.from('charging_sessions').select('id')
    .eq('charger_id', session.charger_id).eq('status', 'active').limit(1)
  if (!stillOpen || stillOpen.length === 0) {
    await supabase.from('chargers').update({ status: 'Available' }).eq('id', session.charger_id).eq('status', 'Charging')
  }

  if (!session.user_id || energyKwh <= 0) {
    if (measured == null) console.warn(`[billing] Sesión ${session.id} cerrada sin lectura de medidor: no se cobró`)
    return { alreadyClosed: false, sessionId: session.id, energyKwh, energyEstimated, kwhCharged: 0, kwhBalance: null, durationSeconds }
  }

  // 2. Descontar energía
  const res = await adjustKwh(supabase, session.user_id, -energyKwh, {
    type: 'charge_deduction',
    amountUsd: -cost,
    chargingSessionId: session.id,
    description: `Carga en ${session.charger_name || session.charger_id}: ${energyKwh.toFixed(2)} kWh` +
      `${energyEstimated ? ' (estimado)' : fromLastReading ? ' (última lectura)' : ''}, ${Math.round(durationSeconds / 60)} min`,
  })
  if (-res.kwhDelta < energyKwh) {
    console.warn(`[billing] Sesión ${session.id}: usó ${energyKwh} kWh con ${res.kwhBefore} kWh disponibles`)
  }

  return {
    alreadyClosed: false, sessionId: session.id, energyKwh, energyEstimated,
    kwhCharged: -res.kwhDelta, kwhBalance: res.kwhAfter, durationSeconds,
  }
}

export interface ReconcileResult {
  sessionId: string
  previousKwh: number
  measuredKwh: number
  /** kWh ajustados al saldo (negativo = se cobró más, positivo = se devolvió). */
  kwhAdjusted: number
}

/**
 * StopTransaction que llega TARDE: la sesión ya se cerró sin lectura del medidor (estimada por tiempo,
 * cerrada por el cron, por "Detener carga" sin respuesta a tiempo o por un reinicio del cargador).
 * Recalcula con los kWh medidos y ajusta el saldo por la diferencia (cobra lo que faltó o devuelve
 * lo cobrado de más). Idempotente: solo actúa si la sesión aún no tiene meter_stop.
 */
export async function reconcileLateStop(
  supabase: SupabaseClient,
  chargerId: string,
  meterStart: number | null | undefined,
  meterStop: number | null | undefined,
  maxAgeHours = 48,
  connectorId: number | null = null
): Promise<ReconcileResult | null> {
  if (meterStop == null || meterStop <= 0) return null
  const since = new Date(Date.now() - maxAgeHours * 3600 * 1000).toISOString()
  let q = supabase
    .from('charging_sessions')
    .select('id, user_id, charger_id, charger_name, meter_start, energy_kwh, stop_reason')
    .eq('charger_id', chargerId)
    .eq('status', 'completed')
    .is('meter_stop', null)
    .gte('ended_at', since)
  if (connectorId) q = q.eq('connector_id', connectorId)
  const { data: rows } = await q.order('ended_at', { ascending: false }).limit(1)
  const s = rows?.[0]
  if (!s) return null

  // Debe ser la MISMA transacción: la sesión tiene que haber arrancado (meter_start del StartTransaction)
  // y el meterStart que envía el CSMS debe coincidir. Así una carga RFID u otra transacción nunca se
  // cobra a la sesión de otro usuario.
  const sessionStart = Number(s.meter_start ?? 0)
  if (sessionStart <= 0) return null
  // Sin meterStart del CSMS no se puede asegurar que sea la misma transacción: no se reconcilia.
  if (!meterStart || meterStart <= 0 || Math.abs(meterStart - sessionStart) > 1) return null
  const start = sessionStart
  const measured = energyFromMeters(start, meterStop)
  if (measured == null) return null
  const previous = Number(s.energy_kwh ?? 0)
  const delta = round3(measured - previous) // > 0: faltó cobrar; < 0: se cobró de más

  // Reclamar la sesión (meter_stop null -> valor) para no reconciliar dos veces
  const { data: claimed } = await supabase
    .from('charging_sessions')
    .update({
      meter_start: start,
      meter_stop: meterStop,
      energy_kwh: measured,
      cost: parseFloat((measured * PRICE_PER_KWH).toFixed(4)),
      stop_reason: `${s.stop_reason ?? ''} (reconciliado con medidor)`.trim(),
    })
    .eq('id', s.id)
    .is('meter_stop', null)
    .select('id')
  if (!claimed || claimed.length === 0) return null

  let kwhAdjusted = 0
  if (s.user_id && Math.abs(delta) >= 0.001) {
    const res = await adjustKwh(supabase, s.user_id, -delta, {
      type: delta > 0 ? 'charge_deduction' : 'refund',
      amountUsd: -parseFloat((delta * PRICE_PER_KWH).toFixed(4)),
      chargingSessionId: s.id,
      description: `Ajuste por lectura real del medidor en ${s.charger_name || s.charger_id}: ` +
        `${measured.toFixed(3)} kWh medidos vs ${previous.toFixed(3)} kWh cobrados`,
    })
    kwhAdjusted = res.kwhDelta
  }
  console.log(`[billing] Sesión ${s.id} reconciliada: ${previous} -> ${measured} kWh (ajuste ${kwhAdjusted})`)
  return { sessionId: s.id, previousKwh: previous, measuredKwh: measured, kwhAdjusted }
}
