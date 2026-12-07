import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-helpers'

// GET /api/admin/dashboard-stats
// charging_sessions tiene RLS (auth.uid() = user_id): desde el navegador del admin la
// consulta devuelve 0 filas. Estas métricas se calculan en el servidor con service role.
function requireAdmin(req: NextRequest): boolean {
  const token = req.cookies.get('admin_token')?.value
  const secret = process.env.ADMIN_SECRET
  return !!token && !!secret && token === secret
}

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) {
    return NextResponse.json({ error: 'Se requiere rol admin' }, { status: 403 })
  }
  const db = supabaseAdmin()

  // Mes calendario en hora de Ecuador (UTC-5)
  const now = new Date(Date.now() - 5 * 3600 * 1000)
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 5)).toISOString()

  const [monthRes, totalRes, activeRes] = await Promise.all([
    db.from('charging_sessions').select('energy_kwh, cost').eq('status', 'completed').gte('started_at', monthStart),
    db.from('charging_sessions').select('energy_kwh').eq('status', 'completed'),
    db.from('charging_sessions').select('charger_id').eq('status', 'active'),
  ])
  const err = monthRes.error || totalRes.error || activeRes.error
  if (err) return NextResponse.json({ error: err.message }, { status: 500 })

  const sum = (rows: any[] | null, k: string) => (rows ?? []).reduce((a, r) => a + Number(r[k] ?? 0), 0)
  return NextResponse.json({
    monthStart,
    monthKwh: Math.round(sum(monthRes.data, 'energy_kwh') * 1000) / 1000,
    monthRevenue: Math.round(sum(monthRes.data, 'cost') * 100) / 100,
    monthSessions: monthRes.data?.length ?? 0,
    totalKwh: Math.round(sum(totalRes.data, 'energy_kwh') * 1000) / 1000,
    totalSessions: totalRes.data?.length ?? 0,
    activeChargerIds: [...new Set((activeRes.data ?? []).map((s: any) => s.charger_id))],
  })
}
