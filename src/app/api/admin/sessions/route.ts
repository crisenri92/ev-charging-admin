import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-helpers'

// GET /api/admin/sessions?limit=100
// Lista de sesiones para el panel. charging_sessions tiene RLS (auth.uid() = user_id),
// así que desde el navegador del admin no se ve ninguna; se lee con service role.
function requireAdmin(req: NextRequest): boolean {
  const token = req.cookies.get('admin_token')?.value
  const secret = process.env.ADMIN_SECRET
  return !!token && !!secret && token === secret
}

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) {
    return NextResponse.json({ error: 'Se requiere rol admin' }, { status: 403 })
  }
  const raw = parseInt(req.nextUrl.searchParams.get('limit') || '100', 10)
  const limit = isNaN(raw) ? 100 : Math.min(Math.max(1, raw), 500)

  const { data, error } = await supabaseAdmin()
    .from('charging_sessions')
    .select('*')
    .order('started_at', { ascending: false, nullsFirst: false })
    .limit(limit)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ sessions: data ?? [] })
}
