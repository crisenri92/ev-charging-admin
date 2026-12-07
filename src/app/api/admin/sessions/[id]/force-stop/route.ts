import { createClient } from '@supabase/supabase-js'
import { closeAndBillSession } from '@/lib/charging/close-session'
import { NextRequest, NextResponse } from 'next/server'
import { logAuditEvent } from '@/lib/audit-log'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

async function requireAdminUser(req: NextRequest) {
  // Panel admin (login con ADMIN_SECRET): cookie admin_token
  const adminCookie = req.cookies.get('admin_token')?.value
  if (adminCookie && process.env.ADMIN_SECRET && adminCookie === process.env.ADMIN_SECRET) {
    return { id: 'admin-panel' } as { id: string }
  }
  const token =
    req.headers.get('authorization')?.replace('Bearer ', '') ??
    req.cookies.get('sb-access-token')?.value ??
    ''
  if (!token) return null
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token)
  if (error || !user) return null
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()
  return profile?.role === 'admin' ? user : null
}

/** EnvÃ­a RemoteStopTransaction al CSMS. Best-effort, no lanza si falla. */
async function sendRemoteStop(chargerId: string): Promise<void> {
  const ocppServerUrl = process.env.OCPP_SERVER_URL
  if (!ocppServerUrl) return
  try {
    let csmsChargerId = chargerId
    let transactionId: number | null = null

    // Step 1: obtener transactionId desde el estado en memoria del CSMS
    const chargerRes = await fetch(`${ocppServerUrl}/api/chargers`, {
      headers: { Authorization: `Bearer ${process.env.OCPP_API_SECRET || 'ev-admin-2024'}` },
    })
    if (chargerRes.ok) {
      const chargers: Array<{ id: string; activeSession: { transactionId: number } | null }> =
        await chargerRes.json()
      const csmsCharger = chargers.find(
        (c) =>
          c.id === chargerId ||
          c.id.replace(/_/g, '') === chargerId.replace(/_/g, '')
      )
      if (csmsCharger) {
        csmsChargerId = csmsCharger.id
        transactionId = csmsCharger.activeSession?.transactionId ?? null
      }
    }

    // Step 2: fallback â buscar transactionId en tabla sessions del CSMS
    if (!transactionId) {
      const { data: csmsSession } = await supabase
        .from('sessions')
        .select('transaction_id, charger_id')
        .eq('status', 'Active')
        .or(
          `charger_id.eq.${chargerId},charger_id.eq.${chargerId.replace(/_/g, '')}`
        )
        .order('start_time', { ascending: false })
        .limit(1)
        .single()
      if (csmsSession?.transaction_id) {
        transactionId = csmsSession.transaction_id
        csmsChargerId = csmsSession.charger_id
      }
    }

    if (!transactionId) return // sin transacciÃ³n activa â nada que detener

    await fetch(
      `${ocppServerUrl}/api/admin/chargers/${csmsChargerId}/remote-stop`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OCPP_API_SECRET || 'ev-admin-2024'}`,
        },
        body: JSON.stringify({ transactionId }),
      }
    )
  } catch {
    /* best-effort: no bloquear el force-stop si el CSMS falla */
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const adminUser = await requireAdminUser(req)
  if (!adminUser)
    return NextResponse.json({ error: 'Se requiere rol admin' }, { status: 403 })

  const { id } = await params

  // Fetch session to validate state and get balance/charger data
  const { data: session, error: fetchError } = await supabase
    .from('charging_sessions')
    .select('user_id, charger_id, ended_at')
    .eq('id', id)
    .single()

  if (fetchError || !session) {
    return NextResponse.json({ error: 'SesiÃ³n no encontrada' }, { status: 404 })
  }

  if (session.ended_at) {
    return NextResponse.json({ error: 'La sesiÃ³n ya estÃ¡ cerrada' }, { status: 409 })
  }

  // Detener el cargador; el StopTransaction cobrará los kWh medidos si llega.
  if (session.charger_id) {
    await sendRemoteStop(session.charger_id)
  }
  // Si el cargador no responde, la sesión se cierra aquí sin cobro (no hay lectura de medidor).
  const { data: full } = await supabase
    .from('charging_sessions')
    .select('id, user_id, charger_id, charger_name, started_at, charging_started_at, created_at, meter_start')
    .eq('id', id)
    .single()
  if (full) await closeAndBillSession(supabase, full, { reason: 'AdminForceStop' })
  const amountToRestore = 0

  // Log the forced stop for audit trail
  logAuditEvent(
    adminUser.id,
    'charging.stop',
    'charging_session',
    id,
    {
      forced: true,
      admin_id: adminUser.id,
      balance_restored: amountToRestore,
    }
  )

  return NextResponse.json({
    success: true,
    message: 'Sesión cerrada forzosamente y cargador detenido',
  })
}
