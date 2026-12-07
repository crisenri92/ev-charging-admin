import { NextRequest, NextResponse } from 'next/server'
import { creditPurchase } from '@/lib/charging/wallet'
import { supabaseAdmin } from '@/lib/supabase'

export const runtime = 'nodejs'

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  // Auth ya validada por middleware
  const { id } = params
  const body = await req.json()
  const { action, admin_notes } = body // action: 'approve' | 'reject'

  if (!['approve', 'reject'].includes(action)) {
    return NextResponse.json({ error: 'action must be approve or reject' }, { status: 400 })
  }

  const db = supabaseAdmin()

  // Leer solicitud actual con lock optimista
  const { data: request, error: fetchError } = await db
    .from('transfer_requests')
    .select('*')
    .eq('id', id)
    .eq('status', 'pending') // Solo procesar si sigue pendiente
    .single()

  if (fetchError || !request) {
    return NextResponse.json({ 
      error: 'Transfer request not found or already processed' 
    }, { status: 404 })
  }

  if (action === 'approve') {
    let credited: Awaited<ReturnType<typeof creditPurchase>>
    try {
      credited = await creditPurchase(db, request.user_id, Number(request.amount), {
        type: 'recharge', // CHECK de la BD solo admite recharge|charge_deduction|manual_adjustment|refund
        description: `Transferencia bancaria aprobada - Ref: ${request.reference_number || id}`,
      })
    } catch (e) {
      console.error('[TransferApprove] Balance update error:', e)
      return NextResponse.json({ error: 'Failed to update balance' }, { status: 500 })
    }

    // Marcar como aprobada
    await db
      .from('transfer_requests')
      .update({
        status: 'approved',
        admin_notes: admin_notes || null,
        reviewed_by_admin: true,
        reviewed_at: new Date().toISOString()
      })
      .eq('id', id)

    return NextResponse.json({ 
      success: true, 
      action: 'approved',
      kwh_balance: credited.kwhAfter
    })
  }

  if (action === 'reject') {
    const { error: rejectError } = await db
      .from('transfer_requests')
      .update({
        status: 'rejected',
        admin_notes: admin_notes || null,
        reviewed_by_admin: true,
        reviewed_at: new Date().toISOString()
      })
      .eq('id', id)

    if (rejectError) {
      return NextResponse.json({ error: 'Failed to reject transfer request' }, { status: 500 })
    }

    return NextResponse.json({ success: true, action: 'rejected' })
  }
}
