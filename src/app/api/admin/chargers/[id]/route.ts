import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-helpers'
import { isAdminRequest } from '@/lib/admin-auth'

// PATCH /api/admin/chargers/[id] - update a charger (server-side auth)
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  const { id } = await params
  const body = await req.json()
  const allowed = ['name', 'price_per_kwh', 'status', 'firmware', 'serial_number', 'max_power_kw', 'connector_count']
  const patch = Object.fromEntries(
    Object.entries(body).filter(([k]) => allowed.includes(k))
  )
  if ('max_power_kw' in patch && !(Number(patch.max_power_kw) > 0 && Number(patch.max_power_kw) <= 350)) {
    return NextResponse.json({ error: 'Potencia inválida (kW)' }, { status: 400 })
  }
  if ('connector_count' in patch && !(Number.isInteger(Number(patch.connector_count)) && Number(patch.connector_count) >= 1 && Number(patch.connector_count) <= 8)) {
    return NextResponse.json({ error: 'Número de conectores inválido (1-8)' }, { status: 400 })
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'Sin campos validos para actualizar' }, { status: 400 })
  }
  const db = supabaseAdmin()
  const { data, error } = await db
    .from('chargers')
    .update(patch)
    .eq('id', id)
    .select()
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

// DELETE /api/admin/chargers/[id] - delete a charger (server-side auth)
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  const { id } = await params
  const db = supabaseAdmin()

  // M-6: Prevent deleting charger with active charging sessions
  const { data: activeSessions } = await db
    .from('charging_sessions')
    .select('id')
    .eq('charger_id', id)
    .is('ended_at', null)
    .limit(1)

  if (activeSessions && activeSessions.length > 0) {
    return NextResponse.json(
      { error: 'No se puede eliminar un cargador con sesiones de carga activas' },
      { status: 409 }
    )
  }

  const { error } = await db.from('chargers').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
