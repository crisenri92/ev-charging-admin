/**
 * POST /api/charging/notify
 * Lo llama SOLO el CSMS (handlers/power-resume.js y handlers/charge-complete.js):
 *  - event "power_resumed": volvió la luz y la carga se reanudó sola.
 *  - event "power_interrupted": la carga no se pudo reanudar (cable desenchufado, sin saldo, etc.).
 *  - event "charge_complete": el auto lleva 10 min sin pedir energía; la sesión sigue abierta.
 * Avisa al usuario por notificación web y por correo (si RESEND_API_KEY está configurada).
 * Requiere Authorization: Bearer <secreto del CSMS> (CSMS_WEBHOOK_SECRET).
 */

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { isInternalRequest, kwhToEstimatedMinutes } from '@/lib/billing'
import { sendPushToUser } from '@/lib/push'
import { sendEmail } from '@/lib/email'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://recargat.app'

const REASONS: Record<string, string> = {
  cable_unplugged: 'el cable se desconectó durante el corte',
  window_expired: 'la energía tardó más de 15 minutos en volver',
  no_balance: 'tu saldo se agotó',
  limit_reached: 'se cumplió el tiempo de carga que elegiste',
  remote_start_rejected: 'el cargador no aceptó reiniciar la carga',
  charger_faulted: 'el cargador reportó una falla',
  charger_busy: 'el cargador está en uso',
  error: 'hubo un error en el servidor',
}

export async function POST(req: NextRequest) {
  if (!isInternalRequest(req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const { userId, event, reason, chargerId, previousSessionId, sessionId } = (await req.json()) ?? {}
    if (!userId || !['power_resumed', 'power_interrupted', 'charge_complete'].includes(event)) {
      return NextResponse.json({ error: 'userId y event válidos requeridos' }, { status: 400 })
    }

    if (event === 'charge_complete') return await notifyChargeComplete(userId, sessionId, chargerId)

    // Lo cargado hasta el corte y el saldo actual
    let energyKwh: number | null = null
    if (previousSessionId) {
      const { data } = await supabase.from('charging_sessions').select('energy_kwh').eq('id', previousSessionId).maybeSingle()
      energyKwh = data?.energy_kwh != null ? Number(data.energy_kwh) : null
    }
    const { data: bal } = await supabase.from('user_balances').select('kwh_balance').eq('user_id', userId).maybeSingle()
    const kwhBalance = bal?.kwh_balance != null ? Number(bal.kwh_balance) : null
    const { data: charger } = chargerId
      ? await supabase.from('chargers').select('name').eq('id', chargerId).maybeSingle()
      : { data: null }
    const where = charger?.name || chargerId || 'el cargador'
    const until = energyKwh != null ? ` Hasta el corte cargaste ${energyKwh.toFixed(2)} kWh.` : ''
    const saldo = kwhBalance != null ? ` Te quedan ${kwhBalance.toFixed(1)} kWh (≈${kwhToEstimatedMinutes(kwhBalance)} min).` : ''

    const resumed = event === 'power_resumed'
    const title = resumed ? '⚡ Tu carga se reanudó' : '⚠️ Tu carga se detuvo'
    const body = resumed
      ? `Hubo un corte de luz en ${where}. Volvió la energía y tu carga siguió sola.${until}`
      : `Hubo un corte de luz en ${where} y no se pudo reanudar porque ${REASONS[reason] || 'no se cumplieron las condiciones'}.${until}${saldo}`

    const pushed = await sendPushToUser(supabase, userId, { title, body, url: '/mobile', tag: `power-${previousSessionId || Date.now()}` })

    let emailed = false
    const { data: u } = await supabase.auth.admin.getUserById(userId)
    if (u?.user?.email) {
      emailed = await sendEmail(u.user.email, title.replace(/^\S+\s/, '') + ' – RecargaT',
        `<p>${body}</p><p><a href="${APP_URL}/mobile">Abrir RecargaT</a></p>` +
        (resumed ? '' : '<p>Si tu auto sigue enchufado, puedes iniciar la carga otra vez desde la app.</p>'))
    }

    console.log(`[charging/notify] ${event} ${reason ?? ''} user ${userId}: push=${pushed} email=${emailed}`)
    return NextResponse.json({ ok: true, pushed, emailed })
  } catch (err) {
    console.error('[charging/notify] Error:', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error interno' }, { status: 500 })
  }
}

/** Auto lleno (o en su límite de carga): pedir que libere el cargador. La sesión no se cierra. */
async function notifyChargeComplete(userId: string, sessionId?: string, chargerId?: string) {
  if (!sessionId) return NextResponse.json({ error: 'sessionId requerido' }, { status: 400 })
  const { data: s } = await supabase.from('charging_sessions')
    .select('status, charger_name, meter_start, meter_last').eq('id', sessionId).eq('user_id', userId).maybeSingle()
  // Terminó mientras llegaba el aviso: ya no hace falta
  if (!s || s.status !== 'active') return NextResponse.json({ ok: true, skipped: true })

  const kwh = (Number(s.meter_last ?? 0) - Number(s.meter_start ?? 0)) / 1000
  const title = '🔋 Carga completa'
  const body = `Tu auto dejó de tomar energía en ${s.charger_name || chargerId || 'el cargador'}.` +
    (kwh > 0 ? ` Cargaste ${kwh.toFixed(2)} kWh.` : '') + ' Desconecta el cable para liberar el cargador.'

  const pushed = await sendPushToUser(supabase, userId, { title, body, url: '/mobile', tag: `complete-${sessionId}` })
  let emailed = false
  const { data: u } = await supabase.auth.admin.getUserById(userId)
  if (u?.user?.email) {
    emailed = await sendEmail(u.user.email, 'Carga completa – RecargaT', `<p>${body}</p><p><a href="${APP_URL}/mobile">Abrir RecargaT</a></p>`)
  }
  console.log(`[charging/notify] charge_complete ${sessionId} user ${userId}: push=${pushed} email=${emailed}`)
  return NextResponse.json({ ok: true, pushed, emailed })
}
