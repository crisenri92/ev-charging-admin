import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

function requireAdmin(req: NextRequest): boolean {
  const token = req.cookies.get('admin_token')?.value
  const secret = process.env.ADMIN_SECRET || 'ev-admin-secret-2024'
  return !!token && token === secret
}

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) {
    return NextResponse.json({ error: 'Se requiere rol admin' }, { status: 403 })
  }
  try {
    const { data: { users }, error } = await supabase.auth.admin.listUsers()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const userIds = (users ?? []).map(u => u.id)
    const { data: balances } = await supabase
      .from('user_balances').select('*').in('user_id', userIds)
    const { data: profiles } = await supabase
      .from('profiles').select('id, role').in('id', userIds)

    // Resumen de energía por usuario (vista interna de admin)
    const { data: txs } = await supabase
      .from('balance_transactions').select('user_id, amount, type, kwh_amount').in('user_id', userIds)
    const { data: sessions } = await supabase
      .from('charging_sessions').select('user_id, energy_kwh').eq('status', 'completed').in('user_id', userIds)
    const summary = new Map<string, { paidUsd: number; creditedKwh: number; consumedKwh: number }>()
    const get = (id: string) => {
      if (!summary.has(id)) summary.set(id, { paidUsd: 0, creditedKwh: 0, consumedKwh: 0 })
      return summary.get(id)!
    }
    for (const t of txs ?? []) {
      const s = get(t.user_id)
      if (t.type === 'recharge' && Number(t.amount) > 0) s.paidUsd += Number(t.amount)
      if (Number(t.kwh_amount) > 0) s.creditedKwh += Number(t.kwh_amount)
    }
    for (const c of sessions ?? []) {
      if (c.user_id) get(c.user_id).consumedKwh += Number(c.energy_kwh ?? 0)
    }

    const profileMap = new Map((profiles ?? []).map((p: any) => [p.id, p]))
    const balanceMap = new Map((balances ?? []).map((b: any) => [b.user_id, b]))

    const result = (users ?? []).map(u => {
      const profile: any = profileMap.get(u.id) ?? {}
      const bal: any = balanceMap.get(u.id) ?? {}
      return {
        id: u.id,
        email: u.email,
        balance: Number(bal.kwh_balance ?? 0),
        currency: 'kWh',
        paid_usd: Math.round((summary.get(u.id)?.paidUsd ?? 0) * 100) / 100,
        credited_kwh: Math.round((summary.get(u.id)?.creditedKwh ?? 0) * 1000) / 1000,
        consumed_kwh: Math.round((summary.get(u.id)?.consumedKwh ?? 0) * 1000) / 1000,
        role: profile.role ?? 'user',
        created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at,
      }
    })

    return NextResponse.json({ users: result })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
