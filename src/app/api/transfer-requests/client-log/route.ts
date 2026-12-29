import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { RECEIPT_EVENTS } from '@/lib/receipt-client-log'

export const runtime = 'nodejs'

/** Una sola línea, sin caracteres de control (evita falsificar entradas del log). */
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, max)

/** Registra en los logs qué pasó en el teléfono al subir un comprobante (los fallos del cliente no llegaban aquí). */
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '').trim()
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: { user } } = await supabaseAdmin().auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || !RECEIPT_EVENTS.includes(body.event)) {
    return NextResponse.json({ error: 'Evento inválido' }, { status: 400 })
  }
  const line = `[ReceiptClient] ${body.event} user=${user.id} type=${clean(body.fileType, 40) || '-'} size=${Number(body.fileSize) || 0} detail=${clean(body.detail, 200) || '-'} ua=${clean(req.headers.get('user-agent'), 160)}`
  if (String(body.event).endsWith('_failed')) console.error(line)
  else console.log(line)
  return NextResponse.json({ ok: true })
}
