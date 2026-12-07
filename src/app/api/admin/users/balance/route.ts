import { createClient } from '@supabase/supabase-js'
import { adjustKwh, getKwhBalance } from '@/lib/charging/wallet'
import { NextRequest, NextResponse } from 'next/server'
import { logAuditEvent } from '@/lib/audit-log'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

function requireAdmin(req: NextRequest): boolean {
  const token = req.cookies.get('admin_token')?.value
  const secret = process.env.ADMIN_SECRET || 'ev-admin-secret-2024'
  return !!token && token === secret
}

export async function POST(req: NextRequest) {
  if (!requireAdmin(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const { userId, amount, operation, reason } = await req.json()
    if (!userId || amount === undefined || !operation)
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 })

    // Ajuste manual en kWh (saldo de energía prepagada)
    const kwh = Math.abs(Number(amount))
    const before = await getKwhBalance(supabase, userId)
    const delta = operation === 'add' ? kwh : operation === 'subtract' ? -kwh : kwh - before
    const res = await adjustKwh(supabase, userId, delta, {
      type: 'manual_adjustment',
      description: `Admin adjustment (${operation}) ${kwh} kWh${reason ? ': ' + reason : ''}`,
    })

    logAuditEvent(
      'admin',
      'user.balance_adjust',
      'user_balances',
      userId,
      {
        operation,
        amount: Number(amount),
        reason: reason ?? null,
        kwh_before: res.kwhBefore,
        kwh_after: res.kwhAfter,
      }
    )

    return NextResponse.json({ success: true, kwhBalance: res.kwhAfter })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
