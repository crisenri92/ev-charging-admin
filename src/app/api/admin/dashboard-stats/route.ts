import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-helpers'
import { getReceipts } from '@/lib/finance/received'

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

  // Cuentas de prueba (profiles.is_test) no cuentan en kWh ni ingresos
  const { data: testProfiles } = await db.from('profiles').select('id').eq('is_test', true)
  const testIds = new Set((testProfiles ?? []).map((p: any) => p.id))
  const real = (rows: any[] | null) => (rows ?? []).filter(r => !r.user_id || !testIds.has(r.user_id))

  const [monthRes, totalRes, activeRes] = await Promise.all([
    db.from('charging_sessions').select('user_id, energy_kwh, cost').eq('status', 'completed').gte('started_at', monthStart),
    db.from('charging_sessions').select('user_id, energy_kwh, cost').eq('status', 'completed'),
    db.from('charging_sessions').select('charger_id').eq('status', 'active'),
  ])
  const err = monthRes.error || totalRes.error || activeRes.error
  if (err) return NextResponse.json({ error: err.message }, { status: 500 })

  const sum = (rows: any[] | null, k: string) => (rows ?? []).reduce((a, r) => a + Number(r[k] ?? 0), 0)
  const receipts = await getReceipts(db, testIds)
  const monthReceipts = receipts.filter(r => r.at >= monthStart)
  const r2 = (n: number) => Math.round(n * 100) / 100
  return NextResponse.json({
    monthStart,
    monthKwh: Math.round(sum(real(monthRes.data), 'energy_kwh') * 1000) / 1000,
    monthRevenue: Math.round(sum(real(monthRes.data), 'cost') * 100) / 100,
    monthSessions: real(monthRes.data).length,
    totalKwh: Math.round(sum(real(totalRes.data), 'energy_kwh') * 1000) / 1000,
    totalSessions: real(totalRes.data).length,
    totalConsumedUsd: r2(sum(real(totalRes.data), 'cost')),
    monthReceivedUsd: r2(monthReceipts.reduce((a, r) => a + r.amount, 0)),
    monthReceipts: monthReceipts.length,
    totalReceivedUsd: r2(receipts.reduce((a, r) => a + r.amount, 0)),
    activeChargerIds: [...new Set((activeRes.data ?? []).map((s: any) => s.charger_id))],
  })
}
