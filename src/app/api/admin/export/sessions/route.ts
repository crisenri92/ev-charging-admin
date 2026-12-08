import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { isAdminRequest } from '@/lib/admin-auth'
import { toCsv, csvResponseHeaders, ecuadorDateTime } from '@/lib/csv'
import { getUserEmails } from '@/lib/user-emails'

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// Sesiones de carga. Filtros opcionales ?from=&to= (ISO, sobre started_at).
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
      .from('charging_sessions')
      .select('id, user_id, charger_id, charger_name, status, started_at, ended_at, energy_kwh, cost, stop_reason')
      .order('started_at', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
    if (from) query = query.gte('started_at', from)
    if (to) query = query.lte('started_at', to)
    const { data, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data?.length) break
    all.push(...data)
    if (data.length < PAGE_SIZE) break
  }

  const emails = await getUserEmails(supabase)
  const csv = toCsv(
    ['Inicio (Ecuador)', 'Fin (Ecuador)', 'Email', 'Cargador', 'Estado', 'Energía kWh', 'Costo USD', 'Motivo de fin', 'ID'],
    all.map(s => [
      ecuadorDateTime(s.started_at as string),
      ecuadorDateTime(s.ended_at as string),
      s.user_id ? (emails.get(s.user_id as string) ?? s.user_id) : '',
      s.charger_name || s.charger_id,
      s.status,
      s.energy_kwh == null ? null : Number(s.energy_kwh),
      s.cost == null ? null : Number(s.cost),
      s.stop_reason,
      s.id,
    ])
  )

  const headers = csvResponseHeaders(`sesiones_${new Date().toISOString().split('T')[0]}.csv`)
  if (all.length >= MAX_ROWS) headers['X-Export-Truncated'] = 'true'
  return new NextResponse(csv, { headers })
}
