import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { isAdminRequest } from '@/lib/admin-auth'
import { toCsv, csvResponseHeaders, ecuadorDateTime } from '@/lib/csv'
import { getUserEmails } from '@/lib/user-emails'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// Movimientos de saldo (recargas, consumos, ajustes). Filtros opcionales ?from=&to= (ISO).
export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const url = new URL(req.url)
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')

  const PAGE_SIZE = 1000
  const MAX_ROWS = 50_000
  const all: Record<string, unknown>[] = []
  for (let page = 0; all.length < MAX_ROWS; page++) {
    let query = supabase
      .from('balance_transactions')
      .select('id, user_id, type, description, amount, kwh_amount, kwh_before, kwh_after, charging_session_id, created_at')
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
    if (from) query = query.gte('created_at', from)
    if (to) query = query.lte('created_at', to)
    const { data, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data?.length) break
    all.push(...data)
    if (data.length < PAGE_SIZE) break
  }

  const emails = await getUserEmails(supabase)
  const csv = toCsv(
    ['Fecha (Ecuador)', 'Email', 'Tipo', 'Descripción', 'kWh', 'kWh antes', 'kWh después', 'USD', 'Sesión', 'ID'],
    all.map(t => [
      ecuadorDateTime(t.created_at as string),
      emails.get(t.user_id as string) ?? t.user_id,
      t.type,
      t.description,
      t.kwh_amount == null ? null : Number(t.kwh_amount),
      t.kwh_before == null ? null : Number(t.kwh_before),
      t.kwh_after == null ? null : Number(t.kwh_after),
      Number(t.amount ?? 0),
      t.charging_session_id,
      t.id,
    ])
  )

  const headers = csvResponseHeaders(`movimientos_${new Date().toISOString().split('T')[0]}.csv`)
  if (all.length >= MAX_ROWS) headers['X-Export-Truncated'] = 'true'
  return new NextResponse(csv, { headers })
}
