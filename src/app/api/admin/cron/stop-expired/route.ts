/**
 * GET /api/admin/cron/stop-expired
 * Cierra automáticamente sesiones de carga que han expirado.
 * Llamado por Railway Cron cada minuto.
 * Protegido por CRON_SECRET en env (opcional).
 *
 * Configura en Railway: Cron Job -> GET https://recargat.app/api/admin/cron/stop-expired
 * Header: Authorization: Bearer <CRON_SECRET>
 */

import { NextRequest, NextResponse } from 'next/server'
import { closeAndBillSession } from '@/lib/charging/close-session'
import { sendRemoteStop } from '@/lib/charging/remote-stop'
import { createClient } from '@supabase/supabase-js'

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

/**
 * Inicio remoto que nunca arrancó: el cargador aceptó el RemoteStart pero no llegó StartTransaction
 * (no se conectó el cable a tiempo, el cargador lo canceló, se perdió el mensaje). Antes la sesión
 * quedaba 'active' hasta expires_at (horas): el conector aparecía ocupado y el usuario "cargando".
 * Pasados PENDING_START_TIMEOUT_MIN minutos sin StartTransaction ni lectura, se marca 'failed' sin cobro.
 */
const PENDING_START_TIMEOUT_MIN = Number(process.env.PENDING_START_TIMEOUT_MIN || 5)

async function cancelStalePendingStarts(supabase: ReturnType<typeof supabaseAdmin>) {
  const cutoff = new Date(Date.now() - PENDING_START_TIMEOUT_MIN * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from('charging_sessions')
    .update({
      status: 'failed',
      ended_at: new Date().toISOString(),
      energy_kwh: 0,
      cost: 0,
      stop_reason: `NoStartTransaction (el cargador no inició en ${PENDING_START_TIMEOUT_MIN} min; sin cobro)`,
    })
    .eq('status', 'active')
    .is('ended_at', null)
    .is('charging_started_at', null)
    .is('meter_start', null)
    .is('meter_last', null)
    .lte('started_at', cutoff)
    .select('id, charger_id, user_id')
  if (error) {
    console.error('[stop-expired] Error cancelando inicios sin arrancar:', error.message)
    return []
  }
  for (const s of data ?? []) console.warn(`[stop-expired] Sesión ${s.id} (${s.charger_id}) sin StartTransaction: cancelada sin cobro`)
  return data ?? []
}

export async function GET(req: NextRequest) {
  // Verificar autorización si CRON_SECRET está configurado
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const authHeader = req.headers.get('authorization')
    const secretParam = new URL(req.url).searchParams.get('secret')
    if (authHeader !== `Bearer ${cronSecret}` && secretParam !== cronSecret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  const supabase = supabaseAdmin()
  const now = new Date().toISOString()

  const cancelled = await cancelStalePendingStarts(supabase)

  // Buscar sesiones activas que ya expiraron
  const { data: expiredSessions, error } = await supabase
    .from('charging_sessions')
    .select('*')
    .eq('status', 'active')
    .is('ended_at', null)
    .not('expires_at', 'is', null)
    .lte('expires_at', now)

  if (error) {
    console.error('[stop-expired] Error buscando sesiones:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (!expiredSessions || expiredSessions.length === 0) {
    return NextResponse.json({ stopped: 0, cancelled: cancelled.length, message: 'No hay sesiones expiradas' })
  }

  console.log(`[stop-expired] Encontradas ${expiredSessions.length} sesiones expiradas`)

  const results: { id: string; charger_id: string; status: string }[] = []

  for (const session of expiredSessions) {
    try {
      // 1. Enviar RemoteStopTransaction al cargador físico
      await sendRemoteStop(supabase, session)

      // 2. El cobro real lo hace /api/charging/stop cuando el cargador reporta StopTransaction
      //    (con kWh medidos). Solo si pasaron 15 min sin respuesta del cargador se cierra aquí,
      //    estimando la energía por tiempo a potencia nominal.
      const overdueMs = Date.now() - new Date(session.expires_at).getTime()
      if (overdueMs > 15 * 60 * 1000) {
        await closeAndBillSession(supabase, session, { reason: 'ExpiredNoStopTransaction', estimateIfNoMeter: true })
      }

      results.push({ id: session.id, charger_id: session.charger_id, status: 'stopped' })
      console.log(`[stop-expired] Sesión ${session.id} (${session.charger_id}) cerrada automáticamente`)
    } catch (e: any) {
      console.error(`[stop-expired] Error cerrando sesión ${session.id}:`, e.message)
      results.push({ id: session.id, charger_id: session.charger_id, status: 'error' })
    }
  }

  return NextResponse.json({
    stopped: results.filter(r => r.status === 'stopped').length,
    cancelled: cancelled.length,
    results,
  })
}
