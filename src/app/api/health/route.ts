import { NextResponse } from 'next/server'

// Comprobación de vida para el monitor externo (Supabase pg_cron -> alertas WhatsApp).
// No toca la base de datos ni expone datos: solo confirma que Next.js responde.
export const dynamic = 'force-dynamic'

export function GET() {
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}
