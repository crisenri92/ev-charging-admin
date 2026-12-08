import { NextRequest, NextResponse } from 'next/server'
import { creditPurchase } from '@/lib/charging/wallet'
import { signedReceiptUrl } from '@/lib/receipts'
import { getUserEmails } from '@/lib/user-emails'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

function requireAdmin(req: NextRequest): boolean {
  const token = req.cookies.get('admin_token')?.value
  const secret = process.env.ADMIN_SECRET
  return !!token && token === secret
}

// GET — list all transfer requests (admin view)
export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const status = searchParams.get('status') // optional filter: pending, approved, rejected

  let query = supabase
    .from('transfer_requests')
    .select('id, user_id, amount, currency, reference_number, receipt_url, status, admin_notes, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(100)

  if (status) query = query.eq('status', status)

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // El bucket es privado: se entregan URLs firmadas temporales
  const emails = await getUserEmails(supabase)
  const withUrls = await Promise.all((data ?? []).map(async tr => ({
    ...tr,
    email: emails.get(tr.user_id) ?? null,
    receipt_url: await signedReceiptUrl(supabase, tr.receipt_url),
  })))
  return NextResponse.json({ transfer_requests: withUrls })
}

// PATCH — approve or reject a transfer request
export async function PATCH(req: NextRequest) {
  if (!requireAdmin(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  try {
    const { id, status, admin_notes } = await req.json()

    if (!id || !status) {
      return NextResponse.json({ error: 'id y status son requeridos' }, { status: 400 })
    }
    if (status !== 'approved' && status !== 'rejected') {
      return NextResponse.json({ error: 'status debe ser approved o rejected' }, { status: 400 })
    }

    // Get the transfer request
    const { data: tr, error: fetchErr } = await supabase
      .from('transfer_requests')
      .select('*')
      .eq('id', id)
      .single()

    if (fetchErr || !tr) {
      return NextResponse.json({ error: 'Solicitud no encontrada' }, { status: 404 })
    }
    if (tr.status !== 'pending') {
      return NextResponse.json({ error: `La solicitud ya fue ${tr.status}` }, { status: 409 })
    }

    // Cambio de estado atómico: solo si sigue 'pending' (evita doble acreditación por doble clic)
    const { data: updated, error: updateErr } = await supabase
      .from('transfer_requests')
      .update({
        status,
        // Se conserva la nota de la IA y se agrega la del admin (antes se borraba)
        admin_notes: [tr.admin_notes, admin_notes ? `Admin: ${admin_notes}` : `${status === 'approved' ? 'Aprobada' : 'Rechazada'} manualmente por el admin.`]
          .filter(Boolean).join(' | '),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')

    if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })
    if (!updated || updated.length === 0) {
      return NextResponse.json({ error: 'La solicitud ya fue procesada' }, { status: 409 })
    }

    // If approved, credit the balance and minutes
    if (status === 'approved') {
      const amount = Number(tr.amount)
      const userId = tr.user_id

      try {
        await creditPurchase(supabase, userId, amount, {
          type: 'recharge', // CHECK de la BD solo admite recharge|charge_deduction|manual_adjustment|refund
          description: `Transferencia aprobada — ref: ${tr.reference_number || tr.id}`,
        })
      } catch (e) {
        // Revertir a pendiente para poder reintentar sin perder la solicitud
        await supabase.from('transfer_requests').update({ status: 'pending' }).eq('id', id)
        return NextResponse.json({ error: e instanceof Error ? e.message : 'Error acreditando saldo' }, { status: 500 })
      }
    }

    // Aviso al usuario (no bloqueante)
    try {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://recargat.app'
      await fetch(`${appUrl}/api/push/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ADMIN_SECRET}` },
        body: JSON.stringify(status === 'approved'
          ? { userId: tr.user_id, title: '✅ Recarga acreditada', body: 'Tu transferencia fue aprobada y la energía ya está en tu saldo.', url: '/wallet' }
          : { userId: tr.user_id, title: 'Transferencia no aprobada', body: admin_notes ? String(admin_notes).slice(0, 120) : 'Revisa el comprobante y vuelve a intentarlo.', url: '/wallet' }),
      })
    } catch {}

    return NextResponse.json({ ok: true, status, id })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
