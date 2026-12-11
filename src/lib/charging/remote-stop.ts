/**
 * Detener una carga en curso desde la app (usuario) o el panel (admin).
 *
 * Flujo: se envía RemoteStopTransaction al CSMS y se espera unos segundos a que el cargador
 * responda con StopTransaction (que llama a /api/charging/stop y cobra los kWh MEDIDOS).
 * Si el cargador no responde a tiempo, la sesión se cierra aquí estimando la energía por tiempo
 * (solo si el cargador confirmó el inicio; si nunca arrancó, no se cobra nada).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { closeAndBillSession, type CloseResult } from '@/lib/charging/close-session'

// '*' incluye meter_last (lectura parcial del medidor) sin fallar si la migración aún no se aplicó
const SESSION_COLUMNS = '*'

export interface StopTarget {
  charger_id: string
  connector_id?: number | null
  /** Transacción OCPP guardada por el CSMS en StartTransaction (migración 20261210_multiconector). */
  transaction_id?: number | null
}

/**
 * Envía RemoteStopTransaction al CSMS para la transacción de ESTA sesión. Devuelve true si el CSMS
 * aceptó la orden. Nunca lanza.
 *
 * Orden para encontrar la transacción: transaction_id de la sesión -> sesión en memoria del CSMS en el
 * mismo conector -> tabla sessions del CSMS (mismo conector). Antes se tomaba la "sesión activa" del
 * cargador, que con dos conectores podía detener la carga de OTRO usuario.
 */
export async function sendRemoteStop(supabase: SupabaseClient, target: StopTarget | string): Promise<boolean> {
  const ocppServerUrl = process.env.OCPP_SERVER_URL
  if (!ocppServerUrl) return false
  const t: StopTarget = typeof target === 'string' ? { charger_id: target } : target
  const chargerId = t.charger_id
  const connectorId = Number(t.connector_id) > 0 ? Number(t.connector_id) : 1
  const auth = { Authorization: `Bearer ${process.env.OCPP_API_SECRET || 'ev-admin-2024'}` }
  const norm = (id: string) => id.replace(/_/g, '').toUpperCase()
  try {
    let csmsChargerId = chargerId
    let transactionId: number | null = Number(t.transaction_id) > 0 ? Number(t.transaction_id) : null

    // 1. Estado en memoria del CSMS: id real del cargador y, si falta, la transacción del conector
    const chargerRes = await fetch(`${ocppServerUrl}/api/chargers`, { headers: auth, signal: AbortSignal.timeout(10000) })
    if (chargerRes.ok) {
      type CsmsSession = { transactionId: number; connectorId?: number }
      const chargers: Array<{ id: string; activeSession: CsmsSession | null; activeSessions?: CsmsSession[] }> =
        await chargerRes.json()
      const csmsCharger = chargers.find((c) => norm(c.id) === norm(chargerId))
      if (csmsCharger) {
        csmsChargerId = csmsCharger.id
        if (!transactionId) {
          const list = csmsCharger.activeSessions
            ?? (csmsCharger.activeSession ? [csmsCharger.activeSession] : [])
          const match = list.find((s) => (Number(s.connectorId) || 1) === connectorId)
          transactionId = match?.transactionId ?? null
        }
      }
    }

    // 2. Fallback: tabla sessions del CSMS, mismo conector
    if (!transactionId) {
      const { data: csmsSession } = await supabase
        .from('sessions')
        .select('transaction_id, charger_id, connector_id')
        .eq('status', 'Active')
        .or(`charger_id.eq.${chargerId},charger_id.eq.${norm(chargerId)}`)
        .order('start_time', { ascending: false })
        .limit(8)
      const row = (csmsSession ?? []).find((r: any) => (Number(r.connector_id) || 1) === connectorId)
      if (row?.transaction_id) {
        transactionId = row.transaction_id
        csmsChargerId = row.charger_id
      }
    }

    if (!transactionId) return false // el conector no tiene transacción activa

    const res = await fetch(`${ocppServerUrl}/api/admin/chargers/${csmsChargerId}/remote-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({ transactionId }),
      signal: AbortSignal.timeout(35000),
    })
    return res.ok
  } catch {
    return false
  }
}

export interface StopOutcome {
  /** 'measured': cerró el StopTransaction del cargador; 'fallback': se cerró aquí; 'already': ya estaba cerrada. */
  closedBy: 'measured' | 'fallback' | 'already'
  remoteStopSent: boolean
  energyKwh: number
  durationSeconds: number
  energyEstimated: boolean
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Detiene la sesión `sessionId`: RemoteStop + espera hasta `waitMs` al StopTransaction.
 * Si no llega, cierra con estimación (reason indica quién la detuvo).
 */
export async function stopSession(
  supabase: SupabaseClient,
  sessionId: string,
  reason: 'UserStop' | 'AdminForceStop',
  waitMs = 12000
): Promise<StopOutcome> {
  const { data: session } = await supabase
    .from('charging_sessions')
    .select(SESSION_COLUMNS)
    .eq('id', sessionId)
    .single()
  if (!session || session.status !== 'active') {
    return {
      closedBy: 'already',
      remoteStopSent: false,
      energyKwh: Number(session?.energy_kwh ?? 0),
      durationSeconds: Number(session?.duration_seconds ?? 0),
      energyEstimated: false,
    }
  }

  const remoteStopSent = session.charger_id ? await sendRemoteStop(supabase, session) : false

  if (remoteStopSent) {
    const deadline = Date.now() + waitMs
    while (Date.now() < deadline) {
      await sleep(1500)
      const { data: s } = await supabase
        .from('charging_sessions')
        .select('status, energy_kwh, duration_seconds')
        .eq('id', sessionId)
        .single()
      if (s && s.status !== 'active') {
        return {
          closedBy: 'measured',
          remoteStopSent,
          energyKwh: Number(s.energy_kwh ?? 0),
          durationSeconds: Number(s.duration_seconds ?? 0),
          energyEstimated: false,
        }
      }
    }
  }

  const result: CloseResult = await closeAndBillSession(supabase, session, {
    reason,
    estimateIfNoMeter: true,
  })
  return {
    closedBy: result.alreadyClosed ? 'measured' : 'fallback',
    remoteStopSent,
    energyKwh: result.energyKwh,
    durationSeconds: result.durationSeconds,
    energyEstimated: result.energyEstimated,
  }
}
