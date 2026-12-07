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
import { PRICE_PER_KWH, CHARGER_POWER_KW } from '@/lib/billing'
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
  const measured = energyFromMeters(meterStart, opts.meterStop)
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
      meter_stop: opts.meterStop ?? null,
      stop_reason: (opts.reason || 'Remote') + (energyEstimated ? ' (energía estimada)' : measured == null ? ' (sin lectura de medidor)' : ''),
    })
    .eq('id', session.id)
    .eq('status', 'active')
    .select('id')

  if (closeErr) throw new Error(`No se pudo cerrar la sesión ${session.id}: ${closeErr.message}`)
  if (!closed || closed.length === 0) {
    return { alreadyClosed: true, sessionId: session.id, energyKwh, energyEstimated, kwhCharged: 0, kwhBalance: null, durationSeconds }
  }

  await supabase.from('chargers').update({ status: 'Available' }).eq('id', session.charger_id)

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
      `${energyEstimated ? ' (estimado)' : ''}, ${Math.round(durationSeconds / 60)} min`,
  })
  if (-res.kwhDelta < energyKwh) {
    console.warn(`[billing] Sesión ${session.id}: usó ${energyKwh} kWh con ${res.kwhBefore} kWh disponibles`)
  }

  return {
    alreadyClosed: false, sessionId: session.id, energyKwh, energyEstimated,
    kwhCharged: -res.kwhDelta, kwhBalance: res.kwhAfter, durationSeconds,
  }
}
