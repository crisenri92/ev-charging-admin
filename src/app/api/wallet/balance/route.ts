// src/app/api/wallet/balance/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { kwhToEstimatedMinutes } from '@/lib/billing'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

export async function GET(req: NextRequest) {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const cookieStore = cookies()

  // Accept Bearer token (mobile) OR cookie (web session)
  const token =
    req.headers.get('authorization')?.replace('Bearer ', '').trim() ||
    cookieStore.get('sb-access-token')?.value

  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data } = await supabase
    .from('user_balances')
    .select('kwh_balance')
    .eq('user_id', user.id)
    .single()

  return NextResponse.json({
    // Saldo de energía prepagada. No se expone dinero al usuario.
    kwh_balance: Number(data?.kwh_balance || 0),
    estimated_minutes: kwhToEstimatedMinutes(Number(data?.kwh_balance || 0)),
  })
}
