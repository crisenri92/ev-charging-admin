import { createClient } from '@supabase/supabase-js'
import { stopSession } from '@/lib/charging/remote-stop'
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
    return NextResponse.json({ error: 'Sesión no encontrada' }, { status: 404 })
  }

  if (session.ended_at) {
    return NextResponse.json({ error: 'La sesión ya está cerrada' }, { status: 409 })
  }

  // RemoteStop + espera al StopTransaction (cobra kWh medidos). Si el cargador no responde,
  // se cierra aquí estimando por tiempo (solo si el cargador confirmó el inicio).
  const outcome = await stopSession(supabase, id, 'AdminForceStop')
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
      closed_by: outcome.closedBy,
      energy_kwh: outcome.energyKwh,
    }
  )

  return NextResponse.json({
    success: true,
    ...outcome,
    message: 'Sesión cerrada forzosamente y cargador detenido',
  })
}
