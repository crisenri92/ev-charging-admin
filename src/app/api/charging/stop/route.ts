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

export async function POST(req: NextRequest) {
  if (!isInternalRequest(req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await req.json()
    const { chargerId, sessionId, meterStart, meterStop, reason } = body ?? {}
    if (!chargerId && !sessionId) {
      return NextResponse.json({ error: 'chargerId or sessionId is required' }, { status: 400 })
    }

    let query = supabase
      .from('charging_sessions')
      .select('*')
      .eq('status', 'active')
    if (sessionId) {
      query = query.eq('id', sessionId)
    } else {
      const normalizedId = String(chargerId).replace(/_/g, '')
      query = query.eq('charger_id', normalizedId).order('started_at', { ascending: false }).limit(1)
    }
    const { data: sessions } = await query
    const session = sessions?.[0]

    if (!session) {
      // StopTransaction tardío: la sesión ya se cerró sin medidor (estimada / reinicio). Ajustar con lo medido.
      const normalizedId = String(chargerId ?? '').replace(/_/g, '')
      const reconciled = normalizedId && reason !== 'Reboot'
        ? await reconcileLateStop(supabase, normalizedId, Number(meterStart) || null, Number(meterStop) || null)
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

    // Corte de luz / reinicio: el CSMS intenta reanudar y avisa el resultado (/api/charging/notify).
    // Un "Carga completada" aquí sería engañoso.
    const powerCut = reason === 'PowerLoss' || reason === 'Reboot'
    if (!result.alreadyClosed && session.user_id && !powerCut) {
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
