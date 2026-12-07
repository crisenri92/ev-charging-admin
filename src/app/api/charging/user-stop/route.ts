/**
 * POST /api/charging/user-stop
 * El usuario detiene su propia carga desde la app (botón "Detener carga").
 * Envía RemoteStop al cargador y espera el StopTransaction para cobrar los kWh medidos.
 * Responde con el resumen de la sesión (kWh, duración, saldo restante).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthFromRequest, supabaseAdmin } from '@/lib/api-helpers'
import { stopSession } from '@/lib/charging/remote-stop'

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuthFromRequest(req)
    const supabase = supabaseAdmin()

    const body = await req.json().catch(() => ({}))
    let query = supabase
      .from('charging_sessions')
      .select('id')
      .eq('user_id', user.id)
      .eq('status', 'active')
    if (body?.sessionId) query = query.eq('id', String(body.sessionId))
    const { data: rows } = await query.order('started_at', { ascending: false }).limit(1)
    const active = rows?.[0]
    if (!active) {
      return NextResponse.json({ error: 'no_active_session' }, { status: 404 })
    }

    const outcome = await stopSession(supabase, active.id, 'UserStop')

    const { data: bal } = await supabase
      .from('user_balances')
      .select('kwh_balance')
      .eq('user_id', user.id)
      .maybeSingle()

    return NextResponse.json({
      ok: true,
      sessionId: active.id,
      ...outcome,
      kwhBalance: bal?.kwh_balance != null ? Number(bal.kwh_balance) : null,
    })
  } catch (err) {
    if (err instanceof Response) return err
    console.error('[charging/user-stop] Error:', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
