/**
 * POST /api/charging/stop
 * Lo llama SOLO el CSMS (ev-charging-csms, handlers/stop-transaction.js) cuando el cargador
 * reporta StopTransaction. Cierra la sesión y descuenta la energía real (USD).
 * Requiere Authorization: Bearer <secreto del CSMS> (CSMS_WEBHOOK_SECRET en el admin).
 */

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { isInternalRequest } from '@/lib/billing'
import { closeAndBillSession, reconcileLateStop } from '@/lib/charging/close-session'
import { kwhToEstimatedMinutes } from '@/lib/billing'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://recargat.app'

/**
 * Sesión abierta a la que corresponde el StopTransaction. Con varios conectores ya no basta "la última
 * sesión activa del cargador" (podía cerrar y cobrar la carga de OTRO usuario). Orden:
 *  1. sessionId (el CSMS lo conoce si la sesión empezó con él en memoria);
 *  2. transactionId (charging_sessions.transaction_id, lo guarda el CSMS en StartTransaction);
 *  3. cargador + conector;
 *  4. solo cargador, únicamente si tiene UNA sesión abierta y sin transaction_id (sesiones anteriores
 *     a este cambio).
 */
async function findOpenSession(q: { sessionId?: string; transactionId?: number; connectorId?: number; chargerId: string }) {
  const base = () => supabase.from('charging_sessions').select('*').eq('status', 'active')
  if (q.sessionId) {
    const { data } = await base().eq('id', q.sessionId).limit(1)
    // Si esa sesión ya se cerró (p. ej. "Detener carga" sin respuesta a tiempo), es un Stop tardío:
    // se reconcilia; nunca se busca otra sesión abierta.
    return data?.[0] ?? null
  }
  if (Number(q.transactionId) > 0) {
    const { data, error } = await base().eq('transaction_id', Number(q.transactionId)).limit(1)
    if (data?.[0]) return data[0]
    // Con transactionId conocido y sin coincidencia, no se adivina por cargador salvo sesión sin transaction_id
    if (error && !/transaction_id/.test(error.message)) console.warn('[charging/stop] búsqueda por transactionId:', error.message)
  }
  if (!q.chargerId) return null
  if (Number(q.connectorId) > 0) {
    const { data } = await base().eq('charger_id', q.chargerId).eq('connector_id', Number(q.connectorId))
      .order('started_at', { ascending: false }).limit(1)
    const s = data?.[0]
    // Si la sesión tiene otra transacción registrada, este Stop no es de ella
    if (s && !(Number(s.transaction_id) > 0 && Number(q.transactionId) > 0 && Number(s.transaction_id) !== Number(q.transactionId))) return s
    return null
  }
  const { data } = await base().eq('charger_id', q.chargerId).order('started_at', { ascending: false }).limit(2)
  if (data && data.length === 1 && !(Number(data[0].transaction_id) > 0 && Number(q.transactionId) > 0)) return data[0]
  return null
}

export async function POST(req: NextRequest) {
  if (!isInternalRequest(req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await req.json()
    const { chargerId, sessionId, transactionId, connectorId, meterStart, meterStop, reason } = body ?? {}
    if (!chargerId && !sessionId) {
      return NextResponse.json({ error: 'chargerId or sessionId is required' }, { status: 400 })
    }
    const normalizedId = String(chargerId ?? '').replace(/_/g, '').toUpperCase()
    const session = await findOpenSession({ sessionId, transactionId, connectorId, chargerId: normalizedId })

    if (!session) {
      // StopTransaction tardío: la sesión ya se cerró sin medidor (estimada / reinicio). Ajustar con lo medido.
      const reconciled = normalizedId && reason !== 'Reboot'
        ? await reconcileLateStop(supabase, normalizedId, Number(meterStart) || null, Number(meterStop) || null,
            48, Number(connectorId) > 0 ? Number(connectorId) : null)
        : null
      if (reconciled) return NextResponse.json({ ok: true, reconciled })
      return NextResponse.json({ message: 'No active session found' })
    }

    // El CSMS avisa un reinicio del cargador con meterStop = meterStart (sin lectura real). Se cierra sin
    // cobrar y SIN guardar meter_stop, para que el StopTransaction real (si llega) se reconcilie después.
    const isReboot = reason === 'Reboot'
    const result = await closeAndBillSession(supabase, session, {
      meterStart,
      meterStop: isReboot ? null : meterStop,
      reason,
    })

    if (!result.alreadyClosed && session.user_id) {
      try {
        await fetch(`${APP_URL}/api/push/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ADMIN_SECRET}` },
          body: JSON.stringify({
            userId: session.user_id,
            title: '⚡ Carga completada',
            body: `Usaste ${result.energyKwh.toFixed(2)} kWh` +
              (result.kwhBalance != null ? ` · Te quedan ${result.kwhBalance.toFixed(1)} kWh (≈${kwhToEstimatedMinutes(result.kwhBalance)} min)` : ''),
            url: '/mobile/historial',
          }),
        })
      } catch {} // no bloqueante
    }

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error('[charging/stop] Error:', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error interno' }, { status: 500 })
  }
}
